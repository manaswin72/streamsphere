import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import express, { NextFunction, Request, Response } from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import multer from "multer";
import { Queue } from "bullmq";
import { z, ZodError } from "zod";
import { ContentStatus, JobStatus, Prisma, Role, SubscriptionStatus } from "@prisma/client";
import { prisma } from "./db";
import { allowRoles, asyncRoute, authenticate } from "./middleware";
import {
  hashPassword,
  hashToken,
  issueAccessToken,
  issuePlaybackToken,
  verifyPassword,
  verifyPlaybackToken,
} from "./security";

const app = express();
const api = express.Router();
const mediaDir = path.resolve(process.env.MEDIA_DIR ?? "./media");
fs.mkdirSync(mediaDir, { recursive: true });

const mediaQueue = new Queue("media-processing", {
  connection: (() => {
    const redisUrl = new URL(process.env.REDIS_URL ?? "redis://localhost:6379");
    return {
      host: redisUrl.hostname,
      port: Number(redisUrl.port || 6379),
      ...(redisUrl.password ? { password: decodeURIComponent(redisUrl.password) } : {}),
    };
  })(),
});

app.disable("x-powered-by");
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
const allowedOrigins = new Set((process.env.WEB_ORIGIN ?? "http://localhost:3000").split(",").map((origin) => origin.trim()));
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin) || isLocalDevelopmentOrigin(origin)) {
      callback(null, true);
      return;
    }
    callback(null, false);
  },
}));
app.use(express.json({ limit: "1mb" }));
app.use(morgan("combined"));
app.use((req, res, next) => {
  req.requestId = req.header("x-request-id")?.slice(0, 100) ?? crypto.randomUUID();
  res.setHeader("x-request-id", req.requestId);
  next();
});

api.get("/health", (_req, res) => res.json({ status: "ok", service: "streamsphere-api" }));
api.get("/ready", asyncRoute(async (_req, res) => {
  await prisma.$queryRaw`SELECT 1`;
  res.json({ status: "ready" });
}));

const registerSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(10).max(128),
  name: z.string().trim().min(1).max(80),
});
api.post("/auth/register", asyncRoute(async (req, res) => {
  const input = registerSchema.parse(req.body);
  const email = input.email.toLowerCase();
  if (await prisma.user.findUnique({ where: { email } })) {
    res.status(409).json({ error: { code: "EMAIL_IN_USE", message: "An account with this email already exists." } });
    return;
  }
  const user = await prisma.user.create({
    data: { email, name: input.name, passwordHash: await hashPassword(input.password) },
  });
  const token = issueAccessToken(user);
  const refresh = crypto.randomBytes(48).toString("base64url");
  const refreshDays = Number(process.env.REFRESH_TOKEN_TTL_DAYS ?? 30);
  await prisma.refreshToken.create({
    data: { userId: user.id, tokenHash: hashToken(refresh), expiresAt: new Date(Date.now() + refreshDays * 86400000) },
  });
  res.status(201).json({ data: { user: publicUser(user), accessToken: token, refreshToken: refresh } });
}));

api.post("/auth/login", asyncRoute(async (req, res) => {
  const input = z.object({ email: z.string().email(), password: z.string().min(1) }).parse(req.body);
  const user = await prisma.user.findUnique({ where: { email: input.email.toLowerCase() } });
  if (!user || !(await verifyPassword(input.password, user.passwordHash))) {
    res.status(401).json({ error: { code: "INVALID_CREDENTIALS", message: "Email or password is incorrect." } });
    return;
  }
  const refresh = crypto.randomBytes(48).toString("base64url");
  const refreshDays = Number(process.env.REFRESH_TOKEN_TTL_DAYS ?? 30);
  await prisma.refreshToken.create({
    data: { userId: user.id, tokenHash: hashToken(refresh), expiresAt: new Date(Date.now() + refreshDays * 86400000) },
  });
  res.json({ data: { user: publicUser(user), accessToken: issueAccessToken(user), refreshToken: refresh } });
}));

api.post("/auth/refresh", asyncRoute(async (req, res) => {
  const { refreshToken } = z.object({ refreshToken: z.string().min(20) }).parse(req.body);
  const tokenHash = hashToken(refreshToken);
  const existing = await prisma.refreshToken.findUnique({ where: { tokenHash }, include: { user: true } });
  if (!existing || existing.revokedAt || existing.expiresAt <= new Date()) {
    res.status(401).json({ error: { code: "INVALID_REFRESH_TOKEN", message: "Refresh token is invalid or expired." } });
    return;
  }
  const nextToken = crypto.randomBytes(48).toString("base64url");
  const nextExpiry = new Date(Date.now() + Number(process.env.REFRESH_TOKEN_TTL_DAYS ?? 30) * 86400000);
  const rotated = await prisma.$transaction(async (tx) => {
    const result = await tx.refreshToken.updateMany({
      where: { id: existing.id, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { revokedAt: new Date() },
    });
    if (!result.count) return false;
    await tx.refreshToken.create({ data: { userId: existing.userId, tokenHash: hashToken(nextToken), expiresAt: nextExpiry } });
    return true;
  });
  if (!rotated) {
    res.status(401).json({ error: { code: "INVALID_REFRESH_TOKEN", message: "Refresh token is invalid or expired." } });
    return;
  }
  res.json({ data: { accessToken: issueAccessToken(existing.user), refreshToken: nextToken } });
}));

api.post("/auth/logout", authenticate, asyncRoute(async (req, res) => {
  const { refreshToken } = z.object({ refreshToken: z.string() }).parse(req.body);
  await prisma.refreshToken.updateMany({
    where: { userId: req.user!.sub, tokenHash: hashToken(refreshToken), revokedAt: null },
    data: { revokedAt: new Date() },
  });
  res.status(204).end();
}));

api.get("/me", authenticate, asyncRoute(async (req, res) => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.sub } });
  res.json({ data: publicUser(user) });
}));

api.get("/catalog", asyncRoute(async (req, res) => {
  const query = z.object({
    q: z.string().max(100).optional(),
    category: z.string().max(60).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(12),
  }).parse(req.query);
  const where = {
    status: ContentStatus.PUBLISHED,
    ...(query.category ? { category: { equals: query.category, mode: "insensitive" as const } } : {}),
    ...(query.q ? { OR: [
      { title: { contains: query.q, mode: "insensitive" as const } },
      { description: { contains: query.q, mode: "insensitive" as const } },
      { tags: { has: query.q.toLowerCase() } },
    ] } : {}),
  };
  const [items, total] = await prisma.$transaction([
    prisma.content.findMany({ where, orderBy: { createdAt: "desc" }, skip: (query.page - 1) * query.limit, take: query.limit }),
    prisma.content.count({ where }),
  ]);
  res.json({ data: items, pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) } });
}));

api.get("/catalog/:id", asyncRoute(async (req, res) => {
  const id = routeParam(req, "id");
  const item = await prisma.content.findFirst({ where: { OR: [{ id }, { slug: id }], status: ContentStatus.PUBLISHED } });
  if (!item) {
    res.status(404).json({ error: { code: "CONTENT_NOT_FOUND", message: "This title is unavailable." } });
    return;
  }
  res.json({ data: item });
}));

const contentSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().max(10000).default(""),
  type: z.enum(["MOVIE", "SERIES"]).default("MOVIE"),
  category: z.string().trim().min(1).max(60),
  year: z.number().int().min(1888).max(2100),
  durationSec: z.number().int().positive().max(86400),
  rating: z.string().max(10).default("PG-13"),
  posterUrl: z.string().url(),
  backdropUrl: z.string().url(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
});
api.get("/admin/content", authenticate, allowRoles(Role.ADMIN, Role.EDITOR, Role.MEDIA_OPS), asyncRoute(async (_req, res) => {
  const items = await prisma.content.findMany({
    where: { status: { not: ContentStatus.ARCHIVED } },
    include: { assets: { select: { status: true, storageKey: true }, orderBy: { createdAt: "desc" }, take: 1 } },
    orderBy: { updatedAt: "desc" },
    take: 100,
  });
  res.json({ data: items });
}));
api.post("/admin/content", authenticate, allowRoles(Role.ADMIN, Role.EDITOR), asyncRoute(async (req, res) => {
  const input = contentSchema.parse(req.body);
  const slug = `${slugify(input.title)}-${crypto.randomBytes(3).toString("hex")}`;
  const item = await prisma.content.create({ data: { ...input, slug, status: ContentStatus.DRAFT } });
  res.status(201).json({ data: item });
}));
api.patch("/admin/content/:id", authenticate, allowRoles(Role.ADMIN, Role.EDITOR), asyncRoute(async (req, res) => {
  const id = routeParam(req, "id");
  const input = contentSchema.partial().extend({ status: z.nativeEnum(ContentStatus).optional() }).parse(req.body);
  if (input.status === ContentStatus.PUBLISHED) {
    const readyAsset = await prisma.mediaAsset.findFirst({ where: { contentId: id, status: "READY" } });
    if (!readyAsset) {
      res.status(409).json({ error: { code: "MEDIA_NOT_READY", message: "A processed media asset is required before publishing." } });
      return;
    }
  }
  const item = await prisma.content.update({ where: { id }, data: input });
  res.json({ data: item });
}));
api.delete("/admin/content/:id", authenticate, allowRoles(Role.ADMIN), asyncRoute(async (req, res) => {
  await prisma.content.update({ where: { id: routeParam(req, "id") }, data: { status: ContentStatus.ARCHIVED } });
  res.status(204).end();
}));

api.get("/subscriptions/me", authenticate, asyncRoute(async (req, res) => {
  const active = await prisma.subscription.findFirst({
    where: { userId: req.user!.sub, status: SubscriptionStatus.ACTIVE, startsAt: { lte: new Date() }, endsAt: { gt: new Date() } },
    orderBy: { endsAt: "desc" },
  });
  res.json({ data: active });
}));
api.post("/subscriptions/checkout", authenticate, asyncRoute(async (req, res) => {
  const { plan } = z.object({ plan: z.enum(["BASIC", "STANDARD", "PREMIUM"]) }).parse(req.body);
  const prices = { BASIC: 7.99, STANDARD: 12.99, PREMIUM: 17.99 };
  const subscription = await prisma.$transaction(async (tx) => {
    const now = new Date();
    await tx.subscription.updateMany({
      where: { userId: req.user!.sub, status: SubscriptionStatus.ACTIVE, endsAt: { gt: now } },
      data: { status: SubscriptionStatus.CANCELED, endsAt: now },
    });
    return tx.subscription.create({
      data: { userId: req.user!.sub, plan, status: SubscriptionStatus.ACTIVE, startsAt: now, endsAt: new Date(now.getTime() + 30 * 86400000), providerRef: `sandbox_${crypto.randomUUID()}` },
    });
  });
  res.status(201).json({ data: { subscription, sandboxCheckout: true, amount: prices[plan], currency: "USD" } });
}));
api.post("/subscriptions/me/cancel", authenticate, asyncRoute(async (req, res) => {
  const now = new Date();
  const result = await prisma.subscription.updateMany({
    where: { userId: req.user!.sub, status: SubscriptionStatus.ACTIVE, endsAt: { gt: now } },
    data: { status: SubscriptionStatus.CANCELED, endsAt: now },
  });
  if (!result.count) {
    res.status(404).json({ error: { code: "ACTIVE_SUBSCRIPTION_NOT_FOUND", message: "There is no active subscription to cancel." } });
    return;
  }
  res.status(204).end();
}));
api.post("/admin/subscriptions/:id/cancel", authenticate, allowRoles(Role.ADMIN, Role.SUPPORT), asyncRoute(async (req, res) => {
  const subscription = await prisma.subscription.update({ where: { id: routeParam(req, "id") }, data: { status: SubscriptionStatus.CANCELED, endsAt: new Date() } });
  res.json({ data: subscription });
}));

api.post("/playback/authorize", authenticate, asyncRoute(async (req, res) => {
  const { contentId, deviceId } = z.object({
    contentId: z.string().min(1),
    deviceId: z.string().trim().min(1).max(120),
  }).parse(req.body);
  const [content, subscription] = await Promise.all([
    prisma.content.findFirst({ where: { id: contentId, status: ContentStatus.PUBLISHED } }),
    prisma.subscription.findFirst({ where: { userId: req.user!.sub, status: SubscriptionStatus.ACTIVE, startsAt: { lte: new Date() }, endsAt: { gt: new Date() } } }),
  ]);
  if (!content) {
    res.status(404).json({ error: { code: "CONTENT_NOT_FOUND", message: "This title is unavailable." } });
    return;
  }
  if (!subscription) {
    res.status(403).json({ error: { code: "SUBSCRIPTION_REQUIRED", message: "An active subscription is required." } });
    return;
  }
  const maxDevices = Math.max(1, Number(process.env.MAX_ACTIVE_DEVICES ?? 2));
  const sessionId = crypto.randomUUID();
  const token = issuePlaybackToken({ userId: req.user!.sub, contentId, sessionId });
  const claims = verifyPlaybackToken(token);
  const session = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${req.user!.sub} FOR UPDATE`;
    const activeSessions = await tx.playbackSession.findMany({
      where: { userId: req.user!.sub, expiresAt: { gt: new Date() }, revokedAt: null },
      select: { id: true, deviceId: true },
      distinct: ["deviceId"],
    });
    const knownDevice = activeSessions.some((active) => active.deviceId === deviceId);
    if (!knownDevice && activeSessions.length >= maxDevices) return null;
    return tx.playbackSession.create({
      data: { id: sessionId, userId: req.user!.sub, contentId, deviceId, playbackTokenId: claims.jti!, expiresAt: new Date(claims.exp! * 1000) },
    });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  if (!session) {
    res.status(409).json({ error: { code: "DEVICE_LIMIT", message: "Your active device limit has been reached." } });
    return;
  }
  res.status(201).json({ data: { playbackUrl: `/api/v1/play/${token}`, tokenExpiresAt: session.expiresAt, sessionId } });
}));

api.get("/play/:token", asyncRoute(async (req, res) => {
  const token = routeParam(req, "token");
  let claims;
  try {
    claims = verifyPlaybackToken(token);
  } catch {
    res.status(401).json({ error: { code: "PLAYBACK_TOKEN_INVALID", message: "Playback authorization expired or is invalid." } });
    return;
  }
  const session = await prisma.playbackSession.findFirst({
    where: { id: claims.sessionId, userId: claims.sub, contentId: claims.contentId, playbackTokenId: claims.jti!, revokedAt: null, expiresAt: { gt: new Date() } },
  });
  const activeSubscription = await prisma.subscription.findFirst({
    where: { userId: claims.sub, status: SubscriptionStatus.ACTIVE, startsAt: { lte: new Date() }, endsAt: { gt: new Date() } },
  });
  if (!session || !activeSubscription) {
    res.status(403).json({ error: { code: "PLAYBACK_NOT_AUTHORIZED", message: "Playback authorization is no longer active." } });
    return;
  }
  const asset = await prisma.mediaAsset.findFirst({ where: { contentId: claims.contentId, status: "READY" }, orderBy: { createdAt: "desc" } });
  if (!asset) {
    res.status(503).json({ error: { code: "MEDIA_NOT_READY", message: "This title is temporarily unavailable." } });
    return;
  }
  const playbackKey = asset.playbackKey ?? asset.storageKey;
  res.json({ data: { assetUrl: `/api/v1/media/${encodeURIComponent(playbackKey)}?token=${encodeURIComponent(token)}`, contentId: claims.contentId, expiresAt: session.expiresAt } });
}));

api.get("/media/:key", asyncRoute(async (req, res) => {
  let claims;
  try {
    claims = verifyPlaybackToken(String(req.query.token ?? ""));
  } catch {
    res.status(401).json({ error: { code: "PLAYBACK_TOKEN_INVALID", message: "Playback authorization expired or is invalid." } });
    return;
  }
  const key = z.string().regex(/^[a-zA-Z0-9_.-]{1,200}$/).safeParse(routeParam(req, "key"));
  if (!key.success) {
    res.status(404).json({ error: { code: "MEDIA_NOT_FOUND", message: "Media asset was not found." } });
    return;
  }
  const [session, activeSubscription, asset] = await Promise.all([
    prisma.playbackSession.findFirst({ where: { id: claims.sessionId, userId: claims.sub, contentId: claims.contentId, playbackTokenId: claims.jti!, revokedAt: null, expiresAt: { gt: new Date() } } }),
    prisma.subscription.findFirst({ where: { userId: claims.sub, status: SubscriptionStatus.ACTIVE, startsAt: { lte: new Date() }, endsAt: { gt: new Date() } } }),
    prisma.mediaAsset.findFirst({ where: { contentId: claims.contentId, OR: [{ storageKey: key.data }, { playbackKey: key.data }], status: "READY" } }),
  ]);
  if (!session || !activeSubscription) {
    res.status(403).json({ error: { code: "PLAYBACK_NOT_AUTHORIZED", message: "Playback authorization is no longer active." } });
    return;
  }
  if (!asset) {
    res.status(404).json({ error: { code: "MEDIA_NOT_FOUND", message: "Media asset was not found." } });
    return;
  }
  const mediaType = key.data === asset.playbackKey ? "video/mp4" : asset.mimeType;
  res.type(mediaType).sendFile(path.join(mediaDir, key.data), (error) => {
    if (error && !res.headersSent) res.status(404).json({ error: { code: "MEDIA_NOT_FOUND", message: "Media asset was not found." } });
  });
}));

api.post("/playback/:sessionId/revoke", authenticate, asyncRoute(async (req, res) => {
  const result = await prisma.playbackSession.updateMany({
    where: { id: routeParam(req, "sessionId"), userId: req.user!.sub, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (!result.count) {
    res.status(404).json({ error: { code: "SESSION_NOT_FOUND", message: "Playback session was not found." } });
    return;
  }
  res.status(204).end();
}));
api.post("/playback/:sessionId/refresh", authenticate, asyncRoute(async (req, res) => {
  const sessionId = routeParam(req, "sessionId");
  const now = new Date();
  const [session, activeSubscription] = await Promise.all([
    prisma.playbackSession.findFirst({ where: { id: sessionId, userId: req.user!.sub, revokedAt: null, expiresAt: { gt: now } } }),
    prisma.subscription.findFirst({ where: { userId: req.user!.sub, status: SubscriptionStatus.ACTIVE, startsAt: { lte: now }, endsAt: { gt: now } } }),
  ]);
  if (!session || !activeSubscription) {
    res.status(403).json({ error: { code: "PLAYBACK_NOT_AUTHORIZED", message: "Playback session or subscription is no longer active." } });
    return;
  }
  const token = issuePlaybackToken({ userId: req.user!.sub, contentId: session.contentId, sessionId: session.id });
  const claims = verifyPlaybackToken(token);
  const refreshed = await prisma.playbackSession.updateMany({
    where: { id: session.id, userId: req.user!.sub, playbackTokenId: session.playbackTokenId, revokedAt: null, expiresAt: { gt: now } },
    data: { playbackTokenId: claims.jti!, expiresAt: new Date(claims.exp! * 1000) },
  });
  if (!refreshed.count) {
    res.status(409).json({ error: { code: "PLAYBACK_SESSION_CHANGED", message: "Playback session changed; request authorization again." } });
    return;
  }
  res.json({ data: { playbackUrl: `/api/v1/play/${token}`, tokenExpiresAt: new Date(claims.exp! * 1000) } });
}));

api.get("/playlists", authenticate, asyncRoute(async (req, res) => {
  const playlists = await prisma.playlist.findMany({ where: { userId: req.user!.sub }, include: { items: { include: { content: true }, orderBy: { position: "asc" } } }, orderBy: { createdAt: "desc" } });
  res.json({ data: playlists });
}));
api.post("/playlists", authenticate, asyncRoute(async (req, res) => {
  const { name, isPublic } = z.object({ name: z.string().trim().min(1).max(80), isPublic: z.boolean().default(false) }).parse(req.body);
  const playlist = await prisma.playlist.create({ data: { userId: req.user!.sub, name, isPublic } });
  res.status(201).json({ data: playlist });
}));
api.post("/playlists/:id/items", authenticate, asyncRoute(async (req, res) => {
  const { contentId } = z.object({ contentId: z.string().min(1) }).parse(req.body);
  const playlist = await prisma.playlist.findFirst({ where: { id: routeParam(req, "id"), userId: req.user!.sub } });
  if (!playlist) {
    res.status(404).json({ error: { code: "PLAYLIST_NOT_FOUND", message: "Playlist was not found." } });
    return;
  }
  const [content, count] = await Promise.all([
    prisma.content.findFirst({ where: { id: contentId, status: ContentStatus.PUBLISHED } }),
    prisma.playlistItem.count({ where: { playlistId: playlist.id } }),
  ]);
  if (!content) {
    res.status(404).json({ error: { code: "CONTENT_NOT_FOUND", message: "This title is unavailable." } });
    return;
  }
  const item = await prisma.playlistItem.upsert({
    where: { playlistId_contentId: { playlistId: playlist.id, contentId } },
    create: { playlistId: playlist.id, contentId, position: count },
    update: {},
  });
  res.status(201).json({ data: item });
}));
api.delete("/playlists/:id/items/:contentId", authenticate, asyncRoute(async (req, res) => {
  const playlist = await prisma.playlist.findFirst({ where: { id: routeParam(req, "id"), userId: req.user!.sub } });
  if (!playlist) {
    res.status(404).json({ error: { code: "PLAYLIST_NOT_FOUND", message: "Playlist was not found." } });
    return;
  }
  await prisma.playlistItem.deleteMany({ where: { playlistId: playlist.id, contentId: routeParam(req, "contentId") } });
  res.status(204).end();
}));

api.get("/watch-progress", authenticate, asyncRoute(async (req, res) => {
  const progress = await prisma.watchProgress.findMany({ where: { userId: req.user!.sub }, include: { content: true }, orderBy: { updatedAt: "desc" }, take: 50 });
  res.json({ data: progress });
}));
api.put("/watch-progress/:contentId", authenticate, asyncRoute(async (req, res) => {
  const contentId = routeParam(req, "contentId");
  const { positionSec } = z.object({ positionSec: z.number().int().min(0).max(604800) }).parse(req.body);
  const content = await prisma.content.findFirst({ where: { id: contentId, status: ContentStatus.PUBLISHED } });
  if (!content) {
    res.status(404).json({ error: { code: "CONTENT_NOT_FOUND", message: "This title is unavailable." } });
    return;
  }
  const progress = await prisma.watchProgress.upsert({
    where: { userId_contentId: { userId: req.user!.sub, contentId: content.id } },
    create: { userId: req.user!.sub, contentId: content.id, positionSec, completed: positionSec >= content.durationSec * 0.9 },
    update: { positionSec, completed: positionSec >= content.durationSec * 0.9 },
  });
  res.json({ data: progress });
}));

const upload = multer({
  dest: mediaDir,
  limits: { fileSize: 1024 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    const allowed = new Set(["video/mp4", "video/webm", "video/quicktime"]);
    if (allowed.has(file.mimetype)) callback(null, true);
    else callback(new Error("Unsupported media type."));
  },
});
api.post("/admin/content/:id/assets", authenticate, allowRoles(Role.ADMIN, Role.MEDIA_OPS), upload.single("file"), asyncRoute(async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: { code: "FILE_REQUIRED", message: "Choose a supported video file to upload." } });
    return;
  }
  const content = await prisma.content.findUnique({ where: { id: routeParam(req, "id") } });
  if (!content) {
    await fs.promises.unlink(req.file.path);
    res.status(404).json({ error: { code: "CONTENT_NOT_FOUND", message: "Content record was not found." } });
    return;
  }
  const storageKey = `${crypto.randomUUID()}${path.extname(req.file.originalname).toLowerCase()}`;
  const targetPath = path.join(mediaDir, storageKey);
  await fs.promises.rename(req.file.path, targetPath);
  const asset = await prisma.mediaAsset.create({
    data: { contentId: content.id, storageKey, mimeType: req.file.mimetype, sizeBytes: BigInt(req.file.size), status: "PROCESSING" },
  });
  const job = await prisma.processingJob.upsert({
    where: { idempotencyKey: `asset:${asset.id}:v1` },
    create: { assetId: asset.id, idempotencyKey: `asset:${asset.id}:v1`, status: JobStatus.QUEUED },
    update: {},
  });
  await mediaQueue.add("process-asset", { assetId: asset.id, storageKey }, { jobId: job.id, attempts: 3, backoff: { type: "exponential", delay: 1000 }, removeOnComplete: 100 });
  await prisma.content.update({ where: { id: content.id }, data: { status: ContentStatus.PROCESSING } });
  res.status(202).json({ data: { asset: { ...asset, sizeBytes: asset.sizeBytes.toString() }, job } });
}));
api.get("/admin/jobs", authenticate, allowRoles(Role.ADMIN, Role.MEDIA_OPS), asyncRoute(async (_req, res) => {
  const jobs = await prisma.processingJob.findMany({
    select: { id: true, status: true, error: true, asset: { select: { content: { select: { title: true } } } } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  res.json({ data: jobs });
}));
api.post("/admin/jobs/:id/retry", authenticate, allowRoles(Role.ADMIN, Role.MEDIA_OPS), asyncRoute(async (req, res) => {
  const job = await prisma.processingJob.findUnique({ where: { id: routeParam(req, "id") }, include: { asset: true } });
  if (!job) {
    res.status(404).json({ error: { code: "JOB_NOT_FOUND", message: "Processing job was not found." } });
    return;
  }
  if (job.status !== JobStatus.FAILED) {
    res.status(409).json({ error: { code: "JOB_NOT_FAILED", message: "Only failed jobs can be retried." } });
    return;
  }
  const queued = await mediaQueue.getJob(job.id);
  if (queued) {
    await queued.retry("failed");
  } else {
    await mediaQueue.add("process-asset", { assetId: job.assetId, storageKey: job.asset.storageKey }, { jobId: job.id, attempts: 3, backoff: { type: "exponential", delay: 1000 }, removeOnComplete: 100 });
  }
  await prisma.processingJob.update({ where: { id: job.id }, data: { status: JobStatus.QUEUED, error: null } });
  await prisma.mediaAsset.update({ where: { id: job.assetId }, data: { status: "PROCESSING" } });
  res.status(202).json({ data: { id: job.id, status: JobStatus.QUEUED } });
}));

api.get("/admin/analytics", authenticate, allowRoles(Role.ADMIN, Role.SUPPORT), asyncRoute(async (_req, res) => {
  const [users, published, activeSubscriptions, recentViews] = await Promise.all([
    prisma.user.count(),
    prisma.content.count({ where: { status: ContentStatus.PUBLISHED } }),
    prisma.subscription.count({ where: { status: SubscriptionStatus.ACTIVE, endsAt: { gt: new Date() } } }),
    prisma.watchProgress.count({ where: { updatedAt: { gte: new Date(Date.now() - 7 * 86400000) } } }),
  ]);
  res.json({ data: { users, publishedTitles: published, activeSubscriptions, watchProgressLast7Days: recentViews } });
}));

api.get("/recommendations", authenticate, asyncRoute(async (req, res) => {
  const [history, candidates] = await Promise.all([
    prisma.watchProgress.findMany({ where: { userId: req.user!.sub }, include: { content: true }, orderBy: { updatedAt: "desc" }, take: 100 }),
    prisma.content.findMany({ where: { status: ContentStatus.PUBLISHED }, take: 200 }),
  ]);
  let processorResponse: Awaited<ReturnType<typeof fetch>>;
  try {
    processorResponse = await fetch(`${process.env.PROCESSOR_URL ?? "http://localhost:8000"}/v1/recommendations`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(5000),
      body: JSON.stringify({
        history: history.map(({ content, positionSec }) => ({ content_id: content.id, category: content.category, tags: content.tags, position_sec: positionSec })),
        candidates: candidates.map(({ id, category, tags }) => ({ content_id: id, category, tags })),
        exclude_ids: history.map(({ contentId }) => contentId),
      }),
    });
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    res.status(503).json({ error: { code: "RECOMMENDATIONS_UNAVAILABLE", message: "Recommendations are temporarily unavailable." } });
    return;
  }
  if (!processorResponse.ok) {
    res.status(503).json({ error: { code: "RECOMMENDATIONS_UNAVAILABLE", message: "Recommendations are temporarily unavailable." } });
    return;
  }
  const result = await processorResponse.json() as { recommendations: { content_id: string; score: number; reason: string }[]; strategy: string };
  const byId = new Map(candidates.map((item) => [item.id, item]));
  const recommended = result.recommendations.flatMap((item) => {
    const content = byId.get(item.content_id);
    return content ? [{ ...content, score: item.score, reason: item.reason }] : [];
  });
  res.json({ data: recommended, strategy: result.strategy });
}));

api.get("/openapi.json", (_req, res) => res.json(openApiSpec));
app.use("/api/v1", api);
app.use((_req, res) => res.status(404).json({ error: { code: "NOT_FOUND", message: "The requested resource was not found." } }));
app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ZodError) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Request validation failed.", details: err.flatten().fieldErrors } });
    return;
  }
  if (err instanceof multer.MulterError) {
    res.status(err.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ error: { code: "UPLOAD_ERROR", message: "The uploaded file could not be accepted." } });
    return;
  }
  if (err.message === "Unsupported media type.") {
    res.status(415).json({ error: { code: "UNSUPPORTED_MEDIA_TYPE", message: "Upload an MP4, WebM, or QuickTime video." } });
    return;
  }
  if ((err as { code?: string }).code === "P2002") {
    res.status(409).json({ error: { code: "CONFLICT", message: "This operation conflicts with an existing record." } });
    return;
  }
  if ((err as { code?: string }).code === "P2025") {
    res.status(404).json({ error: { code: "RECORD_NOT_FOUND", message: "The requested record was not found." } });
    return;
  }
  console.error(JSON.stringify({ level: "error", requestId: req.requestId, message: err.message }));
  res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred." } });
});

function publicUser(user: { id: string; email: string; name: string; role: Role }) {
  return { id: user.id, email: user.email, name: user.name, role: user.role };
}
function routeParam(req: Request, name: string): string {
  const value = req.params[name];
  return Array.isArray(value) ? value[0] ?? "" : value;
}
function slugify(value: string) {
  return value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
function isLocalDevelopmentOrigin(origin: string) {
  if (process.env.NODE_ENV === "production") return false;
  try {
    const url = new URL(origin);
    return url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  } catch {
    return false;
  }
}

const openApiSpec = {
  openapi: "3.1.0",
  info: { title: "StreamSphere API", version: "1.0.0", description: "Catalog, account, entitlements, playback, and media operations API." },
  servers: [{ url: "http://localhost:4000/api/v1" }],
  components: {
    securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
    schemas: {
      Error: { type: "object", properties: { error: { type: "object", properties: { code: { type: "string" }, message: { type: "string" } }, required: ["code", "message"] } } },
      CatalogPage: { type: "object", properties: { data: { type: "array", items: { type: "object" } }, pagination: { type: "object" } } },
    },
  },
  paths: {
    "/health": { get: { summary: "Liveness", responses: { "200": { description: "API is running." } } } },
    "/ready": { get: { summary: "Readiness", responses: { "200": { description: "API and database are ready." } } } },
    "/auth/register": { post: { summary: "Create a viewer account", responses: { "201": { description: "Account created." }, "400": { description: "Invalid input." }, "409": { description: "Email is already registered." } } } },
    "/auth/login": { post: { summary: "Sign in", responses: { "200": { description: "Access and refresh tokens." }, "401": { description: "Invalid credentials." } } } },
    "/auth/refresh": { post: { summary: "Rotate refresh token", responses: { "200": { description: "Rotated credentials." }, "401": { description: "Invalid refresh token." } } } },
    "/catalog": { get: { summary: "Search published titles", parameters: [{ name: "q", in: "query", schema: { type: "string" } }, { name: "category", in: "query", schema: { type: "string" } }, { name: "page", in: "query", schema: { type: "integer", minimum: 1 } }, { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 50 } }], responses: { "200": { description: "Paginated catalog." } } } },
    "/catalog/{id}": { get: { summary: "Get published title", parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Title details." }, "404": { description: "Title not found." } } } },
    "/playback/authorize": { post: { summary: "Check subscription and create session", security: [{ bearerAuth: [] }], responses: { "201": { description: "Short-lived playback URL." }, "403": { description: "Active subscription required." }, "409": { description: "Device limit reached." } } } },
    "/play/{token}": { get: { summary: "Validate signed playback access", parameters: [{ name: "token", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Protected media URL." }, "403": { description: "Session or entitlement expired." } } } },
    "/playback/{sessionId}/refresh": { post: { summary: "Rotate playback URL while entitlement remains active", security: [{ bearerAuth: [] }], responses: { "200": { description: "New short-lived playback URL." }, "403": { description: "Session or subscription expired." } } } },
    "/subscriptions/me": { get: { summary: "Get current subscription", security: [{ bearerAuth: [] }], responses: { "200": { description: "Active plan or null." } } } },
    "/subscriptions/checkout": { post: { summary: "Create sandbox subscription", security: [{ bearerAuth: [] }], responses: { "201": { description: "Sandbox subscription created." } } } },
    "/subscriptions/me/cancel": { post: { summary: "Cancel my active subscription", security: [{ bearerAuth: [] }], responses: { "204": { description: "Subscription canceled." }, "404": { description: "No active plan." } } } },
    "/playlists": { get: { summary: "List my playlists", security: [{ bearerAuth: [] }], responses: { "200": { description: "Playlists." } } }, post: { summary: "Create playlist", security: [{ bearerAuth: [] }], responses: { "201": { description: "Playlist created." } } } },
    "/watch-progress": { get: { summary: "Get viewing history", security: [{ bearerAuth: [] }], responses: { "200": { description: "Recent progress." } } } },
    "/watch-progress/{contentId}": { put: { summary: "Synchronize watch position", security: [{ bearerAuth: [] }], responses: { "200": { description: "Progress stored." } } } },
    "/admin/content": { post: { summary: "Create catalog draft", security: [{ bearerAuth: [] }], responses: { "201": { description: "Draft created." }, "403": { description: "Editor role required." } } } },
    "/admin/content/{id}/assets": { post: { summary: "Upload media and enqueue processing", security: [{ bearerAuth: [] }], responses: { "202": { description: "Upload accepted." }, "413": { description: "File too large." } } } },
    "/admin/jobs": { get: { summary: "List processing jobs", security: [{ bearerAuth: [] }], responses: { "200": { description: "Job statuses." } } } },
    "/admin/analytics": { get: { summary: "Aggregate platform analytics", security: [{ bearerAuth: [] }], responses: { "200": { description: "Usage aggregates." } } } },
    "/recommendations": { get: { summary: "Get personalized recommendations", security: [{ bearerAuth: [] }], responses: { "200": { description: "Ranked catalog results." }, "503": { description: "Processor unavailable." } } } },
  },
} as const;

export { app, mediaQueue };
