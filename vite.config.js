import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { glbProxyMiddleware } from './server/glb-proxy.js'
import { eventsMiddleware } from './server/events.js'
import { analyzeMiddleware } from './server/analyze.js'
import { renderMiddleware } from './server/render.js'
import { plannerStorageMiddleware } from './server/planner-storage.js'
import { requireUser } from './server/require-user.js'
import { resolveAiConfig } from './config/ai.js'

// Server-side routes, served by `vite` (dev) and `vite preview`. Secrets in .env stay on the server (no VITE_ prefix).
//   /api/glb      product GLB models, optimized and cached on disk and/or in GCS_GLB_BUCKET (server/glb-proxy.js)
//   /api/events   usage log, one JSON line per event in data/events.jsonl (server/events.js)
//   /api/analyze  Gemini reads an imported floor plan drawing (server/analyze.js)
//   /api/render   Gemini turns a 3D view snapshot into a photorealistic render (server/render.js)
// AI models and settings: config/ai.js
export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env }
  const ai = resolveAiConfig(env)
  const mount = (app) => {
    app.use(glbProxyMiddleware(process.cwd(), env))
    app.use(eventsMiddleware(process.cwd()))
    app.use(plannerStorageMiddleware(env))
    // The Gemini routes spend the API key, so they need a signed-in planner user (server/require-user.js).
    app.use(requireUser(['/api/analyze'], analyzeMiddleware(ai), ai))
    app.use(requireUser(['/api/render'], renderMiddleware(ai), ai))
  }

  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'planner-server-apis',
        configureServer(server) { mount(server.middlewares) },
        configurePreviewServer(server) { mount(server.middlewares) },
      },
    ],

    server: {
      host: '0.0.0.0',
      port: 5173,
      strictPort: true,
      allowedHosts: [
        'planner.indospacedesign.com',
      ],
    },
  }
})
