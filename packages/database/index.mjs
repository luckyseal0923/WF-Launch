import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

const migration = readFileSync(new URL('./001.sql', import.meta.url), 'utf8')
function query(run) {
  const all = (sql, ...args) => run(sql, args)
  const one = async (...args) => (await all(...args))[0]
  const audit = (actor, action, target, result='ok', id=randomUUID()) =>
    all('INSERT INTO audit_events VALUES(?,?,?,?,?,?)', id, actor, action, target, result, Date.now())
  return { all, one, audit }
}

// Serialize short inventory / quota / job transitions. Never hold a lock across HTTP.
export async function database(url) {
  if (url === ':memory:') {
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(url)
    db.exec(migration)
    const q = query((sql,args) => db.prepare(sql).all(...args))
    let tail = Promise.resolve()
    return {
      tx(fn) {
        const next = tail.then(async () => {
          db.exec('BEGIN IMMEDIATE')
          try {
            const out = await fn(q)
            db.exec('COMMIT')
            return out
          } catch (err) { db.exec('ROLLBACK'); throw err }
        })
        tail = next.catch(() => {})
        return next
      },
      close: () => db.close()
    }
  }
  if (!/^postgres(ql)?:\/\//.test(url)) throw Error('DATABASE_URL required')
  const postgres = (await import('postgres')).default
  const sql = postgres(url, { max: 5, connect_timeout: 8, onnotice: () => {} })
  return {
    migrate: () => sql.begin(async t => {
      await t`CREATE SCHEMA IF NOT EXISTS wf_launch`
      await t`SET LOCAL search_path TO wf_launch`
      await t.unsafe(migration).simple()
    }),
    tx: fn => sql.begin(async t => {
      await t`SET LOCAL search_path TO wf_launch`
      await t`SELECT pg_advisory_xact_lock(871221)`
      return await fn(query(async (stmt,args) => {
        let i = 0
        return [...await t.unsafe(stmt.replace(/\?/g, () => '$' + ++i), args)]
      }))
    }),
    close: () => sql.end()
  }
}
