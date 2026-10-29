import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { httpsUrl, serializeSchema, websiteSchema } from './src/lib/seo';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    plugins: [
      react(),
      {
        name: 'workshop-public-metadata',
        transformIndexHtml() {
          const site = httpsUrl(env.VITE_SITE_URL);
          const image = httpsUrl(env.VITE_OG_IMAGE_URL);
          return [
            {
              tag: 'script',
              attrs: { type: 'application/ld+json', id: 'website-schema' },
              children: serializeSchema(websiteSchema(site)),
              injectTo: 'head' as const,
            },
            ...(site
              ? [
                  {
                    tag: 'meta',
                    attrs: { property: 'og:url', content: site },
                    injectTo: 'head' as const,
                  },
                ]
              : []),
            ...(image
              ? [
                  {
                    tag: 'meta',
                    attrs: { property: 'og:image', content: image },
                    injectTo: 'head' as const,
                  },
                ]
              : []),
          ];
        },
      },
    ],
    server: {
      port: 3000,
      proxy: {
        '/api': 'http://localhost:3001',
        '/socket.io': {
          target: 'http://localhost:3001',
          ws: true,
        },
      },
    },
    test: {
      environment: 'jsdom',
      setupFiles: './src/test-setup.ts',
      maxWorkers: 4,
      testTimeout: 15_000,
    },
  };
});
