import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import { handleApi } from '../server/services/api.js'

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  const scheme = process.env.VERCEL ? 'https' : 'http'
  const url = new URL(req.url ?? '/api', `${scheme}://${req.headers.host ?? 'localhost'}`)
  const headers = new Headers()
  for (const [key, value] of Object.entries(req.headers)) {
    if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value)
  }
  const method = req.method ?? 'GET'
  const init: RequestInit & { duplex?: 'half' } = { headers, method }
  if (method !== 'GET' && method !== 'HEAD') {
    if (req.body !== undefined) {
      init.body = typeof req.body === 'string' || Buffer.isBuffer(req.body) ? req.body as BodyInit : JSON.stringify(req.body)
    } else {
      init.body = Readable.toWeb(req) as ReadableStream
      init.duplex = 'half'
    }
  }
  const response = await handleApi(new Request(url, init))
  res.statusCode = response.status
  response.headers.forEach((value, key) => res.setHeader(key, value))
  res.end(await response.text())
}
