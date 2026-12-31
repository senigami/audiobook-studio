import { vi, describe, it, expect, beforeEach } from 'vitest'
import { api } from '@/api/index'

describe('api.updateSegment', () => {
    beforeEach(() => {
        global.fetch = vi.fn().mockResolvedValue({
            ok: true,
            json: () => Promise.resolve({ status: 'ok' }),
        }) as any
    })

    it('sends a JSON body, which the segment route requires', async () => {
        await api.updateSegment('seg-1', { text_content: 'hello', audio_status: 'unprocessed', character_id: null })

        const [url, init] = (global.fetch as any).mock.calls[0]
        expect(url).toBe('/api/segments/seg-1')
        expect(init.method).toBe('PUT')
        expect(init.headers['Content-Type']).toBe('application/json')
        expect(JSON.parse(init.body)).toEqual({ text_content: 'hello', audio_status: 'unprocessed', character_id: '' })
    })
})
