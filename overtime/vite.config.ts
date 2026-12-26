import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function inlineSingleFilePlugin(): Plugin {
  return {
    name: 'inline-single-file',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const htmlKey = bundle['index.dev.html'] ? 'index.dev.html' : 'index.html';
      const htmlAsset = bundle[htmlKey];
      if (!htmlAsset || htmlAsset.type !== 'asset') {
        return;
      }

      const cssKeys: string[] = [];
      const cssParts: string[] = [];
      let entryKey: string | null = null;
      let entryCode = '';

      for (const [fileName, item] of Object.entries(bundle)) {
        if (item.type === 'asset' && fileName.endsWith('.css')) {
          const content =
            typeof item.source === 'string'
              ? item.source
              : new TextDecoder().decode(item.source);
          cssParts.push(content);
          cssKeys.push(fileName);
        } else if (item.type === 'chunk' && item.isEntry) {
          entryKey = fileName;
          entryCode = item.code;
        }
      }

      let html =
        typeof htmlAsset.source === 'string'
          ? htmlAsset.source
          : new TextDecoder().decode(htmlAsset.source);

      html = html.replace(
        /<script\b[^>]*data-file-redirect[^>]*>[\s\S]*?<\/script>\s*/gi,
        '',
      );
      html = html.replace(
        /<script\b[^>]*type=["']module["'][^>]*\bsrc=["'][^"']+["'][^>]*><\/script>\s*/gi,
        '',
      );
      html = html.replace(
        /<link\b[^>]*rel=["']modulepreload["'][^>]*>\s*/gi,
        '',
      );
      html = html.replace(
        /<link\b[^>]*rel=["']stylesheet["'][^>]*href=["'][^"']+\.css["'][^>]*>\s*/gi,
        '',
      );

      if (cssParts.length > 0) {
        const safeCss = cssParts
          .join('\n')
          .replace(/<\/style/gi, '<\\/style');
        html = html.replace(
          /<\/head>/i,
          () => `    <style>\n${safeCss}\n    </style>\n  </head>`,
        );
      }

      if (entryKey) {
        const safeJs = entryCode.replace(/<\/script/gi, '<\\/script');
        html = html.replace(
          /<\/body>/i,
          () => `    <script defer>\n${safeJs}\n    </script>\n  </body>`,
        );
      }

      htmlAsset.source = html;

      for (const key of cssKeys) {
        delete bundle[key];
      }
      if (entryKey) {
        delete bundle[entryKey];
      }
    },
    closeBundle() {
      const distDir = path.resolve(__dirname, 'dist');
      const distDev = path.join(distDir, 'index.dev.html');
      const distStd = path.join(distDir, 'index.html');
      const sourceHtml = fs.existsSync(distDev) ? distDev : distStd;
      if (fs.existsSync(sourceHtml)) {
        fs.copyFileSync(sourceHtml, path.resolve(__dirname, 'index.html'));
      }
      const rootAssets = path.resolve(__dirname, 'assets');
      if (fs.existsSync(rootAssets)) {
        fs.rmSync(rootAssets, { recursive: true, force: true });
      }
      if (fs.existsSync(distDir)) {
        fs.rmSync(distDir, { recursive: true, force: true });
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), inlineSingleFilePlugin()],
  build: {
    cssCodeSplit: false,
    assetsInlineLimit: 100_000_000,
    modulePreload: false,
    rollupOptions: {
      input: path.resolve(__dirname, 'index.dev.html'),
      output: {
        format: 'iife',
        name: 'OvertimeApp',
        inlineDynamicImports: true,
        entryFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
  server: {
    open: '/index.dev.html',
  },
});
