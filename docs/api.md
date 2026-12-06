# API reference

Base URL: `http://localhost:4000/api/v1`. JSON requests use `Content-Type:
application/json`. Protected endpoints use `Authorization: Bearer <access-token>`.
Paginated catalog responses include `{ data, pagination: { page, limit, total, pages } }`.

Swagger/OpenAPI JSON is served at `/api/v1/openapi.json`.

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/health`, `/ready` | Public | Liveness and dependency readiness |
| POST | `/auth/register`, `/auth/login` | Public | Create account / sign in |
| POST | `/auth/refresh` | Refresh token | Rotate refresh token and issue access token |
| POST | `/auth/logout` | Viewer | Revoke supplied refresh token |
| GET | `/me` | Viewer | Current account |
| GET | `/catalog?q=&category=&page=&limit=` | Public | Search and browse published catalog |
| GET | `/catalog/{id-or-slug}` | Public | Published title detail |
| POST | `/admin/content` | Editor/Admin | Create draft metadata |
| GET/PATCH | `/admin/content[/{id}]` | Editor/Admin/Media Ops | Review/update content |
| POST | `/admin/content/{id}/assets` | Admin/Media Ops | Upload video (multipart `file`) |
| GET | `/admin/jobs` | Admin/Media Ops | Processing status |
| POST | `/admin/jobs/{id}/retry` | Admin/Media Ops | Retry retained job |
| GET | `/subscriptions/me` | Viewer | Current active sandbox subscription |
| POST | `/subscriptions/checkout` | Viewer | Create BASIC/STANDARD/PREMIUM sandbox plan |
| POST | `/subscriptions/me/cancel` | Viewer | Cancel own active sandbox plan |
| POST | `/admin/subscriptions/{id}/cancel` | Support/Admin | Cancel subscription |
| POST | `/playback/authorize` | Viewer | Check entitlement and create playback session |
| POST | `/playback/{sessionId}/refresh` | Session owner | Rotate short-lived link while entitlement is active |
| GET | `/play/{signed-token}` | Signed token | Revalidate session/entitlement, return protected media URL |
| GET | `/media/{storage-key}?token=...` | Signed token | Stream bytes only while session and entitlement remain valid |
| POST | `/playback/{sessionId}/revoke` | Session owner | Revoke playback session |
| GET/POST | `/playlists` | Viewer | List/create playlists |
| POST/DELETE | `/playlists/{id}/items[/{contentId}]` | Playlist owner | Add/remove catalog title |
| GET | `/watch-progress` | Viewer | History |
| PUT | `/watch-progress/{contentId}` | Viewer | Sync position and completion |
| GET | `/recommendations` | Viewer | Personalized ranked titles / new-user fallback |
| GET | `/admin/analytics` | Support/Admin | Aggregate usage counters |

All errors use `{ "error": { "code": "...", "message": "...", "details"?: ... } }`.
Input validation failures are 400, unauthenticated requests 401, denied access 403, missing
records 404, conflicts 409, and unavailable processing 503.

Downloadable import collection: `postman/StreamSphere.postman_collection.json`.
