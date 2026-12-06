import "dotenv/config";
import { app, mediaQueue } from "./app";
import { prisma } from "./db";
import { closeWorker } from "./worker";

const port = Number(process.env.API_PORT ?? 4000);
const server = app.listen(port, () => console.log(`StreamSphere API listening on ${port}`));

async function shutdown(signal: string) {
  console.log(`Received ${signal}; shutting down.`);
  server.close(async () => {
    await Promise.all([prisma.$disconnect(), mediaQueue.close(), closeWorker()]);
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
