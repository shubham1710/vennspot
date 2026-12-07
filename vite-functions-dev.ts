import fs from 'node:fs'
import path from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { loadEnv, type Plugin, type ViteDevServer } from 'vite'

/**
 * Runs the Cloudflare Pages Functions in `functions/` from the Vite dev
 * server, so `/api/places` and `/api/matrix` answer on http://127.0.0.1:5173
 * exactly as they do once deployed. Server env comes from `.env`/`.env.local`
 * plus the process environment.
 */
interface FunctionModule {
  onRequest?: (context: {
    request: Request
    env: Record<string, string>
    params: Record<string, string | string[]>
  }) => Promise<Response> | Response
}

async function readBody(request: IncomingMessage): Promise<Buffer | undefined> {
  if (request.method === 'GET' || request.method === 'HEAD') return undefined
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(Buffer.from(chunk))
  return chunks.length > 0 ? Buffer.concat(chunks) : undefined
}

async function handle(
  server: ViteDevServer,
  file: string,
  env: Record<string, string>,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? '127.0.0.1'}`)
  const mod = (await server.ssrLoadModule(file)) as FunctionModule

  if (typeof mod.onRequest !== 'function') {
    response.statusCode = 501
    response.end(`${path.basename(file)} has no onRequest export.`)
    return
  }

  const result = await mod.onRequest({
    request: new Request(url, {
      method: request.method,
      headers: request.headers as Record<string, string>,
      body: await readBody(request),
    }),
    env,
    params: {},
  })

  response.statusCode = result.status
  result.headers.forEach((value, key) => response.setHeader(key, value))
  response.end(Buffer.from(await result.arrayBuffer()))
}

export function pagesFunctions(): Plugin {
  let root = ''
  let env: Record<string, string> = {}

  return {
    name: 'vennspot:pages-functions',
    apply: 'serve',
    configResolved(config) {
      root = config.root
      env = loadEnv(config.mode, config.root, '')
      for (const [key, value] of Object.entries(process.env)) {
        if (value !== undefined) env[key] = value
      }
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const url = request.url ?? '/'
        if (!url.startsWith('/api/')) return next()

        const file = path.join(root, 'functions', `${url.split('?')[0].slice(1)}.ts`)
        if (!fs.existsSync(file)) return next()

        void handle(server, file, env, request, response).catch(next)
      })
    },
  }
}
