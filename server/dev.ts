import { createServer } from 'vite'
import handler from '../api/dispatch.js'

export async function startDev() {
  const server = await createServer({
    server: { host: '127.0.0.1', port: Number(process.env.PORT ?? 5173), strictPort: true },
    plugins: [{ name: 'cresyn-api', configureServer(vite) {
      vite.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith('/api/') && req.url !== '/api') return next()
        void handler(req, res).catch(next)
      })
    } }],
  })
  await server.listen()
  server.printUrls()
  return server
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('/server/dev.ts')) await startDev()
