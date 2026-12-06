import "dotenv/config";
import { Worker } from "bullmq";
import { JobStatus, Prisma } from "@prisma/client";
import { prisma } from "./db";

const redisUrl = new URL(process.env.REDIS_URL ?? "redis://localhost:6379");
const connection = {
  host: redisUrl.hostname,
  port: Number(redisUrl.port || 6379),
  ...(redisUrl.password ? { password: decodeURIComponent(redisUrl.password) } : {}),
};
const processorUrl = process.env.PROCESSOR_URL ?? "http://localhost:8000";

const worker = new Worker("media-processing", async (job) => {
  const { assetId, storageKey } = job.data as { assetId: string; storageKey: string };
  const record = await prisma.processingJob.findFirst({ where: { id: String(job.id) }, include: { asset: true } });
  if (!record) throw new Error("Processing job record was not found.");
  if (record.status === JobStatus.COMPLETED && record.asset.status === "READY") return;
  await prisma.processingJob.update({ where: { id: record.id }, data: { status: JobStatus.PROCESSING, attempts: { increment: 1 }, error: null } });
  await prisma.mediaAsset.update({ where: { id: assetId }, data: { status: "PROCESSING" } });

  const response = await fetch(`${processorUrl}/v1/process`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    signal: AbortSignal.timeout(120000),
    body: JSON.stringify({ asset_id: assetId, storage_key: storageKey }),
  });
  if (!response.ok) throw new Error(`Processor returned ${response.status}.`);
  const result = await response.json() as { thumbnail_key: string; playback_key: string; metadata: Record<string, unknown> };
  const metadata = JSON.parse(JSON.stringify(result.metadata)) as Prisma.InputJsonValue;
  await prisma.$transaction([
    prisma.mediaAsset.update({ where: { id: assetId }, data: { status: "READY", thumbnailKey: result.thumbnail_key, playbackKey: result.playback_key, metadata } }),
    prisma.processingJob.update({ where: { id: record.id }, data: { status: JobStatus.COMPLETED, error: null } }),
    prisma.content.update({ where: { id: record.asset.contentId }, data: { status: "PUBLISHED" } }),
  ]);
}, { connection, concurrency: 2 });

worker.on("failed", async (job, error) => {
  if (!job) return;
  const attempts = job.attemptsMade;
  const maxAttempts = Number(job.opts.attempts ?? 1);
  if (attempts >= maxAttempts) {
    await prisma.processingJob.updateMany({
      where: { id: String(job.id) },
      data: { status: JobStatus.FAILED, error: error.message.slice(0, 1000) },
    });
    await prisma.mediaAsset.updateMany({ where: { id: job.data.assetId }, data: { status: "FAILED" } });
  }
  console.error(JSON.stringify({ level: "error", jobId: job.id, attempt: attempts, message: error.message }));
});

export async function closeWorker() {
  await worker.close();
}
