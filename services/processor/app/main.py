import json
import os
import subprocess
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

MEDIA_DIR = Path(os.getenv("MEDIA_DIR", "./media")).resolve()
MEDIA_DIR.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="StreamSphere Media Processor", version="1.0.0")


class ProcessRequest(BaseModel):
    asset_id: str = Field(min_length=1, max_length=100, pattern=r"^[a-zA-Z0-9_-]+$")
    storage_key: str = Field(min_length=1, max_length=200, pattern=r"^[a-zA-Z0-9_.-]+$")


class ProcessResponse(BaseModel):
    thumbnail_key: str
    playback_key: str
    metadata: dict[str, Any]


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "media-processor"}


@app.post("/v1/process", response_model=ProcessResponse)
def process_asset(payload: ProcessRequest) -> ProcessResponse:
    source = (MEDIA_DIR / payload.storage_key).resolve()
    if source.parent != MEDIA_DIR or not source.is_file():
        raise HTTPException(status_code=404, detail="Media asset was not found.")

    try:
        probe = subprocess.run(
            [
                "ffprobe", "-v", "error", "-show_entries",
                "format=duration,size:stream=codec_type,codec_name,width,height",
                "-of", "json", str(source),
            ],
            check=True,
            capture_output=True,
            text=True,
            timeout=30,
        )
        metadata = json.loads(probe.stdout)
        if not any(stream.get("codec_type") == "video" for stream in metadata.get("streams", [])):
            raise HTTPException(status_code=422, detail="Uploaded file contains no video stream.")
        thumbnail_key = f"{payload.asset_id}-thumbnail.jpg"
        playback_key = f"{payload.asset_id}-playback.mp4"
        thumbnail_path = MEDIA_DIR / thumbnail_key
        playback_path = MEDIA_DIR / playback_key
        subprocess.run(
            ["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", str(source), "-frames:v", "1", str(thumbnail_path)],
            check=True,
            capture_output=True,
            timeout=60,
        )
        if not thumbnail_path.is_file():
            raise RuntimeError("Thumbnail generation did not produce an output.")
        subprocess.run(
            [
                "ffmpeg", "-nostdin", "-v", "error", "-y", "-i", str(source),
                "-map", "0:v:0", "-map", "0:a?", "-c:v", "libx264", "-preset", "ultrafast",
                "-crf", "30", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
                str(playback_path),
            ],
            check=True,
            capture_output=True,
            timeout=180,
        )
        if not playback_path.is_file():
            raise RuntimeError("Transcoding did not produce an output.")
        return ProcessResponse(thumbnail_key=thumbnail_key, playback_key=playback_key, metadata=metadata)
    except HTTPException:
        raise
    except subprocess.TimeoutExpired as exc:
        raise HTTPException(status_code=504, detail="Media processing timed out.") from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=503, detail="The media processing tool is unavailable.") from exc
    except (subprocess.CalledProcessError, json.JSONDecodeError, RuntimeError) as exc:
        raise HTTPException(status_code=422, detail="Media file could not be processed.") from exc


class HistoryItem(BaseModel):
    content_id: str = Field(min_length=1, max_length=100)
    category: str = Field(min_length=1, max_length=60)
    tags: list[str] = Field(default_factory=list, max_length=20)
    position_sec: int = Field(ge=0, le=604800)


class Candidate(BaseModel):
    content_id: str = Field(min_length=1, max_length=100)
    category: str = Field(min_length=1, max_length=60)
    tags: list[str] = Field(default_factory=list, max_length=20)


class RecommendationRequest(BaseModel):
    history: list[HistoryItem] = Field(default_factory=list, max_length=500)
    candidates: list[Candidate] = Field(min_length=1, max_length=500)
    exclude_ids: set[str] = Field(default_factory=set, max_length=500)
    limit: int = Field(default=10, ge=1, le=50)


class Recommendation(BaseModel):
    content_id: str
    score: float
    reason: str


class RecommendationResponse(BaseModel):
    recommendations: list[Recommendation]
    strategy: str


@app.post("/v1/recommendations", response_model=RecommendationResponse)
def recommendations(payload: RecommendationRequest) -> RecommendationResponse:
    category_weights: dict[str, int] = {}
    tag_weights: dict[str, int] = {}
    watched = {item.content_id for item in payload.history}
    for item in payload.history:
        weight = min(3, max(1, item.position_sec // 600 + 1))
        category_weights[item.category.lower()] = category_weights.get(item.category.lower(), 0) + weight
        for tag in item.tags:
            tag_weights[tag.lower()] = tag_weights.get(tag.lower(), 0) + weight
    fresh_start = not payload.history

    ranked: list[Recommendation] = []
    for candidate in payload.candidates:
        if candidate.content_id in watched or candidate.content_id in payload.exclude_ids:
            continue
        category_score = category_weights.get(candidate.category.lower(), 0)
        tag_score = sum(tag_weights.get(tag.lower(), 0) for tag in candidate.tags)
        score = 1.0 if fresh_start else category_score + tag_score * 0.5
        reason = "Popular pick to get you started" if fresh_start else (
            f"Because you watch {candidate.category}" if category_score else "Matches your interests"
        )
        ranked.append(Recommendation(content_id=candidate.content_id, score=score, reason=reason))
    ranked.sort(key=lambda result: (-result.score, result.content_id))
    return RecommendationResponse(
        recommendations=ranked[: payload.limit],
        strategy="editorial_fallback" if fresh_start else "viewing_history",
    )
