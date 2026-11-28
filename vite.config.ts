import react from '@vitejs/plugin-react'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }
// Absolute origin used by the canonical, OpenGraph, robots and sitemap URLs.
// Override for another host:  $env:SITE_URL = "https://vna.example.com/"; npm run build
const SITE_URL = (process.env.SITE_URL || 'https://webvna.nanovna.com/').replace(/\/+$/, '/')

export default defineConfig({
  plugins: [
    react(),
    {
      // index.html, robots.txt and sitemap.xml keep %SITE_URL% placeholders so every absolute URL
      // follows the host the site is built for instead of a hard-coded domain.
      name: 'webvna-site-url',
      transformIndexHtml: (html: string) => html.replaceAll('%SITE_URL%', SITE_URL),
      closeBundle() {
        for (const file of ['robots.txt', 'sitemap.xml']) {
          const path = resolve(process.cwd(), 'dist', file)
          if (!existsSync(path)) continue
          const text = readFileSync(path, 'utf8')
          if (text.includes('%SITE_URL%')) writeFileSync(path, text.replaceAll('%SITE_URL%', SITE_URL))
        }
      },
    },
  ],
  // Relative asset paths: the build works from any sub-path (a virtual host subdirectory, a USB stick, …).
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  test: {
    // Hardware tests talk to a real device; give them room.
    testTimeout: 30000,
  },
})
