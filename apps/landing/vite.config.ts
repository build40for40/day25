import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const client = (file: string) => fileURLToPath(new URL(`./src/client/${file}`, import.meta.url));

export default defineConfig({
  root: client(''),
  base: '/day25/',
  publicDir: fileURLToPath(new URL('./public', import.meta.url)),
  build: {
    outDir: fileURLToPath(new URL('./dist/day25', import.meta.url)),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: client('index.html'),
        'dev-audio': client('dev-audio.html'),
      },
    },
  },
  worker: { format: 'es' },
});
