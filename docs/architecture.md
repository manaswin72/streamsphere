# StreamSphere architecture

```mermaid
flowchart LR
  Browser[Next.js App Router] -->|REST / JWT| API[Express API]
  API --> PG[(PostgreSQL / Prisma)]
  API --> Redis[(Redis / BullMQ)]
  Redis --> Worker[Node media worker]
  Worker -->|HTTP, timeout| Processor[FastAPI processor]
  Worker --> PG
  Processor --> Media[(Shared local media volume)]
  API -->|Entitlement-checked, short-lived URL| Browser
  Browser -->|Signed playback token| API
  API --> Media
```

## Ownership and boundaries

- **Express API** is authoritative for users, roles, catalog, assets, processing jobs,
  subscriptions, playlists, playback sessions, and viewing progress. Prisma/PostgreSQL
  owns these records and enforces relations and uniqueness.
- **FastAPI** is stateless and owns no authoritative customer or catalog records. It
  validates/inspects uploaded files, generates thumbnails with ffprobe/ffmpeg, and ranks
  candidates supplied by Express.
- **Redis/BullMQ** is a retryable work queue only. Job state and retry errors are persisted
  in PostgreSQL. Jobs use stable IDs and `asset:<id>:v1` idempotency keys.
- **Media files** use a shared Docker volume in local development. This is a local adapter,
  not production object storage. Replace it with private S3-compatible storage, signed CDN
  origin access, lifecycle policies, and key management before production use.

## Important decisions

- Short-lived access JWTs are separate from rotating, opaque refresh tokens; refresh tokens
  are stored only as SHA-256 hashes and revoked during rotation/logout.
- Playback URLs carry a five-minute signed token. Every playback and media-byte request
  rechecks the persisted session, revocation/expiry, current subscription, and content/asset
  relationship. A previously issued token cannot outlive a canceled subscription.
- Device capacity counts distinct devices with unexpired sessions. Increase/decrease limits
  using `MAX_ACTIVE_DEVICES`.
- Demo checkout creates an explicitly sandbox subscription and never calls a real payment
  processor. Email, external CDN, and cloud storage are not configured in this local build.
- The API returns a consistent `{ data }` success shape or `{ error: { code, message } }`
  failure shape. `x-request-id` is accepted or generated on each request.

## Production hardening still required

Configure HTTPS/reverse proxy, production database/Redis with TLS and credentials,
secret management, private object storage/CDN origin access, payment-provider webhook
signature verification, email provider, rate limiting, backup/restore drills, log/metrics
export, and deployment-specific resource/network policies. The local Compose stack is for
learning and demonstration, not production deployment.
