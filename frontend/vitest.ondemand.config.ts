import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config'

// Build-time verification sweeps (source and CSS scans). Not part of the
// default run; see design-docs/specs/testing-standards.md "On-demand sweeps".
export default mergeConfig(viteConfig, defineConfig({
  test: {
    globals: true,
    environment: 'jsdom',
    include: ['tests/ondemand/**/*.test.{ts,tsx}'],
  },
}))
