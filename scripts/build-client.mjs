import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

await build({
  absWorkingDir: root,
  entryPoints: ['src/client.js'],
  outfile: 'client.js',
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome120'],
  external: ['react'],
  charset: 'utf8',
  minify: true,
  keepNames: true,
  legalComments: 'eof',
  logLevel: 'info',
})
