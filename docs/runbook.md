# Local runbook

## Start the stack

1. Copy `.env.example` to `.env`. For local development the example values work. Set
   independent random secrets before any production deployment.
2. Install Docker Desktop and Docker Compose.
3. Run `docker compose up --build`.
4. Open `http://localhost:3000`; API liveness is at
   `http://localhost:4000/api/v1/health`, and API readiness at
   `http://localhost:4000/api/v1/ready`.

The API container applies Prisma migrations and idempotently seeds demo titles and users.
Demo accounts: `admin@streamsphere.local` and `viewer@streamsphere.local`, password
`StreamSphereDemo!2025`. Change these credentials or remove demo seeding for a shared
environment. Demo catalog artwork loads from Unsplash URLs.

## Local development without Compose

Run PostgreSQL 16, Redis 7, and install ffmpeg/ffprobe. Copy `.env.example` to `.env`,
then run:

```sh
npm install
npm run db:generate
npm run db:migrate --workspace @streamsphere/api
npm run db:seed
npm run dev --workspace @streamsphere/api
```

In another terminal:

```sh
python3 -m venv services/processor/.venv
services/processor/.venv/bin/pip install -r services/processor/requirements.txt
MEDIA_DIR=./media services/processor/.venv/bin/uvicorn app.main:app --app-dir services/processor --reload --port 8000
```

In a third terminal run `npm run dev --workspace @streamsphere/web`.

## Demonstrate the media workflow

1. Sign in as the demo admin and open **Studio**.
2. Create a draft with publicly reachable poster/backdrop URLs.
3. Upload a small MP4/WebM/QuickTime test clip. The API accepts it into local storage and
   queues a retry-safe BullMQ job.
4. The worker calls FastAPI, which uses ffprobe to validate video metadata and ffmpeg to
   generate a thumbnail and browser-compatible H.264/AAC MP4 rendition. The worker marks
   the asset ready and title published.
5. Sign in as the demo admin (which has a sandbox Premium subscription) or create a viewer
   and use **Account → plan** to create a sandbox subscription.
6. Play a published title. The browser requests authorization and fetches the media only
   through a short-lived URL. Cancel/expire the subscription to verify old links stop
   working.

## Migrations, tests, and checks

```sh
npm run db:migrate --workspace @streamsphere/api
npm run db:generate
npm test
python3 -m pytest -q services/processor/tests
npm run build
```

Schema migrations are stored in `apps/api/prisma/migrations`. In development, use Prisma
Migrate to create and review migration SQL; deploy environments use `prisma migrate deploy`.

## Failures and recovery

- Failed/queued media jobs are listed in **Studio** and `GET /api/v1/admin/jobs`. Operators
  can retry a failed job with `POST /api/v1/admin/jobs/{id}/retry`.
- A processor outage causes bounded BullMQ retries with exponential backoff; the job and
  failure are retained in PostgreSQL.
- An unavailable processor makes `/recommendations` return a safe 503 rather than hiding
  the failure. The UI can continue to use catalog search.
- The database readiness endpoint is separate from liveness. Restarting application
  containers does not remove named PostgreSQL or media volumes.
