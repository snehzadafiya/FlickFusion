# FlickFusion 24/7 Cloud Hosting Guide (Managed PaaS)

Deploy FlickFusion so anyone can open the **website in Chrome/Safari (desktop or phone — no app install required)** or connect the **Android APK** from anywhere 24/7 on free HTTPS subdomains.

---

## Architecture Overview

| Part | Recommended Host | Free HTTPS URL Example | Notes |
| --- | --- | --- | --- |
| **Web Frontend** (`apps/web`) | **Vercel** or **Cloudflare Pages** (Free) | `https://flickfusion-web.vercel.app` or `.pages.dev` | Static SPA + PWA (`vercel.json` & `_redirects` included) |
| **Backend API** (`services/api`) | **Railway** (or Render) | `https://flickfusion-api.up.railway.app` | Docker (`services/api/Dockerfile`), auto-runs `prisma migrate deploy` |
| **PostgreSQL (`pgvector`)** | **Neon** / **Supabase** (Free) or Railway Postgres | Managed `DATABASE_URL` | Keep `pgvector` extension enabled (`CREATE EXTENSION IF NOT EXISTS vector`) |
| **Redis** | **Upstash** (Free) or Railway Redis | Managed `REDIS_URL` | Used for presence cache, rate limits & realtime coordination |
| **Python AI Service** (`services/ai-service`) *(Optional)* | **Railway** / **Render** | Internal or `https://flickfusion-ai...` | Whisper subtitles, translation, semantic scene search & assistant |

> **Important Free-Tier Notes:**
> - **Render Free Web Services** sleep after 15 minutes of inactivity and wipe local `/app/storage` files on restart unless you attach a paid persistent disk. Render Free PostgreSQL also expires after 30 days.
> - **Vercel / Cloudflare Pages + Neon (DB) + Upstash (Redis)** all stay active on free tiers, while **`services/api`** needs persistent volume `/app/storage` (available on **Railway** Hobby/Trial or a VPS) if you want uploaded videos and thumbnails to persist across redeploys.

---

## Step 1 — Provision PostgreSQL & Redis

1. **PostgreSQL (`DATABASE_URL`):**
   - Create a database on **Neon** (https://neon.tech), **Supabase**, or **Railway PostgreSQL**.
   - Run once in your database SQL editor so AI semantic search works too:
     ```sql
     CREATE EXTENSION IF NOT EXISTS vector;
     ```
2. **Redis (`REDIS_URL`):**
   - Create a free Redis database on **Upstash** (use the `rediss://` connection URL) or add **Railway Redis**.

---

## Step 2 — Deploy `services/api` (Railway or Render)

1. Push your latest FlickFusion commit to GitHub (`git push`).
2. Create a new project in **Railway** from your GitHub repo:
   - Keep **Root Directory** at `/` (repo root) and set **Config File Path** to `services/api/railway.toml` *(or in Render, create a Docker Web Service with Repo Root `.` and Dockerfile Path `services/api/Dockerfile`)*.
3. Attach a **Persistent Volume** mounted at:
   ```text
   /app/storage
   ```
4. Generate 3 strong 64-character random secrets locally (run in PowerShell):
   ```powershell
   node -e "for (let i = 0; i < 3; i++) console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
5. Set these **Environment Variables** on the API service *(replace the placeholder URLs once Vercel/Railway give you your `.vercel.app` and `.up.railway.app` links)*:

   ```env
   NODE_ENV=production
   API_HOST=0.0.0.0
   DATABASE_URL=<your-postgresql-connection-string>
   REDIS_URL=<your-redis-or-rediss-connection-string>
   JWT_ACCESS_SECRET=<generated-secret-1>
   JWT_REFRESH_SECRET=<generated-secret-2>
   MEDIA_TOKEN_SECRET=<generated-secret-3>

   API_BASE_URL=https://<your-api-subdomain>.up.railway.app
   WEB_APP_URL=https://<your-web-subdomain>.vercel.app
   CORS_ORIGINS=https://<your-web-subdomain>.vercel.app

   MEDIA_PROCESS_INLINE=true
   REMOTE_RELAY_ENABLED=true
   MEDIA_STORAGE_PATH=/app/storage/media
   AVATAR_STORAGE_PATH=/app/storage/avatars
   THUMBNAIL_STORAGE_PATH=/app/storage/thumbnails
   HLS_STORAGE_PATH=/app/storage/hls
   SUBTITLE_STORAGE_PATH=/app/storage/subtitles
   ```

6. Verify the deployed API returns `200 OK` at:
   `https://<your-api-subdomain>.up.railway.app/api/health`

*(Why `MEDIA_PROCESS_INLINE=true`? Because managed PaaS volumes attach to one service container. Setting `MEDIA_PROCESS_INLINE=true` lets the API run FFmpeg thumbnails, duration probing, and HLS transcoding directly on `/app/storage` without needing a separate worker container.)*

---

## Step 3 — Deploy `apps/web` (Vercel or Cloudflare Pages — Free HTTPS Website)

### Option A: Vercel
1. Go to https://vercel.com/new and import your FlickFusion GitHub repository.
2. Set **Root Directory** to `apps/web` *(Vercel will automatically read [`apps/web/vercel.json`](../apps/web/vercel.json) for build command and SPA rewrites)*.
3. Add **Environment Variable**:
   ```env
   VITE_API_URL=https://<your-api-subdomain>.up.railway.app/api
   ```
4. Click **Deploy**.

### Option B: Cloudflare Pages
1. Go to **Workers & Pages -> Create -> Pages -> Connect to Git**.
2. Leave **Root directory** empty (repo root) and set:
   - **Build command:** `pnpm build:packages && pnpm --filter @flickfusion/web build`
   - **Build output directory:** `apps/web/dist`
3. Add **Environment Variable**:
   ```env
   VITE_API_URL=https://<your-api-subdomain>.up.railway.app/api
   ```
4. Deploy — `apps/web/public/_redirects` automatically enables client-side routing on `.pages.dev`.

5. **Final Step after Web deploys:** Copy your live `https://...vercel.app` (or `.pages.dev`) URL back into `WEB_APP_URL` and `CORS_ORIGINS` on your `services/api` host and redeploy/restart `api` so CORS and `SameSite=None` cookies allow your website cleanly.

---

## Step 4 — Optional: Deploy `services/ai-service`

1. Add a second service in Railway using **Root Directory** `/` and **Config File Path** `services/ai-service/railway.toml`.
2. Set:
   ```env
   WHISPER_MODEL_SIZE=tiny
   WHISPER_DEVICE=cpu
   GEMINI_API_KEY=<optional-gemini-key>
   OPENAI_API_KEY=<optional-openai-key>
   ```
   *(Use `tiny` or `base` Whisper models depending on container RAM — `tiny` is safest on 1–2 GB RAM.)*
3. On **`services/api`**, add:
   ```env
   AI_SERVICE_URL=https://<your-ai-service-url>
   AI_REMOTE_STREAM_FETCH=true
   ```
   *(Setting `AI_REMOTE_STREAM_FETCH=true` makes the API pass signed HTTPS stream URLs to Faster-Whisper so separate containers work without shared disk.)*

---

## Step 5 — Point Your Android APK to the Cloud Server (Anywhere Access)

Once your API is live on `https://<your-api-subdomain>.up.railway.app`, point EAS Build to it so your phone APK works on mobile data and any Wi-Fi network:

```powershell
cd C:\Users\snehz\.gemini\antigravity\scratch\FlickFusion\apps\mobile
eas env:set --name EXPO_PUBLIC_API_URL --value https://<your-api-subdomain>.up.railway.app/api --environment preview --visibility plaintext
eas build --profile preview --platform android
```
