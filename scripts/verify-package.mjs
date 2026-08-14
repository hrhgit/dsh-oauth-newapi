import { execFileSync } from 'node:child_process'
import { basename } from 'node:path'

const archive = process.argv[2]
if (archive === undefined) throw new Error('archive path is required')
const files = execFileSync('tar', ['-tf', archive], { encoding: 'utf8' }).trim().split(/\r?\n/u)
for (const required of ['package/package.json', 'package/lib/index.js', 'package/lib/client.js', 'package/lib/remote.js', 'package/cordis.patch.yml']) {
  if (!files.includes(required)) throw new Error(`${basename(archive)} is missing ${required}`)
}
if (files.some(file => file.includes('/src/') || file.includes('/tests/') || file.includes('node_modules'))) {
  throw new Error(`${basename(archive)} contains source, tests, or node_modules`)
}
console.log(`${basename(archive)} package contents verified`)
