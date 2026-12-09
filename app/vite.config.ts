import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // 注册放在 src/pwa/registerSW.ts，只有 HTTPS 或 localhost 才注册
      injectRegister: false,
      manifest: {
        name: '快速词典',
        short_name: '词典',
        description: '读文献时随手查术语，并找到这个词在本地文献里的出处',
        lang: 'zh-CN',
        theme_color: '#1B1420',
        background_color: '#120D16',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // 应用壳、图标与 public/ocr/** 的 worker、wasm、模型
        globPatterns: ['**/*.{js,css,html,png,svg,ico,wasm,traineddata}'],
        // OCR 的 wasm 与模型单个超过 workbox 默认的 2 MB 上限
        maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
        // packs/index.json 不在构建产物里，索引与词条按接口做运行时缓存
        runtimeCaching: [
          {
            urlPattern: /\/api\/index(\?|$)/,
            handler: 'NetworkFirst',
            options: { cacheName: 'quickdict-index', networkTimeoutSeconds: 3 },
          },
          {
            urlPattern: /\/api\/index\/[^?]+/,
            handler: 'NetworkFirst',
            options: { cacheName: 'quickdict-index-shard', networkTimeoutSeconds: 3 },
          },
          {
            urlPattern: /\/api\/entries\/[^?]+/,
            handler: 'NetworkFirst',
            options: { cacheName: 'quickdict-entries', networkTimeoutSeconds: 3 },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8765',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    setupFiles: ['tests/setup.ts'],
    testTimeout: 180000,
    hookTimeout: 180000,
    pool: 'forks',
    // A2 等计时断言测的是引擎延迟；并行时其他文件抢 CPU 会把 P95 从 7 ms 抬到 21 ms
    fileParallelism: false,
  },
});
