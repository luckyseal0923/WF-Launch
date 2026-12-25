-- Run as migration owner, after installing 001.sql into wf_launch.
-- The login must be new. Provision its password separately through a secret manager.
CREATE ROLE wf_launch_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 12;
ALTER ROLE wf_launch_app SET search_path = wf_launch;
REVOKE ALL ON SCHEMA wf_launch FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA wf_launch FROM PUBLIC;
DO $$
DECLARE principal text;
BEGIN
  FOR principal IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
    EXECUTE format('REVOKE ALL ON SCHEMA wf_launch FROM %I', principal);
    EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA wf_launch FROM %I', principal);
  END LOOP;
END $$;
GRANT USAGE ON SCHEMA wf_launch TO wf_launch_app;
GRANT SELECT, INSERT, UPDATE ON wf_launch.profiles, wf_launch.projects, wf_launch.deployment_jobs TO wf_launch_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON wf_launch.sessions, wf_launch.domains, wf_launch.env_metadata TO wf_launch_app;
GRANT SELECT, INSERT ON wf_launch.audit_events, wf_launch.webhook_deliveries TO wf_launch_app;
GRANT SELECT, UPDATE ON wf_launch.switches TO wf_launch_app;
