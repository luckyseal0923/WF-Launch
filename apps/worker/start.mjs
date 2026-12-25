import {config} from '../../packages/policy.mjs'
import {database} from '../../packages/database/index.mjs'
import {coolify} from '../../packages/coolify.mjs'
import {loop} from './index.mjs'
const c=config()
await loop(await database(c.env.DATABASE_URL),c,coolify(c))
