"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, getAuth, Title } from "@/lib/api";

export default function TitlePage({ params }: { params: Promise<{ id: string }> }) {
  const [id, setId] = useState("");
  const [title, setTitle] = useState<Title | null>(null);
  const [message, setMessage] = useState("");
  const [playing, setPlaying] = useState(false);
  const [mediaUrl, setMediaUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [sessionId, setSessionId] = useState("");
  const [tokenExpiresAt, setTokenExpiresAt] = useState("");
  const [resumePositionSec, setResumePositionSec] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const lastProgress = useRef(0);
  const resumeAt = useRef<number | null>(null);
  const resumePlaying = useRef(false);
  useEffect(() => { void params.then((value) => setId(value.id)); }, [params]);
  useEffect(() => {
    if (!id) return;
    api<{ data: Title }>(`/catalog/${id}`, {}, false).then((value) => setTitle(value.data)).catch((reason: Error) => setMessage(reason.message));
    if (getAuth()) {
      api<{ data: { contentId: string; positionSec: number; completed: boolean }[] }>("/watch-progress")
        .then(({ data }) => {
          const progress = data.find((item) => item.contentId === id && !item.completed);
          setResumePositionSec(progress?.positionSec ?? 0);
        })
        .catch((reason: Error) => setMessage(reason.message));
    }
  }, [id]);
  useEffect(() => {
    if (!playing || !sessionId || !tokenExpiresAt) return;
    const remaining = new Date(tokenExpiresAt).getTime() - Date.now();
    const timeout = window.setTimeout(async () => {
      try {
        const renewed = await api<{ data: { playbackUrl: string; tokenExpiresAt: string } }>(`/playback/${sessionId}/refresh`, { method: "POST" });
        const playback = await api<{ data: { assetUrl: string } }>(renewed.data.playbackUrl.replace("/api/v1", ""));
        const player = videoRef.current;
        if (player) {
          resumeAt.current = player.currentTime;
          resumePlaying.current = !player.paused;
          player.pause();
        }
        setMediaUrl(`${process.env.NEXT_PUBLIC_API_URL?.replace("/api/v1", "") ?? "http://localhost:4000"}${playback.data.assetUrl}`);
        setTokenExpiresAt(renewed.data.tokenExpiresAt);
      } catch (reason) {
        setMessage(reason instanceof Error ? reason.message : "Playback authorization could not be renewed.");
        setPlaying(false);
      }
    }, Math.max(10000, Math.min(180000, remaining * 0.7)));
    return () => window.clearTimeout(timeout);
  }, [playing, sessionId, tokenExpiresAt]);
  useEffect(() => {
    const player = videoRef.current;
    if (!player || resumeAt.current === null) return;
    const handleMetadata = () => {
      player.currentTime = resumeAt.current ?? 0;
      resumeAt.current = null;
      if (resumePlaying.current) void player.play().catch((reason: Error) => setMessage(reason.message));
    };
    player.addEventListener("loadedmetadata", handleMetadata, { once: true });
    return () => player.removeEventListener("loadedmetadata", handleMetadata);
  }, [mediaUrl]);

  async function startPlayback() {
    if (!getAuth()) { window.location.href = "/login"; return; }
    setBusy(true); setMessage("");
    try {
      resumeAt.current = resumePositionSec > 0 ? resumePositionSec : null;
      lastProgress.current = resumePositionSec;
      const grant = await api<{ data: { playbackUrl: string; tokenExpiresAt: string; sessionId: string } }>("/playback/authorize", {
        method: "POST", body: JSON.stringify({ contentId: id, deviceId: getDeviceId() }),
      });
      const session = await api<{ data: { assetUrl: string } }>(grant.data.playbackUrl.replace("/api/v1", ""));
      setMediaUrl(`${process.env.NEXT_PUBLIC_API_URL?.replace("/api/v1", "") ?? "http://localhost:4000"}${session.data.assetUrl}`);
      setSessionId(grant.data.sessionId);
      setTokenExpiresAt(grant.data.tokenExpiresAt);
      setPlaying(true);
    } catch (reason) { setMessage(reason instanceof Error ? reason.message : "Playback could not start."); }
    finally { setBusy(false); }
  }

  async function stopPlayback() {
    const currentPosition = videoRef.current ? Math.floor(videoRef.current.currentTime) : 0;
    if (currentPosition > 0) {
      try {
        await api(`/watch-progress/${id}`, { method: "PUT", body: JSON.stringify({ positionSec: currentPosition }) });
      } catch (reason) {
        setMessage(reason instanceof Error ? reason.message : "Watch progress could not be saved.");
      }
    }
    if (sessionId) {
      try { await api(`/playback/${sessionId}/revoke`, { method: "POST" }); }
      catch (reason) { setMessage(reason instanceof Error ? reason.message : "Playback session could not be closed."); }
    }
    setPlaying(false);
    setSessionId("");
    setTokenExpiresAt("");
  }

  async function addToList() {
    try {
      const playlists = await api<{ data: { id: string; name: string }[] }>("/playlists");
      let playlist = playlists.data[0];
      if (!playlist) playlist = (await api<{ data: { id: string; name: string } }>("/playlists", { method: "POST", body: JSON.stringify({ name: "My List" }) })).data;
      await api(`/playlists/${playlist.id}/items`, { method: "POST", body: JSON.stringify({ contentId: id }) });
      setMessage(`Added to ${playlist.name}.`);
    } catch (reason) { setMessage(reason instanceof Error ? reason.message : "Sign in to save titles."); }
  }

  if (!title) return <div className="detail-loading">{message || "Loading title..."}</div>;
  return <article className="detail-page">
    <div className="detail-backdrop" style={{ backgroundImage: `linear-gradient(90deg,#090a0d 0%,rgba(9,10,13,.78) 44%,rgba(9,10,13,.22) 100%),linear-gradient(0deg,#090a0d 0%,transparent 65%),url("${title.backdropUrl}")` }} />
    <div className="detail-content">
      <Link href="/" className="back-home">← Explore titles</Link>
      <span className="eyebrow"><span className="eyebrow-dot" /> STREAMSPHERE ORIGINAL</span>
      <h1>{title.title}</h1>
      <div className="detail-meta"><span>{title.year}</span><i /> <span>{title.category}</span><i /> <span>{title.rating}</span><i /> <span>{Math.floor(title.durationSec / 60)} min</span></div>
      <p className="detail-description">{title.description}</p>
      <div className="hero-actions"><button onClick={startPlayback} className="button" disabled={busy}><span>▶</span> {busy ? "Preparing..." : resumePositionSec ? `Resume · ${Math.floor(resumePositionSec / 60)} min` : "Play title"}</button><button onClick={addToList} className="button button-glass"><span>＋</span> My list</button></div>
      {message && <div className="notice">{message}{message.toLowerCase().includes("subscription") && <> <Link href="/account">Choose a plan →</Link></>}</div>}
      <div className="detail-tags">{title.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>
    </div>
    {playing && <div className="player-overlay"><button onClick={() => void stopPlayback()} className="player-close" aria-label="Close player">×</button><video ref={videoRef} controls autoPlay className="video-player" src={mediaUrl} onTimeUpdate={(event) => {
      const positionSec = Math.floor(event.currentTarget.currentTime);
      if (positionSec >= lastProgress.current + 15) {
        lastProgress.current = positionSec;
        void api(`/watch-progress/${id}`, { method: "PUT", body: JSON.stringify({ positionSec }) }).catch((reason: Error) => setMessage(reason.message));
      }
    }} onEnded={() => void api(`/watch-progress/${id}`, { method: "PUT", body: JSON.stringify({ positionSec: title.durationSec }) }).catch((reason: Error) => setMessage(reason.message))} /><p>Playback access is checked by StreamSphere. Your progress syncs while you watch.</p></div>}
  </article>;
}

function getDeviceId() {
  const key = "streamsphere.device";
  let value = localStorage.getItem(key);
  if (!value) { value = crypto.randomUUID(); localStorage.setItem(key, value); }
  return value;
}
