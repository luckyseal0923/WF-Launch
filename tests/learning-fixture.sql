-- Run in a blank, disposable CI database only.
DO $$ BEGIN
  IF current_database() <> 'learning_ci' THEN RAISE EXCEPTION 'CI only'; END IF;
END $$;
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE TABLE auth.users (
  id uuid PRIMARY KEY, email text, raw_app_meta_data jsonb,
  email_confirmed_at timestamptz, banned_until timestamptz, deleted_at timestamptz
);
CREATE FUNCTION auth.uid() RETURNS uuid STABLE LANGUAGE sql AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
GRANT USAGE ON SCHEMA auth TO authenticated,service_role;
