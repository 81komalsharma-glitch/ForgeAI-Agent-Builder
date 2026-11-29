# Deployment Guide — Google Cloud Run

ForgeAI runs as a single Node.js + Express full-stack service (`server.ts`) that serves both the `/api/*` backend and the compiled React SPA (`dist/`) in production (`NODE_ENV=production`).

## 1. Environment Variables & Secrets

| Variable | Required | Description |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | Yes | Server-side Google Gemini API key. Never expose to client code or `VITE_*` variables. Store in Google Secret Manager on Cloud Run. |
| `PORT` | Optional | Listening port injected automatically by Cloud Run (defaults to `3000` locally; server binds `0.0.0.0`). |
| `NODE_ENV` | Production | Must be `production` so Express serves static assets from `dist/`. |
| `APP_URL` | Optional | Public service URL for reference. |

When `GEMINI_API_KEY` is missing or left as the placeholder `MY_GEMINI_API_KEY`, `/api/health` reports `geminiConfigured: false` and AI endpoints return `"GEMINI_API_KEY is not configured on the server."` without crashing the server.

## 2. Persistence Warning (Important for Cloud Run)

By default, ForgeAI persists project JSON files, uploaded raw documents, and extracted text under `./data/` on the local filesystem:
- `data/projects/`
- `data/uploads/`
- `data/extracted/`

**Cloud Run containers use an ephemeral root filesystem.** Without external storage, container restarts, scaling to zero, or new revisions will wipe `data/`.

For durable production use on Cloud Run, configure one of:
1. **Cloud Storage FUSE volume mount** mounted to `/app/data` (recommended minimal-change setup on Cloud Run gen2).
2. **Cloud Filestore NFS mount** mounted to `/app/data` for shared multi-instance read/write access.
3. **Database migration** (future enhancement: move project state to Firestore / Cloud SQL and raw files to Cloud Storage buckets).

Set `--max-instances=1` (or `--concurrency` limits) if using single-writer local JSON files on a mounted volume so concurrent writes do not race.

## 3. Local Production Verification

```bash
npm run build
NODE_ENV=production PORT=3001 npm start
```

Verify:
- `GET http://localhost:3001/api/health` returns `{ "status": "ok", ... }`
- `GET http://localhost:3001/` serves the React SPA from `dist/index.html`
- Unknown API paths (e.g. `GET http://localhost:3001/api/unknown`) return HTTP `404` JSON `{ "error": "API route not found." }`

## 4. Building & Deploying Container (Run Only With Approval)

```bash
# Build container image locally or via Cloud Build
docker build -t forgeai:latest .

# Example Cloud Run deploy command using Secret Manager (do not commit secrets)
gcloud run deploy forgeai \
  --source . \
  --region us-central1 \
  --allow-unauthenticated \
  --set-secrets GEMINI_API_KEY=forgeai-gemini-api-key:latest
```

*Note: Container deployment has not been executed automatically; `Dockerfile`, `.dockerignore`, and production server mode are prepared for deployment.*
