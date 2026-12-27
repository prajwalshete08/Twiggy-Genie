# Twiggy Genie

Full-stack AI food-ordering platform with per-user authentication, real-time ETA & order lifecycle simulation, an **M3 MCP Server** (for Claude Desktop, Cursor, and MCP Inspector), a **Gemini-powered M4 Genie Agent**, and **M5 Guardrails** enforced in Python code.

## Live Deployment (Vercel)

- **Web App (Frontend)**: https://twiggy-genie-l175-gj2h8trde-prajwalshete08.vercel.app/
- **API & Streamable HTTP MCP (`/mcp`)**: https://twiggy-genie-backend-4p26lh0nc-prajwalshete08.vercel.app/

---

## Implemented Milestones

- **M1 — Auth & Profile**: Argon2 password hashing + HS256 JWT auth (`/api/auth/signup`, `/api/auth/login`, `/api/auth/me`, `/api/profile`) with per-user `city`, `address`, `diet` (`veg`, `non-veg`, `jain`), `allergens`, and `default_budget`.
- **M2 — Commerce API & Order Simulator**: Restaurant & dish search (cuisine, veg, Jain, price, spice, rating, distance-based delivery ETA), separate per-restaurant carts (`GET /api/carts`), closed-restaurant blocking, `preview_order` → `place_order`, and simulated order lifecycle (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
- **M3 — MCP Server (`/mcp` & `stdio`)**:
  - 13 typed tools (`login`, `get_profile`, `search_restaurants`, `search_dishes`, `get_menu`, `get_cart`, `add_to_cart`, `update_cart_item`, `clear_cart`, `preview_order`, `place_order`, `list_orders`, `get_order`) with Pydantic `input_schema` and `output_schema`.
  - Strict `preview_order` → `place_order` confirmation ID enforcement (unexpired, unused, matching cart).
  - Gmail OTP → revocable `scope: "mcp"` Bearer JWT minting & revocation (`/api/auth/mcp-otp/request`, `/api/auth/mcp-otp/verify`, `/api/auth/mcp-tokens`).
- **M4 — Genie Agent (`/api/agent/chat`)**: Multi-turn Gemini (`google-genai`) concierge streaming via SSE with natural-language cart edits, clarifying questions, and mandatory preview confirmation before ordering.
- **M5 — Guardrails in Code**:
  - Blocks dishes containing user allergens or breaking `veg` / `jain` diet in `add_to_cart` and `update_cart_item`.
  - Requires explicit `high_value_confirmed=True` above ₹2,000 in `place_order`.
  - Neutralizes prompt-injection patterns in restaurant descriptions (`sanitize_untrusted_text`).

---

## Local Setup

### 1. Backend (`backend/.env`)

Create `backend/.env` with:

```env
DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/twiggy_genie
JWT_SECRET=replace-with-a-32-char-random-secret
GEMINI_API_KEY=your-google-ai-studio-key
GEMINI_MODEL=gemini-3.5-flash-lite

# Optional: Gmail SMTP for real OTP delivery (falls back to dev_otp if omitted)
SMTP_USER=your.bot@gmail.com
SMTP_APP_PASSWORD=xxxx xxxx xxxx xxxx
SMTP_FROM_EMAIL=your.bot@gmail.com

# Production security toggle (defaults to false; only accept Authorization: Bearer header)
ALLOW_QUERY_TOKEN=false
```

Start the FastAPI backend (which serves `/api/*` **and** Streamable HTTP `/mcp` on port `8000`):

```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

### 2. Frontend

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`.

---

## Connecting Claude / MCP Clients

1. Sign in to the web app → click **⚡ Connect Claude** (`/connect-claude`).
2. Click **Send Gmail OTP**, enter the 6-digit code, and click **Verify** to mint a 7-day revocable `scope: "mcp"` Bearer token.
3. Click **Copy Config JSON** and paste it into `%APPDATA%\Claude\claude_desktop_config.json` (or `AppData\Local\Claude-Data\<pkg>\claude_desktop_config.json` for the Windows Store version), then quit & reopen Claude Desktop.
4. For HTTP MCP clients / MCP Inspector, connect to `/mcp` with `Authorization: Bearer <token>`.
5. **Revoke Access**: Any issued MCP token can be revoked immediately from **⚡ Connect Claude** or **Profile → Issued MCP Tokens → Revoke**.

---

## Production Security Checklist

Before deploying `/mcp` live:
1. Set `ALLOW_QUERY_TOKEN=false` so tokens are only accepted via `Authorization: Bearer <token>` headers (never in URLs/proxy logs).
2. Serve exclusively over **HTTPS** (`https://...`).
3. Set a strong 32+ byte `JWT_SECRET` and restrict `CORS_ORIGINS` to your production frontend origin.
4. Keep `MCP_OTP_MAX_ATTEMPTS=5` enabled (locks out an OTP after 5 failed guesses).

---

## Deploying on Vercel

Both services are deployed as separate Vercel projects from this monorepo:

1. **Backend (`backend/`)**: Imported as a FastAPI project on Vercel (`uv sync` via `backend/pyproject.toml` + `backend/uv.lock`), with `DATABASE_URL`, `JWT_SECRET`, `GEMINI_API_KEY`, `SMTP_*`, `ALLOW_QUERY_TOKEN=false`, and `CORS_ORIGINS` configured in Vercel Environment Variables.
2. **Frontend (`frontend/`)**: Imported as a Vite project (`npm run build` → `dist`), using [frontend/vercel.json](frontend/vercel.json) to rewrite `/api/*` and `/mcp` to the live backend and serve SPA routes with browser/CDN cache headers.

---

## Docker Packaging

Run both services (Frontend + Nginx reverse-proxy on `:3000`, Backend API + `/mcp` on `:8000`):

```powershell
docker compose up --build
```

---

## Running Tests & Verification

```powershell
# Backend tests (MCP server, auth isolation, OTP lockout, revocation, M5 guardrails)
cd backend
.\.venv\Scripts\python.exe -m pytest tests/test_mcp_server.py tests/test_guardrails_and_genie.py -v

# Frontend build & lint
cd frontend
npm run build
npm run lint
```
