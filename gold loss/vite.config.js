import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

function bundleToRootHtmlPlugin() {
  return {
    name: 'bundle-to-root-html',
    closeBundle() {
      try {
        const distDev = path.resolve(__dirname, 'dist', 'index.dev.html')
        const distStandard = path.resolve(__dirname, 'dist', 'index.html')
        const rootIndex = path.resolve(__dirname, 'index.html')

        const srcFile = fs.existsSync(distDev) ? distDev : (fs.existsSync(distStandard) ? distStandard : null)
        if (srcFile) {
          const html = fs.readFileSync(srcFile, 'utf8')
          const scriptMatch = html.match(/<script\b[^>]*type="module"[^>]*>[\s\S]*?<\/script>/i)

          if (scriptMatch) {
            const scriptTagAndCode = scriptMatch[0]
            const htmlWithoutScript = html.replace(scriptTagAndCode, '')

            // Wrap in an IIFE so top-level bundle vars (e.g. db, auth) never collide with ../firebase-config.js
            // and convert to standard defer script so it runs without CORS/module restrictions on file://
            const scriptBody = scriptTagAndCode
              .replace(/^<script[^>]*>/i, '')
              .replace(/<\/script>\s*$/i, '')
            const safeScript = `<script defer>\n;(function(){\n${scriptBody}\n})();\n</script>`

            // Put right before </body> so #root DOM element is parsed before execution
            // Use function callback so $ in minified JS is not treated as replacement patterns
            const finalHtml = htmlWithoutScript.replace('</body>', () => safeScript + '\n</body>')

            fs.writeFileSync(rootIndex, finalHtml, 'utf8')
            console.log('[bundle-to-root-html] Successfully generated standalone index.html at root!')
          }
        }
      } catch (err) {
        console.error('[bundle-to-root-html] Error generating root index.html:', err)
      }
    }
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    viteSingleFile(),
    bundleToRootHtmlPlugin(),
  ],
  base: './',
  build: {
    rollupOptions: {
      input: path.resolve(__dirname, 'index.dev.html'),
    },
  },
  server: {
    open: '/index.dev.html',
  },
})
