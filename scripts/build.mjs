import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const requireFromPlugin = createRequire(import.meta.url)
const esbuild = requireFromPlugin('esbuild')

const result = await esbuild.build({
  entryPoints: [join(root, 'src/host/index.js')],
  outfile: join(root, 'index.js'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  banner: {
    js: "import { createRequire as __dshCreateRequire } from 'node:module';\nconst require = __dshCreateRequire(import.meta.url);",
  },
  legalComments: 'none',
  logLevel: 'info',
})

if (result.warnings.length > 0) {
  console.warn(`${result.warnings.length} warning(s) emitted during build`)
}
