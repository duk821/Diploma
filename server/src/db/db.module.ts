import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common'
import { CONFIG, DATABASE } from '../di.js'
import { loadConfig, type Config } from '../config.js'
import type { Database } from './database.js'
import { connect, migrate } from './migrate.js'

@Global()
@Module({
  providers: [
    { provide: CONFIG, useFactory: () => loadConfig() },
    {
      provide: DATABASE,
      inject: [CONFIG],
      useFactory: async (config: Config) => {
        const db = await connect(config)
        // PostgreSQL дээр migration-ийг deploy-ийн тусдаа алхмаар (npm run migrate) ажиллуулна.
        if (!config.databaseUrl) await migrate(db)
        return db
      },
    },
  ],
  exports: [CONFIG, DATABASE],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(DATABASE) private readonly db: Database) {}
  async onApplicationShutdown() {
    await this.db.close()
  }
}
