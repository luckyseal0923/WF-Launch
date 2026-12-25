-- Synthetic identities only. Nothing created in this check survives the transaction.
BEGIN;
SET LOCAL statement_timeout='12s';
DO $$
BEGIN
  IF has_function_privilege('authenticated','public.wf_data_create_table(uuid,text,jsonb)','execute')
     OR has_function_privilege('anon','public.wf_data_create_table(uuid,text,jsonb)','execute')
     OR has_table_privilege('anon','public.wf_data_items','select')
  THEN RAISE EXCEPTION 'unexpected grant'; END IF;
END $$;
SELECT set_config('wf_test.a',gen_random_uuid()::text,true),
       set_config('wf_test.b',gen_random_uuid()::text,true);
INSERT INTO auth.users(id,email,raw_app_meta_data,email_confirmed_at)
 SELECT id::uuid,id||'@example.invalid','{"wf_data_role":"developer"}'::jsonb,now()
 FROM (VALUES(current_setting('wf_test.a')),(current_setting('wf_test.b'))) v(id);
SET LOCAL ROLE service_role;
SELECT set_config('wf_test.t', public.wf_data_create_table(current_setting('wf_test.a')::uuid,
 'tasks','[{"name":"note","type":"text"},{"name":"points","type":"integer"}]') ->> 'api_name', true);
SELECT set_config('wf_test.u', public.wf_data_create_table(current_setting('wf_test.b')::uuid,
 'tasks','[{"name":"note","type":"text"}]') ->> 'api_name', true);
DO $$
BEGIN
  IF current_setting('wf_test.t') = current_setting('wf_test.u') THEN RAISE EXCEPTION 'shared table'; END IF;
  BEGIN
    PERFORM public.wf_data_create_table(current_setting('wf_test.a')::uuid,'tasks','[{"name":"note","type":"text"}]');
    RAISE EXCEPTION 'duplicate accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub',current_setting('wf_test.a'),true);
INSERT INTO public.wf_data_items(title) VALUES('sample-a');
DO $$
DECLARE n int;
BEGIN
  EXECUTE format('INSERT INTO public.%I(note,points) VALUES(''mine'',3)',current_setting('wf_test.t'));
  EXECUTE format('UPDATE public.%I SET points=7',current_setting('wf_test.t'));
  EXECUTE format('SELECT count(*) FROM public.%I WHERE points=7',current_setting('wf_test.t')) INTO n;
  IF n<>1 OR (SELECT count(id) FROM public.wf_data_tables)<>1 THEN RAISE EXCEPTION 'owner check'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub',current_setting('wf_test.b'),true);
DO $$
DECLARE n int;
BEGIN
  EXECUTE format('SELECT count(*) FROM public.%I',current_setting('wf_test.t')) INTO n;
  IF n<>0 OR EXISTS(SELECT 1 FROM public.wf_data_items) THEN RAISE EXCEPTION 'cross read'; END IF;
  EXECUTE format('DELETE FROM public.%I',current_setting('wf_test.t'));
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>0 THEN RAISE EXCEPTION 'cross delete'; END IF;
  BEGIN
    EXECUTE format('INSERT INTO public.%I(note) VALUES(''wrong'')',current_setting('wf_test.t'));
    RAISE EXCEPTION 'cross write';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
UPDATE auth.users SET banned_until=now()+interval '1 hour' WHERE id=current_setting('wf_test.a')::uuid;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub',current_setting('wf_test.a'),true);
DO $$
DECLARE n int;
BEGIN
  EXECUTE format('SELECT count(*) FROM public.%I',current_setting('wf_test.t')) INTO n;
  IF n<>0 OR EXISTS(SELECT id FROM public.wf_data_tables) OR EXISTS(SELECT 1 FROM public.wf_data_items)
    THEN RAISE EXCEPTION 'inactive account read'; END IF;
  BEGIN
    EXECUTE format('INSERT INTO public.%I(note) VALUES(''paused'')',current_setting('wf_test.t'));
    RAISE EXCEPTION 'inactive account write';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
ROLLBACK;
SELECT 'WF Data isolation checks passed';
