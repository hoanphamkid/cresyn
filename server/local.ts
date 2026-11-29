import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import { localMongoUriPath } from './config/runtime.js'
import { startDev } from './dev.js'

await mkdir('.local/mongodb', { recursive: true })
if (!process.env.AUTH_SECRET) {
  const file = '.local/auth-secret'
  try {
    process.env.AUTH_SECRET = (await readFile(file, 'utf8')).trim()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    process.env.AUTH_SECRET = randomBytes(32).toString('hex')
    await writeFile(file, process.env.AUTH_SECRET, { flag: 'wx' })
  }
}
const mongo = await MongoMemoryReplSet.create({ instanceOpts: [{ dbPath: '.local/mongodb', port: Number(process.env.LOCAL_MONGO_PORT ?? 27028) }], replSet: { count: 1, storageEngine: 'wiredTiger' } })
const uri = mongo.getUri('cresyn_work')
process.env.MONGODB_URI = uri
process.env.CRESYN_LIVE_SYNC_ENABLED = 'false'
const vite = await startDev()
await writeFile(localMongoUriPath, uri)
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await vite.close()
    await mongo.stop({ doCleanup: false })
    await rm(localMongoUriPath, { force: true })
    process.exit(0)
  })
}
