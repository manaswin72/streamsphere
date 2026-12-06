import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import jwt, { JwtPayload } from "jsonwebtoken";
import { Role } from "@prisma/client";

const accessSecret = process.env.JWT_SECRET ?? "development-access-secret-change-me";
const playbackSecret = process.env.PLAYBACK_SECRET ?? "development-playback-secret-change-me";
if (process.env.NODE_ENV === "production" && (
  accessSecret.startsWith("development-") ||
  playbackSecret.startsWith("development-") ||
  accessSecret.startsWith("replace-this") ||
  playbackSecret.startsWith("replace-this") ||
  !process.env.JWT_REFRESH_SECRET ||
  process.env.JWT_REFRESH_SECRET.length < 32 ||
  process.env.JWT_REFRESH_SECRET.startsWith("replace-this")
)) {
  throw new Error("Production requires unique JWT_SECRET, JWT_REFRESH_SECRET, and PLAYBACK_SECRET values.");
}

export type AccessClaims = JwtPayload & { sub: string; role: Role; email: string };
export type PlaybackClaims = JwtPayload & { sub: string; contentId: string; sessionId: string };

export const hashPassword = (password: string) => bcrypt.hash(password, 12);
export const verifyPassword = (password: string, hash: string) => bcrypt.compare(password, hash);
export const hashToken = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

export function issueAccessToken(user: { id: string; role: Role; email: string }) {
  const expiresIn = Number(process.env.ACCESS_TOKEN_TTL_SECONDS ?? 900);
  if (!Number.isInteger(expiresIn) || expiresIn < 60 || expiresIn > 3600) {
    throw new Error("ACCESS_TOKEN_TTL_SECONDS must be an integer from 60 through 3600.");
  }
  return jwt.sign({ role: user.role, email: user.email }, accessSecret, {
    subject: user.id,
    expiresIn,
  });
}

export function verifyAccessToken(token: string): AccessClaims {
  return jwt.verify(token, accessSecret) as AccessClaims;
}

export function issuePlaybackToken(claims: { userId: string; contentId: string; sessionId: string }) {
  const ttl = Number(process.env.PLAYBACK_TOKEN_TTL_SECONDS ?? 300);
  return jwt.sign({ contentId: claims.contentId, sessionId: claims.sessionId }, playbackSecret, {
    subject: claims.userId,
    jwtid: crypto.randomUUID(),
    expiresIn: ttl,
  });
}

export function verifyPlaybackToken(token: string): PlaybackClaims {
  return jwt.verify(token, playbackSecret) as PlaybackClaims;
}
