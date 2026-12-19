# ANGADI

**Give Every Resource Its Next Useful Life.**  
A mobile-first circular economy marketplace, live auction & negotiation platform, real-time notifications & chat system, multimodal AI resource advisor, repair shop locator, and business material announcement hub.

---

## Project Structure

- `frontend/` — Primary **Next.js 16 + React 19 + TypeScript + Tailwind CSS v4 + Motion** mobile-first web app (`http://localhost:3000`), configured in `frontend/next.config.ts` to proxy `/api/*` and `/uploads/*` to the FastAPI backend.
- `backend/` — Primary **FastAPI + SQLAlchemy + Pydantic** API & SSE server (`http://127.0.0.1:8000`), using PostgreSQL/Supabase with automatic local SQLite fallback (`backend/looplocal.db`).
- `supabase/` — SQL schema (`supabase/schema.sql`).
- `apps/` & `packages/` — Supporting CircularOS multi-agent workspace (`apps/api`, `apps/fastapi`, `apps/web`, `packages/shared`).

---

## Core Features & App Routes

### 1. Animated Onboarding & Mobile Auth (`/`)
- 3.45s full-screen animated Figma geometric logo splash transitioning cleanly into a cardless **Users / Business** segmented login form (`LoginForm.tsx`).
- Mobile-number authentication (`POST /api/auth/login`) issuing 7-day HS256 JWT tokens (`role: "user" | "business"`).

### 2. Marketplace Home Board (`/users`)
- Sticky frosted `ANGADI` navbar with rotating blurred logo halo backdrop, live search, and 6 categories: **General**, **Metal & Scrap**, **Furniture**, **Plastic**, **Papers & Books**, and **Electronics**.
- **Auction** horizontal carousel (`View All` toggle) and **Popular** negotiable direct-sale feed — sections render only when live listings exist (zero empty skeleton clutter).
- **Business Announcements** feed preview linking to `/announcements`.
- Floating 5-tab bottom navigation bar (**Home**, **AI Mode**, `+`, **Chats**, **Profile**) with a 3-option `+` menu (**Auction**, **Sell**, **Repair**) and slide-out `#2B285A` Profile drawer.

### 3. Live Auctions, Direct Sales & Zoom Inspector (`/auction`, `/sale`, `/auction/[id]`, `/my-auctions`)
- 2-step listing creation (`AuctionCreateView.tsx`) supporting mobile **Camera** (`capture="environment"`) and **Gallery** multi-photo upload (up to 5 photos).
- **Product Detail & Interactive Zoom** (`AuctionDetailView.tsx`): Tap any product image to inspect at `100%`–`400%` zoom with tap toggle, mouse-wheel zoom, and touch/pointer drag panning.
- **Auctions**: Live bidding with quick increment presets, 24h auto-resolution, early stop/settle, and deletion (`/my-auctions`).
- **Selling / Negotiation**: `"Checkout & Buy"` sends an `"I'm interested to buy..."` request to the owner instead of marking the item sold immediately — listings turn **Sold** only after seller confirmation (`Accept`).

### 4. Real-Time Notifications & WhatsApp/OLX Chats (`/chats`)
- **Live Notification Bell & Toast** (`backend/app/routers/notifications.py`): Per-user Server-Sent Events (`GET /api/notifications/stream`) + unread count badge notify sellers in real time when someone views their listing (`POST /api/items/{id}/view`), places a bid, sends an offer, or messages in chat.
- **Negotiation Chats** (`AngadiChatsView.tsx`): Inbox + full-screen conversation view with compact product headers, standalone offer cards, inline `₹ Offer` proposals, and Seller **Accept / Reject** controls directly inside the thread.

### 5. AI Mode (`/ai` & AI Navbar Tab)
- Clean multimodal composer (`AngadiAiView.tsx`) supporting **Camera**, **Gallery**, **Voice Recording**, and text prompts.
- **Multi-Provider Priority Pipeline** (`backend/app/services/ai_engine.py`, `backend/app/routers/ai.py`):
  1. **Primary**: Google Gemini (`gemini-3.5-flash-lite`)
  2. **Secondary**: Groq (`openai/gpt-oss-120b` + `whisper-large-v3-turbo` audio transcription)
  3. **Tertiary**: NVIDIA Nemotron (`nvidia/nemotron-3.5-lightning-30b-a3b` / `nvidia/nemotron-3.5-super-vl-120b-a12b`)
  4. **Offline Safety Net**: Built-in deterministic diagnostic & INR cost engine.
- Produces condition & safety hazard checks, Yes/No clarifying refinement, INR Repair vs. Replace estimates, ranked circular pathways, nearby stakeholders, and 1-tap pre-filled jumps to `/auction`, `/sale`, and `/repair`.

### 6. Nearby Repair Locator (`/repair`)
- Upload a photo via Camera/Gallery, describe the fault, and detect live GPS or enter an area/city (`POST /api/repair/find-shops`).
- Classifies the service category and searches expanding radii (`1 km → 3 km → 5 km → 10 km`) via OpenStreetMap Overpass, Nominatim, and Photon (`backend/app/routers/repair.py`), returning nearest repair shops with Google Maps links.

### 7. Business Portal & Announcements (`/business`, `/announcements`)
- Businesses create bulk material requests with photo upload, category, required quantity/unit, rate, pickup mode, urgency, and address (`backend/app/routers/announcements.py`).
- Community users submit pledges with photo, quantity, and note; businesses schedule `pickup_slot`, verify `actual_quantity`, estimate payouts, and manage pledge statuses (`pending`, `accepted`, `collected`, `rejected`).

---

## Key Backend API Endpoints

| Area | Endpoints |
| :--- | :--- |
| Health & Auth | `GET /health`, `POST /api/auth/login`, `GET /api/auth/me` |
| Listings & Auctions | `POST /api/items`, `GET /api/items/auctions`, `GET /api/items/direct-sale`, `GET /api/items/my-listings`, `GET /api/items/my-bids`, `POST /api/items/{id}/bid`, `POST /api/items/{id}/view`, `POST /api/items/{id}/buy`, `POST /api/items/{id}/negotiate`, `POST /api/items/offers/{offer_id}/respond`, `POST /api/items/{id}/stop-bid`, `DELETE /api/items/{id}` |
| Notifications & Chats | `GET /api/notifications`, `GET /api/notifications/stream`, `POST /api/notifications/read-all`, `GET /api/chats/threads`, `GET /api/chats/{item_id}/{buyer_id}/messages`, `POST /api/chats/{item_id}/{buyer_id}/messages` |
| AI Mode | `GET /api/ai/investigations`, `POST /api/ai/investigations`, `POST /api/ai/investigations/{id}/clarify`, `POST /api/ai/investigations/{id}/approve`, `GET /api/ai/pulse` |
| Repair & Business | `POST /api/repair/find-shops`, `GET /api/announcements`, `POST /api/announcements`, `POST /api/announcements/{id}/pledge`, `GET /api/announcements/business/pledges`, `PATCH /api/announcements/pledges/{id}` |

---

## Local Setup & Run

### 1. Backend (`FastAPI`)

Create `backend/.env` (gitignored):

```env
DATABASE_URL=postgresql://...   # Optional; falls back to local SQLite (backend/looplocal.db)
CORS_ORIGINS=http://localhost:3000

# Optional AI Providers (Primary: Gemini -> Groq -> NVIDIA Nemotron)
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.5-flash-lite
GROQ_API_KEY=
GROQ_TEXT_MODEL=openai/gpt-oss-120b
GROQ_AUDIO_MODEL=whisper-large-v3-turbo
NVIDIA_API_KEY=
NVIDIA_MODEL=nvidia/nemotron-3.5-lightning-30b-a3b
```

Install dependencies and start the API server:

```bash
pip install -r backend/requirements.txt
uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

### 2. Frontend (`Next.js`)

Create `frontend/.env.local` (gitignored):

```env
NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
NEXT_PUBLIC_API_URL=http://127.0.0.1:8000
```

Install dependencies and run the app:

```bash
npm --prefix frontend install
npm --prefix frontend run dev
```

Or run the optimized production build:

```bash
npm --prefix frontend run build
npm --prefix frontend run start
```

Open **http://localhost:3000** in your browser.

---

## Verification & Tests

```bash
# Backend integration & API tests
pytest backend/tests/test_auction_and_buy.py -q

# Frontend TypeScript check
./frontend/node_modules/.bin/tsc -p frontend/tsconfig.json --noEmit
```
