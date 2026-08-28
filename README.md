# BugIntel — AI-native bug intelligence platform (MVP)

An MVP scaffold demonstrating the core workflow evolution from Bugzilla-style
manual bug tracking to AI-native bug intelligence:

`App error → SDK → ingestion → fingerprinting → AI triage → duplicate
detection → issue → developer review`

This is a working, runnable slice — not the full 24-step spec. It's scoped
to what's genuinely demoable: manual + automatic (SDK) bug ingestion, AI
triage via Claude, deterministic error fingerprinting/grouping, naive
duplicate-candidate detection, activity logging, and a live dashboard.

## What's included

```
/backend    FastAPI app — issues, comments, error ingestion, AI triage, analytics
/sdk        Python SDK (our_sdk) + demo_app.py that simulates a crashing app
/frontend   Static HTML/JS dashboard (no build step)
/database   Full production PostgreSQL schema (pgvector-ready) for reference
docker-compose.yml   Optional Postgres+pgvector / Redis for production-style local dev
```

The backend defaults to **SQLite** so you can run it with zero external
services. Swap in Postgres via `DATABASE_URL` (see `docker-compose.yml` and
`database/schema.sql`) when you're ready for the production setup.

## Quickstart (fastest path)

### 1. Backend

```bash
cd backend
python -m venv venv && source venv/bin/activate   # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
# Optional but recommended: put your Anthropic key in .env for real AI triage.
# Without it, triage falls back to a heuristic so everything still runs.
uvicorn main:app --reload --port 8000
```

Backend is now live at `http://localhost:8000` (docs at `/docs`).

### 2. Frontend

Just open `frontend/index.html` in a browser — no build step, no npm
install. It talks to `http://localhost:8000` directly (change the `API`
constant at the top of `frontend/app.js`, or run
`localStorage.setItem('bugintel_api', '...')` in devtools, if your backend
lives elsewhere).

A dark/light command-center UI: sidebar nav, `⌘K` command palette (search
issues or jump pages), keyboard shortcuts (`c` to file a bug, `g` then
`d`/`i`/`e`/`a` to jump to Dashboard/Issues/Errors/Analytics), an issue
detail view with the AI triage card, duplicate candidates, activity
timeline and comments, an Error Explorer, and hand-rolled analytics charts
(severity breakdown, resolution donut, component breakdown). Polls the API
every 5s so SDK-ingested errors show up without a manual refresh.

1. Click **+ New project**, give it a name and key (e.g. `BUG`).
2. Click **Report bug** (or press `c`) to manually file an issue and watch
   AI triage fill in severity/priority/component/labels.

### 3. Simulate automatic error ingestion (the "wow" feature)

Get the project's API key:

```bash
curl http://localhost:8000/projects/<project_id>/api-keys
```

Then run the demo app, which fires the same underlying exception ~15 times
through the SDK:

```bash
cd sdk
pip install -e .
python demo_app.py <api_key>
```

Refresh the dashboard: instead of 15 duplicate issues, you'll see **one
error group** with an occurrence count, and **one auto-created issue** with
AI-suggested severity/priority/root cause.

### 4. (Optional) Production-style Postgres

```bash
docker compose up -d          # Postgres+pgvector, Redis
# in backend/.env:
# DATABASE_URL=postgresql+psycopg2://bugintel:bugintel@localhost:5432/bugintel
```

Note: the running backend uses SQLAlchemy models (`backend/models.py`) that
map to SQLite/Postgres generically. `database/schema.sql` is the fuller,
production-shaped reference schema (with pgvector embeddings, partitioning
notes, RLS notes, soft deletes) — useful for the write-up/demo narrative
even though the MVP itself uses the simpler SQLAlchemy-managed tables.

## Key design decisions (for your write-up)

**Deterministic fingerprinting before AI.** New error events are grouped by
a hash of exception type + normalized top stack frames — fast, free, and
consistent. AI/embeddings are reserved for the harder problem: deciding if
two *different*-looking issues are actually the same bug. See
`backend/fingerprint.py` for the reasoning inline.

**AI never overrides silently.** Every AI triage result includes a
confidence score and a `reasoning` string, and is stored as *suggested*
fields the user can edit — this mirrors the "accept/edit/reject" requirement
from the design brief, achievable via the PATCH `/issues/{id}` endpoint.

**Duplicate detection is naive-but-real for the MVP** (keyword overlap in
`ai_engine.find_duplicate_candidates`), with the schema and code comments
explaining exactly how to swap in pgvector cosine similarity + embeddings
+ LLM verification for production, without needing a separate vector DB.

**Redaction happens twice**: once client-side in the SDK before anything
leaves the process, and again server-side on ingestion — defense in depth
for sensitive metadata.

## What's deliberately NOT built here

GitHub/CI integration, browser-based bug reporter, RAG issue assistant,
role-based access control, and the full analytics suite from the spec are
described in the architecture (`database/schema.sql`, this README) but not
implemented — they're the natural "SHOULD BUILD" / "IF TIME ALLOWS" layer
on top of this MVP's ingestion + triage core, which is the hardest and most
differentiating part to get working first.

## API quick reference

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/projects` | Create project (also mints an API key) |
| GET | `/projects` | List projects |
| POST | `/issues` | Create issue (manual, AI-triaged) |
| GET | `/issues?project_id=` | List issues |
| PATCH | `/issues/{id}` | Edit/accept/override AI suggestions |
| GET | `/issues/{id}/duplicates` | Duplicate candidates |
| POST | `/issues/{id}/comments` | Add comment |
| GET | `/issues/{id}/activity` | Audit trail |
| POST | `/ingest/error` | SDK error ingestion endpoint |
| GET | `/projects/{id}/error-groups` | Error Explorer data |
| GET | `/projects/{id}/analytics` | Dashboard metrics |
