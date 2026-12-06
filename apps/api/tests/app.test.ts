import request from "supertest";
import { describe, expect, it } from "vitest";
import { app } from "../src/app";

describe("StreamSphere API boundary behavior", () => {
  it("reports API liveness without requiring database access", async () => {
    const response = await request(app).get("/api/v1/health");
    expect(response.status).toBe(200);
    expect(response.body.status).toBe("ok");
    expect(response.headers["x-request-id"]).toBeTruthy();
  });

  it("allows local development frontends on alternate ports", async () => {
    const response = await request(app).get("/api/v1/health").set("Origin", "http://localhost:3004");
    expect(response.headers["access-control-allow-origin"]).toBe("http://localhost:3004");
  });

  it("does not grant CORS access to unrelated origins", async () => {
    const response = await request(app).get("/api/v1/health").set("Origin", "https://untrusted.example");
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("rejects protected playback authorization without an access token", async () => {
    const response = await request(app).post("/api/v1/playback/authorize").send({ contentId: "x", deviceId: "browser" });
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("does not allow malformed or expired playback links", async () => {
    const response = await request(app).get("/api/v1/play/not-a-signed-token");
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("PLAYBACK_TOKEN_INVALID");
  });

  it("validates catalog pagination before querying data", async () => {
    const response = await request(app).get("/api/v1/catalog?page=0");
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });
});
