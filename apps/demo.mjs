import {config} from '../packages/policy.mjs'
import {database} from '../packages/database/index.mjs'
import {simulator} from '../packages/coolify.mjs'
import {server} from './web/server.mjs'
import {loop} from './worker/index.mjs'
const c=config({PORT:process.env.PORT},true)
const db=await database(':memory:')
await db.tx(async q=>{
  await q.all("INSERT INTO profiles(id,email,role,status) VALUES('pending','pending@example.test','developer','pending')")
})
server(db,c).listen(Number(new URL(c.origin).port),'127.0.0.1',()=>console.log('WF Launch DEMO',c.origin))
await loop(db,c,simulator())
