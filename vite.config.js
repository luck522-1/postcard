import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, resolve } from 'node:path'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

const gift = JSON.parse(readFileSync(new URL('./gift.json', import.meta.url), 'utf8'))
const manifest = JSON.parse(readFileSync(new URL('./build/manifest.json', import.meta.url), 'utf8'))
manifest.name = manifest.short_name = gift.appName
function giftBrand() {
  return {
    name: 'gift-brand',
    transformIndexHtml() { return [{tag:'title',children:gift.appName,injectTo:'head'}] },
    configureServer(server) {
      server.middlewares.use((req,res,next) => {
        if (req.url?.split('?')[0] !== '/manifest.webmanifest') return next()
        res.setHeader('Content-Type','application/manifest+json')
        res.end(JSON.stringify(manifest))
      })
    },
    generateBundle() { this.emitFile({type:'asset',fileName:'manifest.webmanifest',source:JSON.stringify(manifest)}) }
  }
}
function postcardWorker() {
  let outDir
  return {
    name: 'postcard-offline',
    apply: 'build',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir) },
    closeBundle() {
      const template = readFileSync(new URL('./build/sw.js', import.meta.url), 'utf8')
      const list = folder => readdirSync(join(outDir, folder), { withFileTypes: true })
        .flatMap(entry => {
          const path = folder + entry.name
          return entry.isDirectory() ? list(path + '/') : [path]
        })
      const assets = list('').filter(path => path !== 'sw.js').sort()
      const hash = createHash('sha256').update(template)
      for (const path of assets) hash.update(path).update(readFileSync(join(outDir, path)))
      const worker = template.replace('__VERSION__', hash.digest('hex')).replace('__ASSETS__', JSON.stringify(assets))
      writeFileSync(join(outDir, 'sw.js'), worker)
    }
  }
}

export default defineConfig(({ mode }) => {
  const android = mode === 'android'
  return {
    define: {__APP_VERSION__:JSON.stringify(JSON.parse(readFileSync(new URL('./package.json',import.meta.url),'utf8')).version)},
    base: './',
    resolve: { alias: {
      '#platform': fileURLToPath(new URL(android ? './src/services/platform.android.js' : './src/services/platform.web.js', import.meta.url))
    } },
    build: { outDir: android ? 'dist-android' : 'dist' },
    plugins: android ? [vue(), {...giftBrand(),generateBundle:undefined}, {
      name: 'postcard-native-html',
      transformIndexHtml(html) { return html.replace(/<link rel="manifest"[^>]*>/, '') }
    }] : [vue(), giftBrand(), postcardWorker()]
  }
})
