import {readFileSync} from 'node:fs'
const sql=file=>readFileSync(new URL(file,import.meta.url),'utf8')
process.stdout.write([
  'BEGIN;',
  'CREATE SCHEMA wf_launch;',
  'SET LOCAL search_path TO wf_launch;',
  sql('001.sql'),
  sql('access.sql'),
  'COMMIT;'
].join('\n'))
