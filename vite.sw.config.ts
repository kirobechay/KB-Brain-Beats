import { defineConfig } from 'vite';
import { resolve } from 'node:path';

const base = process.env.BASE_PATH || '/';

export default defineConfig({
  base,
  publicDir: false,
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    sourcemap: true,
    rollupOptions: {
      input: resolve(__dirname, 'src/sw/sw.ts'),
      output: {
        format: 'es',
        entryFileNames: 'sw.js',
        inlineDynamicImports: true,
      },
    },
  },
});
