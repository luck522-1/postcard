import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('./dist', import.meta.url))
const address = '127.0.0.1'
const port = 4173
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png'
}

await readFile(resolve(root, 'index.html'))

const server = createServer(async (req, res) => {
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end()
    return
  }
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    const file = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname))
    if (!file.startsWith(root + sep)) {
      res.writeHead(404).end()
      return
    }
    const data = await readFile(file)
    res.writeHead(200, {
      'Content-Type': types[extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    })
    res.end(req.method === 'HEAD' ? undefined : data)
  } catch {
    res.writeHead(404).end()
  }
})
server.on('error', error => {
  console.error(error.code === 'EADDRINUSE' ? 'Port 4173 is already in use.' : error.message)
  process.exitCode = 1
})
server.listen(port, address, () => {
  const url = 'http://' + address + ':' + port + '/'
  console.log('Postcard PWA is running at ' + url)
  if (process.platform === 'win32' && process.argv.includes('--open')) {
    const browser = spawn('cmd.exe', ['/d', '/c', 'start "" ' + url], { stdio: 'ignore', windowsHide: true })
    browser.on('error', () => console.log('Open the link above in your browser.'))
    browser.unref()
  }
})

