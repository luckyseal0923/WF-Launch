#!/usr/bin/env bash
# Run from the verified WF Launch checkout on the Coolify host, as root.
set +x
set -euo pipefail
umask 077
stop() { printf '%s\n' "$1" >&2; exit 1; }
[[ $EUID == 0 && -f apps/data/install.sql ]] || stop 'Check user and working directory'
stack=${LEARNING_STACK:?Set the Coolify supabase-learning resource ID}
[[ "$stack" =~ ^[a-z0-9]{16,40}$ ]] || stop 'Invalid stack ID'
db="supabase-db-$stack"
studio="supabase-studio-$stack"
origin=https://supabase-learning.wfhai.org
base=/data/coolify/wf-launch
portal="$base/runtime/portal.env"
data="$base/data-runtime"
[[ -f "$portal" && ! -L "$portal" && ! -L "$data" ]] || stop 'Check portal installation'
grep -qx 'WF_PORTAL_ONLY=yes' "$portal" || stop 'Unexpected portal configuration'
if grep -q '^DATA_BRIDGE_KEY=' "$portal" || [[ -e "$data/service.env" ]]; then
  stop 'Already configured. Do not overwrite existing keys.'
fi
url=$(docker exec "$studio" printenv SUPABASE_PUBLIC_URL)
[[ "${url%/}" == "$origin" ]] || stop 'Wrong Supabase service'
public=$(docker exec "$studio" printenv SUPABASE_ANON_KEY)
secret=$(docker exec "$studio" printenv SUPABASE_SERVICE_KEY)
for token in "$public" "$secret"; do
  [[ "$token" =~ ^[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$ ]] || stop 'Expected a Supabase JWT'
done
[[ "$public" != "$secret" ]] || stop 'Invalid service keys'
# Probe the actual target before enabling any route. Never log keys or user data.
docker exec -i "$studio" node - "$origin" <<'NODE'
const [a,s]=[process.env.SUPABASE_ANON_KEY,process.env.SUPABASE_SERVICE_KEY]
const role=k=>JSON.parse(Buffer.from(k.split('.')[1],'base64url')).role
if(role(a)!=='anon'||role(s)!=='service_role') process.exit(1)
async function probe(path,key) {
  const res=await fetch(process.argv[2]+path,{headers:{apikey:key,Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(10000)})
  if(!res.ok) process.exit(1)
  await res.json()
}
Promise.all([probe('/auth/v1/settings',a),probe('/auth/v1/admin/users?per_page=1',s)]).catch(()=>process.exit(1))
NODE
psql_target() { docker exec -i "$db" psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }
[[ $(psql_target -Atc "select to_regnamespace('wf_launch') is null and to_regnamespace('wf_data_private') is null and not exists(select 1 from auth.users) and not exists(select 1 from pg_tables where schemaname='public')") == t ]] || stop 'Expected a new dedicated learning database'
install -d -o root -g 1000 -m 0750 "$data"
bridge=$(openssl rand -hex 32)
tmp=$(mktemp -d "$base/wfd.XXXXXXXX")
trap 'rm -f "$tmp/service.env" "$tmp/portal.env"; rmdir "$tmp"' EXIT
printf 'DATA_ORIGIN=%s\nDATA_PUBLIC_KEY=%s\nDATA_SERVER_KEY=%s\nDATA_BRIDGE_KEY=%s\n' "$origin" "$public" "$secret" "$bridge" >"$tmp/service.env"
cat "$portal" >"$tmp/portal.env"
printf '\nDATA_BRIDGE_KEY=%s\n' "$bridge" >>"$tmp/portal.env"
chown root:1000 "$tmp"/*.env
chmod 0440 "$tmp"/*.env
psql_target < apps/data/install.sql
mv "$tmp/service.env" "$data/service.env"
mv "$tmp/portal.env" "$portal"
printf '%s\n' 'WF Data installed. Redeploy the verified WF Launch commit in Coolify.'
