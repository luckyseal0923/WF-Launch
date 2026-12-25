import { database } from './index.mjs'
const db = await database(process.env.DATABASE_URL)
try { await db.migrate() } finally { await db.close() }
