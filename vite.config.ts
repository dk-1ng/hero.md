import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],
  clearScreen: false,
  build: {
    // Fonts stay files: the content security policy loads fonts from the app only, not data: URLs.
    assetsInlineLimit: (filePath) => (/\.(woff2?|ttf|otf)$/i.test(filePath) ? false : undefined),
  },
  resolve: {
    alias: {
      // Keeps Mermaid's optional ELK layout (about 1.5 MB) out of the bundle.
      'elkjs/lib/elk.bundled.js': fileURLToPath(new URL('./src/lib/markdown/elk-stub.ts', import.meta.url)),
    },
    // Tests mount components in jsdom, which needs Svelte's browser build.
    ...(process.env.VITEST ? { conditions: ['browser'] } : {}),
  },
  server: {
    port: 1420,
    strictPort: true,
    host: '127.0.0.1',
    watch: { ignored: ['**/src-tauri/**'] },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['src/**/*.test.ts'],
  },
});
