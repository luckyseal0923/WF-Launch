CREATE TABLE IF NOT EXISTS profiles (
  id text PRIMARY KEY, email text UNIQUE NOT NULL, role text NOT NULL, status text NOT NULL,
  quota integer NOT NULL DEFAULT 2, github text, github_id text UNIQUE
);
CREATE TABLE IF NOT EXISTS sessions (
  id text PRIMARY KEY, account text NOT NULL REFERENCES profiles(id), expires bigint NOT NULL,
  oauth text
);
CREATE TABLE IF NOT EXISTS projects (
  id text PRIMARY KEY, owner text NOT NULL REFERENCES profiles(id), name text NOT NULL,
  description text NOT NULL, repo text NOT NULL, repo_id text NOT NULL, installation text NOT NULL,
  branch text NOT NULL, sha text NOT NULL, template text NOT NULL, root text NOT NULL,
  port integer NOT NULL, auto integer NOT NULL, slug text NOT NULL, pending text,
  state text NOT NULL, app text UNIQUE, revoked integer DEFAULT 0 NOT NULL,
  updated bigint NOT NULL, frozen integer DEFAULT 0 NOT NULL, creating integer DEFAULT 0 NOT NULL
);
CREATE INDEX IF NOT EXISTS projects_by_owner ON projects(owner,state);
CREATE TABLE IF NOT EXISTS domains (
  slug text PRIMARY KEY, project text NOT NULL REFERENCES projects(id), release_at bigint
);
CREATE TABLE IF NOT EXISTS env_metadata (
  project text NOT NULL REFERENCES projects(id), name text NOT NULL, scope text NOT NULL,
  secret text, updated bigint NOT NULL, PRIMARY KEY(project,name)
);
CREATE TABLE IF NOT EXISTS deployment_jobs (
  id text PRIMARY KEY, project text NOT NULL REFERENCES projects(id), actor text NOT NULL,
  action text NOT NULL, dedup text NOT NULL UNIQUE, state text NOT NULL,
  sha text NOT NULL, created bigint NOT NULL, finished bigint, logs text NOT NULL,
  attempts integer DEFAULT 0 NOT NULL, available bigint DEFAULT 0 NOT NULL,
  lease bigint DEFAULT 0 NOT NULL, provider text, cancelled integer DEFAULT 0 NOT NULL
);
CREATE INDEX IF NOT EXISTS jobs_by_project ON deployment_jobs(project,created);
CREATE INDEX IF NOT EXISTS jobs_ready ON deployment_jobs(state,available);
CREATE TABLE IF NOT EXISTS audit_events (
  id text PRIMARY KEY, actor text NOT NULL, action text NOT NULL, target text NOT NULL,
  result text NOT NULL, created bigint NOT NULL
);
CREATE TABLE IF NOT EXISTS webhook_deliveries (id text PRIMARY KEY, received bigint NOT NULL);
CREATE TABLE IF NOT EXISTS switches (id text PRIMARY KEY, val text NOT NULL);
INSERT INTO switches(id,val) VALUES('paused','0') ON CONFLICT DO NOTHING;
