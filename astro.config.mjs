// @ts-check
import { defineConfig } from 'astro/config';

// https://astro.build/config
export default defineConfig({
  site: 'https://yuvraj2710.github.io',
  server: { host: '127.0.0.1', port: 4000 },
  devToolbar: { enabled: false },
});
