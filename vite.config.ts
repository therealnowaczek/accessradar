import { defineConfig } from 'vite';
import compiled from '@compiled/vite-plugin';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// Custom UI (resource `custom-ui`) is served from a relative path inside the Forge iframe.
export default defineConfig({
  root: resolve(__dirname, 'static/app'),
  base: './',
  plugins: [
    compiled({
      importSources: ['@atlaskit/css'],
      extensions: ['.ts', '.tsx', '.js', '.jsx', '.json'],
      transformerBabelPlugins: ['@atlaskit/tokens/babel-plugin'],
      importReact: false,
      extract: true,
    }),
    react(),
    {
      name: 'forge-relative-compiled-css',
      transformIndexHtml: {
        order: 'post',
        handler(html) {
          // Forge serves every Custom UI resource under its own path.
          return html.replace(
            'href="/assets/compiled-extracted-',
            'href="./assets/compiled-extracted-',
          );
        },
      },
    },
  ],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    // Apply shared resets before Compiled token rules on all lazy routes.
    cssCodeSplit: false,
  },
});
