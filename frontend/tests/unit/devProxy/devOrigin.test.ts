import { describe, expect, it } from 'vitest'
import { rewriteDevOrigin } from '../../../vite.devOrigin'

const backend = 'http://127.0.0.1:8123'

describe('rewriteDevOrigin', () => {
  it('points the dev server own origin at the backend so proxied writes match its Host', () => {
    const headers = { host: 'localhost:5173', origin: 'http://localhost:5173' }
    rewriteDevOrigin(headers, backend)
    expect(headers.origin).toBe('http://127.0.0.1:8123')
  })

  it('leaves a foreign origin alone so the backend still refuses it', () => {
    const headers = { host: 'localhost:5173', origin: 'http://evil.example' }
    rewriteDevOrigin(headers, backend)
    expect(headers.origin).toBe('http://evil.example')
  })

  it('does nothing when there is no origin', () => {
    const headers: Record<string, string | undefined> = { host: 'localhost:5173' }
    rewriteDevOrigin(headers, backend)
    expect(headers.origin).toBeUndefined()
  })
})
