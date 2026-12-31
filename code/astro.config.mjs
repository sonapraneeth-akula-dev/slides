import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';

const apiPort = process.env.SLIDES_DEV_API_PORT;
const apiOrigin = apiPort && `http://127.0.0.1:${apiPort}`;

export default defineConfig({
  output: 'static',
  vite: {
    resolve: {
      alias: { '@web-kit/profiles': fileURLToPath(new URL('../dependencies/web-kit/packages/profiles/src', import.meta.url)) },
    },
    build: {
      // Mermaid's lazy-loaded ELK diagram layout engine chunk exceeds 500 kB on its own.
      chunkSizeWarningLimit: 1600,
    },
    optimizeDeps: {
      include: [
        'markdown-it', 'katex', 'highlight.js/lib/common', 'dompurify',
        'echarts/core', 'echarts/charts', 'echarts/components', 'echarts/renderers',
      ],
    },
    server: {
      host: process.env.HOST ?? '127.0.0.1',
      allowedHosts: ['.prayoga.in', '.localhost', 'localhost', '127.0.0.1'],
      ...(apiOrigin ? {
        strictPort: true,
        proxy: {
          '/data/': { target: apiOrigin, changeOrigin: true },
          '/api/': {
            target: apiOrigin,
            changeOrigin: true,
            configure(proxy) {
              proxy.on('proxyReq', (request, incoming) => {
                const { host, origin } = incoming.headers;
                if (host && /^(?:127\.0\.0\.1|localhost):\d+$|\.prayoga\.(?:in|localhost)$/.test(host) && (origin === `http://${host}` || origin === `https://${host}`)) {
                  request.setHeader('Origin', apiOrigin);
                }
              });
            },
          },
        },
      } : {}),
    },
  },
});
