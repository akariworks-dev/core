import { cpSync, mkdirSync } from 'node:fs'

mkdirSync('site/dist', { recursive: true })
for (const file of ['index.html', 'dist/index.js']) {
  cpSync('packages/single-flight/' + file, 'site/' + file)
}
