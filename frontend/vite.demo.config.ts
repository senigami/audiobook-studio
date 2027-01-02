import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react-swc'
import path from 'path'
import fs from 'node:fs'

// The public demo ships only the images its sample data uses (demo-public-allowlist.json),
// not all of frontend/public. A missing file fails the build.
const demoPublicFiles: string[] = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, 'demo-public-allowlist.json'), 'utf8'),
)
const demoPublicAllowlist = (): Plugin => ({
  name: 'demo-public-allowlist',
  apply: 'build',
  generateBundle() {
    for (const rel of demoPublicFiles) {
      this.emitFile({
        type: 'asset',
        fileName: rel,
        source: fs.readFileSync(path.resolve(__dirname, 'public', rel)),
      })
    }
  },
})

// Demo build, outputs to docs/demo/ for GitHub Pages.
// Served under https://senigami.github.io/audiobook-studio/demo/
//
// Default mode is the public demo: the internal stages, their index and the
// styleguide are aliased out of the bundle. `--mode full` keeps them.
export default defineConfig(({ command, mode }) => {
  const tourOnly = mode !== 'full'
  return {
    plugins: [react(), ...(command === 'build' && tourOnly ? [demoPublicAllowlist()] : [])],
    resolve: {
      // Order matters: the specific seam aliases must come before the '@' prefix alias.
      alias: [
        { find: '@/help/sceneBase', replacement: path.resolve(__dirname, 'src/help/sceneBase.demo.ts') },
        { find: '@/help/topicHref', replacement: path.resolve(__dirname, 'src/help/topicHref.demo.ts') },
        ...(tourOnly
          ? [
              { find: '@/demo/demoExtras', replacement: path.resolve(__dirname, 'src/demo/demoExtras.tour.ts') },
              { find: '@/app/runtimeDebug', replacement: path.resolve(__dirname, 'src/demo/noDevRoutes.ts') },
              { find: '@/utils/devMode', replacement: path.resolve(__dirname, 'src/demo/noDevMode.ts') },
            ]
          : []),
        { find: '@tests', replacement: path.resolve(__dirname, './tests') },
        { find: '@', replacement: path.resolve(__dirname, './src') },
      ],
    },
    root: path.resolve(__dirname, 'src/demo'),
    // Dev and the full showcase build still use all of frontend/public. The tour-only build copies only the allowlist (plugin above).
    publicDir: command === 'build' && tourOnly ? false : path.resolve(__dirname, 'public'),
    // Relative base: the compiled demo works served from ANY path, GitHub Pages
    // (/audiobook-studio/demo/), the local audiobook server (/demo), or opened
    // directly, without rebuilding. Safe because the demo uses hash routing,
    // so the document path never shifts and relative asset URLs always resolve.
    base: './',
    build: {
      license: { fileName: 'THIRD-PARTY-LICENSES.txt' },
      outDir: path.resolve(__dirname, '../docs/demo'),
      emptyOutDir: true,
    },
  }
})
