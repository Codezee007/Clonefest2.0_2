-- BugIntel — production PostgreSQL schema (reference)
-- The running MVP uses SQLite via SQLAlchemy for zero-config setup.
-- This file documents the intended production schema, including
-- pgvector for semantic duplicate detection.

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS vector; -- pgvector

-- ---------- Core tenancy / identity ----------

CREATE TABLE organizations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id UUID REFERENCES organizations(id),
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  role TEXT NOT NULL DEFAULT 'developer', -- admin | developer | reporter
  created_at TIMESTAMPTZ DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE teams (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id UUID REFERENCES organizations(id),
  name TEXT NOT NULL
);

CREATE TABLE projects (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id UUID REFERENCES organizations(id),
  name TEXT NOT NULL,
  key TEXT NOT NULL,                -- e.g. "BUG" -> BUG-1042
  description TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(org_id, key)
);

CREATE TABLE project_members (
  project_id UUID REFERENCES projects(id),
  user_id UUID REFERENCES users(id),
  role TEXT DEFAULT 'member',
  PRIMARY KEY (project_id, user_id)
);

CREATE TABLE components (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  project_id UUID REFERENCES projects(id),
  name TEXT NOT NULL
);

-- ---------- Issues ----------

CREATE TABLE issues (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  project_id UUID REFERENCES projects(id),
  display_key TEXT UNIQUE,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',

  status TEXT NOT NULL DEFAULT 'open',     -- open, in_progress, resolved, closed, reopened
  severity TEXT NOT NULL DEFAULT 'MEDIUM', -- LOW, MEDIUM, HIGH, CRITICAL
  priority TEXT NOT NULL DEFAULT 'P3',     -- P0..P3
  component_id UUID REFERENCES components(id),

  reporter_id UUID REFERENCES users(id),
  assignee_id UUID REFERENCES users(id),
  team_id UUID REFERENCES teams(id),

  source TEXT NOT NULL DEFAULT 'manual',   -- manual | error_ingestion | browser_reporter | ci

  ai_confidence REAL,
  ai_reasoning TEXT,
  ai_root_cause TEXT,

  embedding VECTOR(1536),                  -- title+description embedding for semantic dup search

  duplicate_of UUID REFERENCES issues(id),

  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX idx_issues_project_status ON issues(project_id, status);
CREATE INDEX idx_issues_embedding ON issues USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);

CREATE TABLE issue_labels (
  issue_id UUID REFERENCES issues(id),
  label TEXT NOT NULL,
  PRIMARY KEY (issue_id, label)
);

CREATE TABLE issue_relationships (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  issue_id UUID REFERENCES issues(id),
  related_issue_id UUID REFERENCES issues(id),
  relationship_type TEXT NOT NULL -- blocks | blocked_by | duplicates | duplicated_by | related_to | parent | child
);

CREATE TABLE milestones (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  project_id UUID REFERENCES projects(id),
  name TEXT NOT NULL,
  due_date DATE
);

CREATE TABLE comments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  issue_id UUID REFERENCES issues(id),
  author_id UUID REFERENCES users(id),
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE attachments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  issue_id UUID REFERENCES issues(id),
  uploaded_by UUID REFERENCES users(id),
  file_url TEXT NOT NULL,     -- S3-compatible object storage URL
  content_type TEXT,
  size_bytes BIGINT,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE watchers (
  issue_id UUID REFERENCES issues(id),
  user_id UUID REFERENCES users(id),
  PRIMARY KEY (issue_id, user_id)
);

CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID REFERENCES users(id),
  issue_id UUID REFERENCES issues(id),
  type TEXT NOT NULL,
  payload JSONB DEFAULT '{}',
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE activity (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  issue_id UUID REFERENCES issues(id),
  actor TEXT,
  action TEXT NOT NULL,
  detail JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id UUID REFERENCES organizations(id),
  actor_id UUID REFERENCES users(id),
  action TEXT NOT NULL,
  resource_type TEXT,
  resource_id UUID,
  metadata JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT now()
);

-- ---------- Error ingestion (SDK) ----------

CREATE TABLE error_groups (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  project_id UUID REFERENCES projects(id),
  fingerprint TEXT NOT NULL,
  title TEXT,
  exception_type TEXT,
  sample_message TEXT,
  sample_stack_trace TEXT,
  occurrences BIGINT DEFAULT 0,
  affected_users INT DEFAULT 0,
  first_seen TIMESTAMPTZ DEFAULT now(),
  last_seen TIMESTAMPTZ DEFAULT now(),
  issue_id UUID REFERENCES issues(id),
  UNIQUE(project_id, fingerprint)
);

-- error_events: high-volume, time-series-like. In production, partition
-- by month (declarative range partitioning on received_at) so old
-- partitions can be cheaply archived/dropped.
CREATE TABLE error_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  group_id UUID REFERENCES error_groups(id),
  project_id UUID REFERENCES projects(id),
  exception_type TEXT,
  message TEXT,
  stack_trace TEXT,
  endpoint TEXT,
  environment TEXT DEFAULT 'production',
  app_version TEXT,
  user_hash TEXT,               -- hashed/anonymized, never raw PII
  metadata JSONB DEFAULT '{}',
  received_at TIMESTAMPTZ DEFAULT now()
) PARTITION BY RANGE (received_at);

CREATE INDEX idx_error_events_group ON error_events(group_id);
CREATE INDEX idx_error_events_received ON error_events(received_at);

CREATE TABLE issue_error_groups (
  issue_id UUID REFERENCES issues(id),
  error_group_id UUID REFERENCES error_groups(id),
  PRIMARY KEY (issue_id, error_group_id)
);

-- ---------- Git / CI integrations ----------

CREATE TABLE integrations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  project_id UUID REFERENCES projects(id),
  type TEXT NOT NULL,   -- github | gitlab | ci
  config JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE commits (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  project_id UUID REFERENCES projects(id),
  sha TEXT NOT NULL,
  message TEXT,
  author TEXT,
  issue_id UUID REFERENCES issues(id), -- linked via "Fix BUG-1042" detection
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE pull_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  project_id UUID REFERENCES projects(id),
  number INT,
  title TEXT,
  status TEXT,          -- open | merged | closed
  issue_id UUID REFERENCES issues(id),
  ci_status TEXT,        -- pending | passed | failed
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE deployments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  project_id UUID REFERENCES projects(id),
  version TEXT,
  environment TEXT,
  deployed_at TIMESTAMPTZ DEFAULT now()
);

-- ---------- Auth ----------

CREATE TABLE api_keys (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  project_id UUID REFERENCES projects(id),
  key_hash TEXT NOT NULL,   -- store a hash, never the raw key
  label TEXT DEFAULT 'default',
  created_at TIMESTAMPTZ DEFAULT now(),
  revoked BOOLEAN DEFAULT false
);

-- Notes:
-- * Soft deletion via deleted_at on users/issues; exclude in app-level default scopes.
-- * Tenant isolation: every query filtered by org_id/project_id at the ORM layer;
--   consider Postgres Row-Level Security (RLS) policies for defense in depth.
-- * pgvector (ivfflat) is sufficient at hackathon/early-production scale;
--   move to a dedicated vector DB only if issue volume reaches millions of rows
--   and query latency becomes a problem — not needed for MVP.
