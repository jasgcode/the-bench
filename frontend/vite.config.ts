/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import tailwindcss from '@tailwindcss/vite'

const rootDir = path.dirname(fileURLToPath(import.meta.url))
const e2eAuthBypass = process.env.VITE_E2E_AUTH_BYPASS === 'true'

// envDir is the repo root, so a stray entry there would otherwise follow the
// flag into a deployed bundle and ship a build with authentication mocked out.
if (e2eAuthBypass && process.env.NODE_ENV === 'production') {
  throw new Error('VITE_E2E_AUTH_BYPASS must not be set for a production build')
}

// The presentation coach runs MediaPipe in a worker. Its wasm runtime is
// served from this origin rather than a CDN, so opting in never contacts a
// third party, and the files come from the installed package so the loader,
// the binary, and the JS API cannot drift apart. Versioned path: the files are
// not content-hashed, and a new version must not be served from a stale cache.
const mediapipeDir = path.resolve(rootDir, 'node_modules/@mediapipe/tasks-vision')
const mediapipeVersion = (
  JSON.parse(readFileSync(path.join(mediapipeDir, 'package.json'), 'utf8')) as { version: string }
).version
const mediapipeWasmBase = `/mediapipe/tasks-vision-${mediapipeVersion}`
// Only the ES-module build: the analyser runs in a module worker.
const mediapipeWasmFiles = ['vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm']

function mediapipeWasm(): Plugin {
  return {
    name: 'the-bench:mediapipe-wasm',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0] ?? ''
        const file = mediapipeWasmFiles.find((name) => url === `${mediapipeWasmBase}/${name}`)
        if (!file) return next()
        res.setHeader(
          'Content-Type',
          file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript',
        )
        res.end(readFileSync(path.join(mediapipeDir, 'wasm', file)))
      })
    },
    generateBundle() {
      for (const file of mediapipeWasmFiles) {
        this.emitFile({
          type: 'asset',
          fileName: `${mediapipeWasmBase.slice(1)}/${file}`,
          source: readFileSync(path.join(mediapipeDir, 'wasm', file)),
        })
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  envDir: '..',
  resolve: e2eAuthBypass
    ? {
        alias: {
          '@workos-inc/authkit-react': path.resolve(rootDir, 'src/e2e/mock-authkit-react.tsx'),
        },
      }
    : undefined,
  plugins: [
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    tailwindcss(),
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    mediapipeWasm(),
  ],
  define: {
    __MEDIAPIPE_WASM_BASE__: JSON.stringify(mediapipeWasmBase),
  },
  worker: {
    format: 'es',
  },
  // Only the analysis worker imports it, so Vite would otherwise discover it
  // mid-session, re-optimise, and reload the page under a live recording.
  optimizeDeps: {
    include: ['@mediapipe/tasks-vision'],
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
    css: true,
    exclude: ['node_modules', 'dist', 'e2e'],
    // The component tests drive real userEvent typing and awaited mutations in
    // jsdom, across parallel workers. The same test measured 1.5s and 5.1s on
    // consecutive full runs on an idle machine, so the 5s default sat inside
    // the noise and failed roughly one run in ten. This is headroom for
    // scheduling jitter, not for slow tests: the slowest is under two seconds
    // when it gets a core to itself.
    testTimeout: 20_000,
  },
})
