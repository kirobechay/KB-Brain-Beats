import { defineConfig, type Plugin } from 'vite';
import { resolve } from 'node:path';

function appManifest(base: string): Plugin {
  const b = base.endsWith('/') ? base : `${base}/`;
  return {
    name: 'kb-manifest',
    generateBundle() {
      const manifest = {
        id: b,
        name: 'KB Brain Beats',
        short_name: 'KB Beats',
        description: 'Personal Brain.FM-style focus studio. Audio stays in your Drive.',
        start_url: b,
        scope: b,
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#090b10',
        theme_color: '#090b10',
        categories: ['music', 'lifestyle'],
        icons: [
          { src: `${b}icons/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: `${b}icons/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
          {
            src: `${b}icons/icon-maskable-512.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      };
      this.emitFile({
        type: 'asset',
        fileName: 'manifest.json',
        source: JSON.stringify(manifest, null, 2),
      });
    },
  };
}

function productionCsp(): Plugin {
  return {
    name: 'kb-csp',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (ctx.server) return html;
        const csp = [
          "default-src 'self'",
          "script-src 'self' https://accounts.google.com",
          "style-src 'self' 'unsafe-inline'",
          "font-src 'self'",
          "connect-src 'self' https://www.googleapis.com https://accounts.google.com https://oauth2.googleapis.com",
          "img-src 'self' data: blob:",
          "media-src 'self' blob:",
          "frame-src https://accounts.google.com",
          "worker-src 'self'",
          "manifest-src 'self'",
        ].join('; ');
        const tag = `<meta http-equiv="Content-Security-Policy" content="${csp}">`;
        return html.replace('</head>', `    ${tag}\n  </head>`);
      },
    },
  };
}

export default defineConfig(() => {
  const base = process.env.BASE_PATH || '/';
  return {
    base,
    plugins: [appManifest(base), productionCsp()],
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      sourcemap: true,
      rollupOptions: {
        input: resolve(__dirname, 'index.html'),
      },
    },
    server: {
      port: 5173,
      strictPort: true,
    },
    preview: {
      port: 4173,
      strictPort: true,
    },
  };
});
