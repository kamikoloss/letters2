import { bindings, defineConfig } from 'cf/config'

export default defineConfig({
  worker: {
    // KV の実体は初回デプロイ時に自動で作られる
    name: 'letters2',
    compatibilityDate: '2025-08-19',
    // 版ごとの URL は使わない. 本番と同じ KV を見るため
    previewUrls: false,
    entrypoint: 'server/src/index.ts',
    assets: {
      runWorkerFirst: ['/api/*'],
    },
    env: {
      GHOSTS: bindings.kv({}),
    },
  },
})
