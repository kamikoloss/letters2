import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig } from 'vitest/config'

// Cloudflare のプラグインは Vite の root から cloudflare.config.ts を探すので,
// root はリポジトリ直下のままにして index.html もそこに置く
export default defineConfig(({ mode }) => ({
  publicDir: 'client/public',
  // テストは Node で動かすので, Workers のプラグインは使わない
  plugins: mode === 'test' ? [] : [cloudflare()],
}))
