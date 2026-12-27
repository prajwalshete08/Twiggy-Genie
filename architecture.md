# Twiggy Genie — System Architecture

Twiggy Genie is a full-stack AI food-ordering platform built around a single **commerce & guardrail core** shared by three interfaces: the **React Web App**, the **Genie Web Agent** (Gemini + SSE), and the **M3 MCP Server** (Claude Desktop, Cursor, and MCP Inspector).

---

## 1. High-Level System Architecture

```mermaid
flowchart TB
    subgraph Clients["Client Layer"]
        WEB["React SPA (Vite + TanStack Query + localStorage Cache)"]
        CLAUDE["Claude Desktop / Cursor (stdio MCP)"]
        INSP["MCP Inspector / HTTP Clients (Streamable HTTP)"]
    end

    subgraph Edge["Edge / Routing"]
        VERCEL["Vercel Rewrite Proxy (/api/* and /mcp)"]
    end

    subgraph Backend["FastAPI Backend (backend/app/main.py)"]
        API["REST API (/api/auth, /api/profile, /api/restaurants, /api/carts, /api/orders)"]
        AGENT["M4 Genie Agent (/api/agent/chat SSE + Gemini)"]
        MCP["M3 MCP Server (/mcp + stdio)"]
        GUARD["M5 Guardrails (Allergens, Diet, > ₹2,000, Prompt Injection)"]
        COMM["Commerce Service (Search, ETA, Per-Restaurant Carts, Orders)"]
        SIM["Order Lifecycle Simulator (Async Background Tasks)"]
        OTP["Gmail OTP & Revocable MCP Token Service"]
    end

    subgraph Data["Data & External Services"]
        DB["PostgreSQL / Neon DB (120 Restaurants, 3,000 Dishes, Users, Carts, Orders)"]
        GEMINI["Google Gemini API (gemini-3.5-flash-lite)"]
        SMTP["Gmail SMTP (smtp.gmail.com:587)"]
    end

    WEB --> VERCEL
    VERCEL --> API
    VERCEL --> AGENT
    VERCEL --> MCP
    CLAUDE --> MCP
    INSP --> MCP

    API --> COMM
    API --> OTP
    AGENT --> GEMINI
    AGENT --> COMM
    MCP --> COMM
    MCP --> OTP

    COMM --> GUARD
    COMM --> SIM
    COMM --> DB
    OTP --> DB
    OTP --> SMTP
```

---

## 2. End-to-End Ordering & Guardrail Flow

Every ordering path—whether triggered from the React UI, Genie chat, or Claude via MCP—passes through the exact same Python validation and guardrail checks in `app/services/commerce.py` and `app/services/guardrails.py`.

```mermaid
sequenceDiagram
    actor User
    participant Client as Web UI / Genie / Claude MCP
    participant Guard as M5 Guardrails (Python)
    participant Comm as Commerce Service
    participant DB as PostgreSQL
    participant Sim as Order Simulator

    User->>Client: "Order spicy veg under ₹300 in 30m, no peanuts"
    Client->>Comm: search_dishes(veg_type="veg", min_spice=3, max_price=300, max_eta=30, exclude_allergens=["peanuts"])
    Comm->>DB: Query dishes + compute Haversine travel ETA
    DB-->>Client: Matching dishes from open restaurants

    Client->>Comm: add_to_cart(dish_id, quantity=1)
    Comm->>Guard: enforce_dish_guardrails(user, dish)
    alt Contains user allergen or breaks diet or restaurant closed
        Guard-->>Client: 400 / ToolError (Blocked in code)
    else Safe & open
        Comm->>DB: Upsert per-restaurant Cart (user_id, restaurant_id)
        DB-->>Client: Updated CartOut
    end

    Client->>Comm: preview_order(restaurant_id)
    Comm->>DB: Create OrderPreview (10-min TTL confirmation_id)
    DB-->>Client: OrderPreviewOut (confirmation_id, total_amount, requires_high_value_confirm)
    Client-->>User: Show itemized preview & wait for "yes"

    User->>Client: "yes" (and second confirm if total > ₹2,000)
    Client->>Comm: place_order(confirmation_id, high_value_confirmed)
    Comm->>Guard: Verify confirmation_id (valid, unexpired, unused) & > ₹2,000 check
    Comm->>DB: Create Order (PLACED) & delete that restaurant's Cart
    Comm->>Sim: Start async status progression
    Sim-->>DB: PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
```

---

## 3. MCP Per-User Authentication & Gmail OTP Flow

Users connect external MCP clients (Claude Desktop, Cursor, MCP Inspector) using a personal, revocable `scope: "mcp"` JWT minted via Gmail OTP on the `/connect-claude` page.

```mermaid
sequenceDiagram
    actor User
    participant UI as ConnectClaude Page (/connect-claude)
    participant Auth as Auth API (/api/auth/mcp-otp/*)
    participant Gmail as Gmail SMTP
    participant DB as PostgreSQL (mcp_otp_codes, mcp_tokens)
    participant MCP as MCP Server (stdio / /mcp)

    User->>UI: Click "Send Gmail OTP"
    UI->>Auth: POST /api/auth/mcp-otp/request
    Auth->>DB: Store SHA-256 hashed 6-digit OTP (10m TTL, max 5 attempts)
    Auth->>Gmail: Send 6-digit OTP email
    Auth-->>UI: OTP sent confirmation

    User->>UI: Enter 6-digit OTP & click "Verify"
    UI->>Auth: POST /api/auth/mcp-otp/verify
    Auth->>DB: Validate OTP hash & create McpToken row (jti, 7d expiry)
    Auth-->>UI: Return signed JWT (scope="mcp", jti) + Claude Desktop JSON

    User->>MCP: Connect with TWIGGY_AUTH_TOKEN or Authorization Bearer JWT
    MCP->>DB: validate_mcp_jwt(jti) -> verify not revoked & update last_used_at
    MCP-->>User: Authenticated tool execution isolated to user_id

    opt User revokes connector
        User->>UI: Click "Revoke" on token
        UI->>Auth: DELETE /api/auth/mcp-tokens/{id}
        Auth->>DB: Set revoked_at = now()
        MCP-->>User: Subsequent calls rejected with 401 Unauthorized
    end
```

---

## 4. Layer-by-Layer Component Breakdown

### Frontend (`frontend/src/`)
- **Routing & Auth**: `App.jsx` lazy-loads `Login.jsx`, `Genie.jsx`, and `ConnectClaude.jsx`, guarded by `RequireAuth.jsx` and JWT persistence in `lib/api.js`.
- **Instant In-Browser Caching (`main.jsx`)**: TanStack Query (`staleTime: 3 min`, `gcTime: 30 min`) hydrates `restaurants`, `menu`, `carts`, and `me` from `localStorage` (`twiggy_query_cache_v1`) on startup and prefetches restaurant menus on card hover (`onMouseEnter`).
- **Workspace UI (`Genie.jsx`, `CartPanel.jsx`, `ChatPane.jsx`)**:
  - Clicking a restaurant switches the main column to its menu with a top-left `← Back to Kitchens` button and optimistic `- qty +` steppers.
  - `CartPanel.jsx` maintains **separate carts per restaurant** (`GET /api/carts`), each with independent subtotal, Clear, and Preview & Order modals.
  - `ChatPane.jsx` streams `POST /api/agent/chat` over SSE (`lib/sse.js`), opening a dedicated chat window when active and auto-refreshing carts/orders on `cart_updated`.
  - **Profile Drawer**: Displays read-only profile summary, a separate **Edit Profile** modal, **Previous Orders** with live status polling, and **⚡ Connect Claude** navigation.

### Backend (`backend/app/`)
- **API & Auth (`api/auth.py`, `api/profile.py`, `api/commerce.py`, `api/agent.py`)**: FastAPI routers protected by `get_current_user` Bearer JWT dependency (`services/auth.py` with Argon2 + HS256 JWT).
- **MCP Server (`mcp_server.py`)**:
  - Built on `mcp 2.x` `MCPServer` with 13 typed tools (`login`, `get_profile`, `search_restaurants`, `search_dishes`, `get_menu`, `get_cart`, `add_to_cart`, `update_cart_item`, `clear_cart`, `preview_order`, `place_order`, `list_orders`, `get_order`).
  - Mounted at `/mcp` in `main.py` with `_McpBearerAuthMiddleware` (`ALLOW_QUERY_TOKEN=false` by default) and runnable standalone via `stdio` for Claude Desktop.
- **Genie Agent (`agent/genie.py`)**: Multi-turn `google-genai` tool loop (`MAX_TOOL_ROUNDS = 14`) sharing the exact same commerce services and M5 code guardrails.
- **M5 Guardrails (`services/guardrails.py`)**:
  - `enforce_dish_guardrails`: Blocks allergen matches and `veg` / `jain` diet violations in `add_to_cart` and `update_cart_item`.
  - `enforce_high_value_guardrail`: Blocks `place_order` above ₹2,000 unless `high_value_confirmed=True`.
  - `sanitize_untrusted_text`: Redacts prompt-injection patterns in restaurant descriptions before returning data to Genie.

### Database Schema (`backend/app/db/models.py`)
- `users`: Account credentials, `city`, `address`, `lat`/`lng`, `diet`, `allergens`, `default_budget`.
- `restaurants` & `dishes`: Seeded catalog (`R001`–`R120`, `D0001`–`D3000`).
- `carts` & `cart_items`: Per-restaurant carts enforced by `UniqueConstraint("user_id", "restaurant_id")`.
- `order_previews`: 10-minute TTL `confirmation_id` snapshots (`used_at` prevents replay).
- `orders` & `order_items`: Immutable order snapshots with simulated status progression.
- `mcp_otp_codes` & `mcp_tokens`: SHA-256 OTPs (5-attempt lockout) and revocable `jti`-tracked MCP tokens.

### Deployment & Packaging
- **Vercel (`frontend/vercel.json`, `backend/pyproject.toml`, `backend/uv.lock`)**: Separate Vercel projects for `frontend` (Vite static + CDN/browser cache headers + `/api/*` and `/mcp` rewrites) and `backend` (FastAPI + `uv sync`).
- **Docker (`backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf`, `docker-compose.yml`)**: Self-contained multi-container setup with Nginx reverse-proxying `/api/` and `/mcp` to FastAPI.
