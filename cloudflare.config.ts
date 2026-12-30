import { defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'cn-map-challenge',
    compatibilityDate: '2026-12-30',
    assets: {
      notFoundHandling: 'single-page-application',
    },
    observability: {
      enabled: true,
      traces: { enabled: true },
    },
  },
});
