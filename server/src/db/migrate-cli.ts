// Deploy-ийн алхам: DATABASE_URL дээр schema-г хэрэгжүүлнэ. Ажиллуулах: npm run migrate
import { loadConfig } from '../config.js'
import { connect, migrate } from './migrate.js'

const config = loadConfig()
if (!config.databaseUrl) console.warn('DATABASE_URL хоосон — локал PGlite дээр ажиллаж байна.')
const db = await connect(config)
console.log(`Schema: ${await migrate(db)}`)
await db.close()
