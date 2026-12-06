# StreamSphere

StreamSphere is a local OTT streaming platform project: browse a seeded catalog, create
accounts, manage sandbox subscriptions and playlists, authorize protected playback, upload
and process media, synchronize viewing progress, and inspect basic recommendations and
analytics.

## Run it

**Prerequisites:** Docker Desktop with Compose, at least 4 GB available memory, and an
internet connection for initial container builds and demo artwork.

```sh
cp .env.example .env
docker compose up --build
```

Open [http://localhost:3000](http://localhost:3000). API health:
[http://localhost:4000/api/v1/health](http://localhost:4000/api/v1/health);
OpenAPI JSON:
[http://localhost:4000/api/v1/openapi.json](http://localhost:4000/api/v1/openapi.json).

The Compose stack includes Next.js, Express, PostgreSQL, Redis/BullMQ, the Node media
worker, FastAPI, and ffmpeg/ffprobe. Named volumes retain PostgreSQL data and test media.
`docker compose down` stops containers; `docker compose down -v` also removes the local
database/media data.

### Demo accounts

| Role | Email | Password |
|---|---|---|
| Admin | `admin@streamsphere.local` | `StreamSphereDemo!2025` |
| Viewer | `viewer@streamsphere.local` | `StreamSphereDemo!2025` |

The demo admin has a sandbox Premium subscription. New viewer accounts can select a plan
in Account. Sandbox checkout records an active plan but never processes real money.

## Feature map

- **Viewer:** searchable/category catalog, title detail, video player, watch progress,
  playlists, account, sandbox plan selection/cancellation, device-limited playback.
- **Editor:** create metadata drafts. **Media operations:** upload accepted video formats,
  watch asynchronous job status, recover failed processing. **Support/Admin:** subscription
  support actions and aggregate analytics. Protected operations are checked by the API.
- **Media processing:** ffprobe validation, thumbnail capture, H.264/AAC MP4 transcoding,
  persisted job state, stable idempotency key, bounded retries and recovery route.
- **Recommendations:** FastAPI scores synthetic watch history and includes a new-viewer
  editorial fallback; Express provides candidates from its catalog.
- **Reliability:** PostgreSQL constraints/migrations, refresh-token rotation/revocation,
  transactional device limits, server-side entitlement revalidation, request IDs, health and
  readiness endpoints, safe errors, and graceful API shutdown.

## Development

For local development outside Compose, start PostgreSQL 16 and Redis 7, then:

```sh
cp .env.example .env
npm install
npm run db:generate
npm run db:migrate --workspace @streamsphere/api
npm run db:seed
npm run dev --workspace @streamsphere/api
```

Start the processor in another terminal:

```sh
python3 -m venv services/processor/.venv
services/processor/.venv/bin/pip install -r services/processor/requirements.txt
MEDIA_DIR=./media services/processor/.venv/bin/uvicorn app.main:app --app-dir services/processor --reload --port 8000
```

Start the web app with `npm run dev --workspace @streamsphere/web`. Ensure API and
processor point to the same `MEDIA_DIR`.

## Tests and builds

```sh
npm run db:generate
npm test
python3 -m pytest -q
npm run build
docker compose config --quiet
```

API tests cover health/request IDs, authentication boundaries, invalid signed playback
links, and invalid pagination. Processor tests cover recommendation ranking/new-user
fallback, invalid limits, and unsafe/missing media. Full database-backed flows can be
demonstrated with the seeded Compose stack.

## Docs

- [Architecture and service ownership](docs/architecture.md)
- [Setup, demonstration, and failure recovery](docs/runbook.md)
- [API endpoints and error contract](docs/api.md)
- [Postman collection](postman/StreamSphere.postman_collection.json)

## Scope and honest limitations

This is an educational sandbox, not a production OTT service. Payment is simulated; the
local shared volume stands in for private object storage; media is served from the API
instead of a CDN; no real email provider is configured. Deployment HTTPS, production
secrets, remote backups/restore verification, production monitoring, webhook integration,
rate limiting, and cloud resource policies require environment-specific configuration.
Never upload real private or copyrighted media unless you have the rights to do so. Use
small test clips you own or generated test assets.
# streamsphere
