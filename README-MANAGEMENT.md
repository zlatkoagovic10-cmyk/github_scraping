# GitHub Scraper Management Platform

Web UI + FastAPI API to control the GitHub user scraper stored in Supabase. No Redis required.

## Architecture

```
Next.js (admin UI) ──JWT──► FastAPI API ──► Supabase (PostgreSQL)
                                │
                                ├── background thread ──► GitHub API
                                └── APScheduler (in API) ──► scheduled_jobs
```

Scrape jobs and cron schedules run inside the API process (background threads + scheduler).

## 1. Database setup (Supabase)

1. Run `schema/github_users.sql` (if not already).
2. Run `schema/management_tables.sql`.
3. Run `schema/github_users_enrichment.sql` (bio, email sources, full `profile_data` JSON).
4. Run `schema/github_users_country_indexes.sql` (per-country indexes for fast filtering).
5. Run `schema/country_stats.sql` (live per-country counts; auto-updates on every upsert).
6. Run `schema/app_releases.sql` (client/extension downloads for login page).
3. Enable **Realtime** for `scraping_runs`:
   - Database → Replication → add `scraping_runs` to `supabase_realtime` publication.
4. **Auth options** (pick one):
   - **Register in the UI:** Open `/register`, create an account (grants admin automatically if `ALLOW_PUBLIC_REGISTRATION=true`).
   - **Or** create a user in Supabase Dashboard → Authentication, then set role:

```sql
UPDATE auth.users
SET raw_app_meta_data = raw_app_meta_data || '{"role": "admin"}'::jsonb
WHERE id = 'USER_UUID';
```

5. Supabase → **Authentication → Providers → Email**: disable **Confirm email** for local dev (optional; the app registers via the API without sending email).

**"Email rate limit exceeded" on Register?** Supabase limits how many sign-up emails can be sent per hour. The app now uses `POST /auth/register` on your API instead (no email). If you still hit limits, open Supabase → **Authentication → Rate Limits** and increase sign-up/email limits, or wait ~1 hour.

## 2. Environment variables

### Backend (`backend/.env`)

```env
SUPABASE_URL=https://xxx.supabase.co
SUPABASE_SERVICE_ROLE_KEY=eyJ...
SUPABASE_JWT_SECRET=your-jwt-secret-from-project-settings-api

TOKEN_ENCRYPTION_KEY=use-a-long-random-string-32chars+

API_HOST=0.0.0.0
API_PORT=8000
CORS_ALLOW_NETWORK=true
CORS_ORIGINS=http://localhost:3001
ADMIN_ROLE=admin
```

Generate encryption key: `python -c "import secrets; print(secrets.token_urlsafe(32))"`

JWT secret: Supabase Dashboard → Project Settings → API → JWT Secret.

### Frontend (`frontend/.env.local`)

```env
NEXT_PUBLIC_SUPABASE_URL=https://xxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...
NEXT_PUBLIC_API_URL=http://localhost:8000
```

## 3. Prerequisites

- **Python 3.11+** and **Node.js 18+**
- No Redis, no Celery, no separate worker process

```bash
cp backend/.env.example backend/.env
# Edit backend/.env with your values
```

## 4. LAN server (other PCs connect to your computer)

Your PC acts as the server. Services listen on **all interfaces** (`0.0.0.0`), not only `localhost`.

**1. Find your LAN IP**

```powershell
.\scripts\show-lan-urls.ps1
```

**2. Set `frontend/.env.local`**

```env
NEXT_PUBLIC_API_URL=http://YOUR_LAN_IP:8000
```

Replace `YOUR_LAN_IP` with the address from step 1 (e.g. `192.168.1.100`). Other PCs use this URL in the browser; do not use `localhost` here.

**3. Optional: add your IP to `backend/.env` CORS**

```env
CORS_ORIGINS=http://localhost:3001,http://192.168.1.100:3001
CORS_ALLOW_NETWORK=true
```

(`CORS_ALLOW_NETWORK=true` already allows private LAN IPs automatically.)

**4. Supabase Auth → URL Configuration**

Add redirect URLs:

- `http://YOUR_LAN_IP:3001/**`
- `http://localhost:3001/**` (for local testing)

**5. Windows Firewall**

Allow inbound **TCP 3001** (frontend) and **TCP 8000** (API):

```powershell
New-NetFirewallRule -DisplayName "GitHub Scraper API" -Direction Inbound -Protocol TCP -LocalPort 8000 -Action Allow
New-NetFirewallRule -DisplayName "GitHub Scraper UI" -Direction Inbound -Protocol TCP -LocalPort 3001 -Action Allow
```

**6. Other PCs**

Open `http://YOUR_LAN_IP:3001` in their browser (same Wi‑Fi / LAN). Only ports **3001** and **8000** need to be open.

**7. Other PCs stuck on “Loading…” or `webpack-hmr` WebSocket errors**

Two causes:

1. **Auth hang** — fixed: session check uses a timeout and redirects to login instead of spinning forever.
2. **Next.js dev HMR** — from another PC, Turbopack HMR WebSockets often fail.

**On the server PC, use one of these:**

```powershell
# Recommended for LAN (no HMR, no WebSocket errors)
cd frontend
npm run build
npm run start:lan

# Or dev mode for LAN (webpack, HMR disabled)
npm run dev:lan
```

Set your IP in `frontend/.env` (from `.\scripts\show-lan-urls.ps1`):

```env
DEV_ALLOWED_ORIGINS=172.20.1.57,172.20.1.57:3001
```

**Supabase Auth → URL Configuration** must include `http://YOUR_LAN_IP:3001/**`.

Other PCs must **sign in** at `http://YOUR_LAN_IP:3001/login` first (sessions are per browser, not shared from the server PC).

**Port 3000 already in use?** The frontend defaults to **3001**. Change `PORT` in `frontend/.env` and `-p` in `package.json` if you need another port.

---

## 5. Run locally

Open **two terminals** on the server PC.

**Terminal 1 – API** (scrapes + scheduler run inside this process)

```powershell
cd backend
pip install -r requirements.txt
$env:PYTHONPATH="."
.\start-api.ps1
```

Or: `python run_api.py` (on Windows, reload is off by default to avoid spawn errors).

**Windows traceback / multiprocessing error?** Use `start-api.ps1` or:

```powershell
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000
```

If packages look broken (`~vicorn` warnings), reinstall:

```powershell
pip install --force-reinstall uvicorn[standard] pydantic pydantic-settings
```

**Terminal 2 – Frontend** (binds to `0.0.0.0`)

```bash
cd frontend
npm install
npm run dev
```

- On server: http://localhost:3001 and http://YOUR_LAN_IP:3001  
- API: http://YOUR_LAN_IP:8000  

Sign in at `/login` or register at `/register`.

**"Failed to fetch" on login?** Set `NEXT_PUBLIC_SUPABASE_URL` in `frontend/.env` to your real project URL (not `your-project.supabase.co`).

> Keep the API terminal running while scrapes are active. Restarting the API stops in-progress scrapes.

## 6. API endpoints

| Method | Path | Description |
|--------|------|-------------|
| POST | `/scrape/start` | Start run (body: `{ config }`) |
| GET | `/scrape/status/{run_id}` | Run status |
| POST | `/scrape/stop/{run_id}` | Graceful stop |
| GET | `/scrape/runs` | List runs |
| GET | `/scrape/dashboard` | Stats |
| GET | `/users` | Paginated users + filters |
| GET | `/users/export` | CSV/JSON export |
| POST | `/tokens` | Add encrypted token |
| GET | `/tokens` | List tokens |
| PATCH | `/tokens/{id}` | Activate/deactivate |
| POST | `/schedule` | Create cron job |
| GET | `/schedule` | List schedules |

All routes require `Authorization: Bearer <supabase_access_token>` and `app_metadata.role = admin`.

## 7. Example workflow

1. Log in at `/login`.
2. **Tokens** → add a GitHub PAT (stored encrypted).
3. **New Scrape** → select US, India, UK, max 100 → start.
4. **Live progress** updates via Supabase Realtime + polling.
5. **Users** → filter country India → Export CSV.
6. **Schedules** → cron `0 2 * * 1` (Monday 2:00 UTC).

## 8. Distribute client / extension (download before sign-up)

Visitors on **Login** and **Register** see:

> **Download the program as an example before signing up**

### Admin workflow

1. Sign in → **Releases**.
2. Upload a ZIP (browser extension or client package). Check **Set as the public example download**.
3. Other users open your site `/login` or `/register` and click the download link (no account required).

### Package the sample Chrome extension

```powershell
.\scripts\package-client-extension.ps1
```

Upload `dist/github-scraper-client-extension.zip` on the Releases page.

Files are stored on the API server under `backend/releases/` (not in git).

**Large uploads:** The admin UI sends files directly to FastAPI on port **8000** (not through the Next.js proxy) to avoid the 10MB proxy limit. Ensure port 8000 is reachable on your LAN. Optional: `NEXT_PUBLIC_API_DIRECT_URL=http://192.168.x.x:8000` in `frontend/.env`.

### API (public, no auth)

| Endpoint | Purpose |
|----------|---------|
| `GET /releases/example` | Metadata for the current example |
| `GET /releases/example/download` | Download the example file |

## 9. Security notes

- Backend uses **service role** key (bypasses RLS) for background jobs and API writes.
- Frontend uses **anon key** + user JWT; RLS enforces admin on direct Supabase reads (Realtime).
- Never expose `SUPABASE_SERVICE_ROLE_KEY` or `TOKEN_ENCRYPTION_KEY` to the browser.
- Rotate GitHub tokens in **Tokens** UI; only ciphertext is stored in `github_tokens.token_value`.

## 10. Project layout

```
backend/app/
  main.py              # FastAPI + APScheduler
  routers/             # scrape, users, tokens, schedule
  scraper/core.py      # Scrape logic
  services/            # scrape_job, job_runner, scheduler
frontend/src/app/      # Next.js pages
schema/                # SQL migrations
```

Legacy CLI: `scrape_github_users.py` (standalone). New runs should use the management UI or `POST /scrape/start`.

## 11. Chrome extension (archive outreach)

The extension in `extension/` reads `github_users` **directly from Supabase** (anon key). No extension server and no GitHub token.

1. Run scraper SQL plus `schema/extension_anon_read.sql`.
2. Scrape users in the admin UI.
3. Load unpacked extension from `extension/`; set Supabase URL + anon key in the popup (defaults match `frontend/.env`).
4. On GitHub, open the panel, choose a country, and use **Send** to open Gmail/Outlook compose for archived emails.
