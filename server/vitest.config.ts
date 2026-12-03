import swc from 'unplugin-swc'
import { defineConfig } from 'vitest/config'

// SWC: Nest-ийн DI-д шаардлагатай decorator metadata-г үүсгэнэ (esbuild үүсгэдэггүй).
export default defineConfig({
  test: { include: ['test/**/*.test.ts'], testTimeout: 30000, hookTimeout: 60000 },
  plugins: [swc.vite({ module: { type: 'es6' } })],
})
