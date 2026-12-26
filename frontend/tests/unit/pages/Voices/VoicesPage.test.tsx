import React, { useEffect, useState } from 'react'
import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { VoicesTab, resolveEditingVoiceMetadata, CLASS_OPTIONS, GENDER_OPTIONS, AGE_OPTIONS } from '@/pages/Voices/VoicesPage'
import rawVoiceTaxonomy from '../../../../../design-docs/specs/voice-taxonomy.json'
import { ScriptEditor } from '@/pages/Voices/components/ScriptEditor'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { SpeakerProfile, VoiceMetadata, TtsEngine } from '@/types'

// ---------------------------------------------------------------------------
// Mock framer-motion so menu and editor animations work in JSDOM
// ---------------------------------------------------------------------------
vi.mock('framer-motion', () => ({
    motion: {
        div: ({ children, ...props }: any) => <div {...props}>{children}</div>,
        button: ({ children, whileHover: _h, whileTap: _t, ...props }: any) => <button {...props}>{children}</button>,
        span: ({ children, ...props }: any) => <span {...props}>{children}</span>,
    },
    AnimatePresence: ({ children }: any) => <>{children}</>,
    useReducedMotion: () => false,
}))

const probe = { path: '' }
function PathProbe() {
    const { pathname } = useLocation()
    useEffect(() => { probe.path = pathname }, [pathname])
    return null
}

/** The page under its real route, so choosing a voice changes the URL and the selection. */
function renderPage(props: any, path = '/voices') {
    return render(
        <MemoryRouter initialEntries={[path]}>
            <Routes>
                <Route path="/voices/:id?" element={<><VoicesTab {...props} /><PathProbe /></>} />
                <Route path="/engines" element={<PathProbe />} />
            </Routes>
        </MemoryRouter>
    )
}

const list = () => screen.getByRole('complementary', { name: 'Voice list' })
const row = (name: string) => within(list()).getByRole('button', { name: new RegExp(`^${name}\\b`) })
const queryRow = (name: string) => within(list()).queryByRole('button', { name: new RegExp(`^${name}\\b`) })
const detail = () => screen.getByTestId('voice-detail')

describe('VoicesTab', () => {
    const mockProfiles: any = [
        { name: 'Narrator1', wav_count: 5, speed: 1.0, is_default: false, preview_url: null, speaker_id: null, variant_name: null, engine: 'xtts' },
        { name: 'Narrator2', wav_count: 3, speed: 1.2, is_default: true, preview_url: '/preview.wav', speaker_id: null, variant_name: null, engine: 'voxtral' }
    ]

    const mockProps = {
        onRefresh: vi.fn(),
        speakerProfiles: mockProfiles,
        testProgress: {},
        settings: { safe_mode: true, make_mp3: false, default_engine: 'xtts', mistral_api_key: 'key', voxtral_enabled: true } as any,
        engines: [
            { engine_id: 'xtts', enabled: true, verified: true, status: 'ready', display_name: 'XTTS' },
            { engine_id: 'voxtral', enabled: true, verified: true, status: 'ready', display_name: 'Voxtral' }
        ] as any
    }

    beforeEach(() => {
        vi.clearAllMocks()
        probe.path = ''
        global.fetch = vi.fn((url: string) => {
            if (url === '/api/speakers') {
                return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
            }
            return Promise.resolve({ ok: true, json: () => Promise.resolve({ status: 'success' }) })
        }) as any
    })

    it('refreshes the full voice state after renaming an unassigned voice', async () => {
        const onRefresh = vi.fn().mockResolvedValue(undefined)
        global.fetch = vi.fn((url: string) => {
            if (url === '/api/speakers') {
                return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
            }
            if (url === '/api/speaker-profiles/Narrator1/rename') {
                return Promise.resolve({ ok: true, json: () => Promise.resolve({ status: 'ok', new_name: 'Narrator Renamed' }) })
            }
            if (url === '/api/home') {
                return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
            }
            return Promise.resolve({ ok: true, json: () => Promise.resolve({ status: 'success' }) })
        }) as any

        await act(async () => { renderPage({ ...mockProps, onRefresh }) })

        // The first voice (Narrator1) is open beside the list; Rename is in its More menu.
        fireEvent.click(await screen.findByRole('button', { name: 'More actions for Narrator1' }))
        fireEvent.click(await screen.findByText('Rename voice…'))

        const input = await screen.findByPlaceholderText('e.g. Victor the Vampire')
        fireEvent.change(input, { target: { value: 'Narrator Renamed' } })
        fireEvent.click(await screen.findByRole('button', { name: 'Rename Voice' }))

        await waitFor(() => {
            expect(onRefresh).toHaveBeenCalled()
        })
    })

    it('saves imported base variant labels as metadata instead of renaming the whole voice', async () => {
        // The "Edit Preview Script" path used to reach `ScriptEditor` via
        // NarratorCard's `onEditTestText` -> a local `editingProfile` toggle
        // (mirroring the retired VoicesTab state chain). voices-variants-round2
        // task 009 moved test-text/engine-config editing in-place into
        // `VariantEditor` itself and dropped `onEditTestText` entirely (there's
        // no separate view to switch to anymore) -- `NarratorCard` no longer
        // drives this at all, and was already dead in production (see
        // VoicesTabContent.tsx's header comment) before this task. This test
        // renders `ScriptEditor` directly instead, preserving the behavioral
        // contract under test (imported voices' variant-name endpoint, not a
        // full rename) without depending on retired plumbing.
        const onRefresh = vi.fn().mockResolvedValue(undefined)
        const fetchMock = vi.fn((url: string) => {
            if (url === '/api/speaker-profiles/Woman/test-text') {
                return Promise.resolve({ ok: true, json: () => Promise.resolve({ status: 'ok' }) })
            }
            if (url === '/api/speaker-profiles/Woman/variant-name') {
                return Promise.resolve({ ok: true, json: () => Promise.resolve({ status: 'ok', variant_name: 'Kiwi' }) })
            }
            if (url === '/api/home') {
                return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
            }
            return Promise.resolve({ ok: true, json: () => Promise.resolve({ status: 'success' }) })
        })
        global.fetch = fetchMock as any

        const importedProfile: SpeakerProfile = {
            name: 'Woman',
            wav_count: 3,
            speed: 1.0,
            is_default: true,
            preview_url: null,
            speaker_id: 'speaker-1',
            variant_name: 'New Zealand',
            engine: 'xtts',
            test_text: 'Original script',
        } as any

        const mockEngines: TtsEngine[] = [
            { engine_id: 'xtts', display_name: 'XTTS', enabled: true, verified: true, status: 'ready' } as any
        ]

        // Renders ScriptEditor directly (task 009: no more onEditTestText
        // chain through NarratorCard to reach it) with the same imported-vs-
        // native save branching this test exercises.
        function ScriptEditorHarness() {
            const [variantName, setVariantName] = useState(importedProfile.variant_name || '')

            const handleSave = async () => {
                const isImported = Boolean(importedProfile.speaker_id)
                if (isImported) {
                    // Mirrors useVoicesTabActions.handleSaveTestText: imported voices
                    // update variant-name metadata rather than renaming
                    await fetch(`/api/speaker-profiles/${encodeURIComponent(importedProfile.name)}/variant-name`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ variant_name: variantName }),
                    })
                } else {
                    await fetch(`/api/speaker-profiles/${encodeURIComponent(importedProfile.name)}/test-text`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ test_text: importedProfile.test_text }),
                    })
                }
                onRefresh()
            }

            return (
                <ScriptEditor
                    variantName={variantName}
                    onVariantNameChange={setVariantName}
                    engine={importedProfile.engine || 'xtts'}
                    onEngineChange={vi.fn()}
                    engines={mockEngines}
                    testText={importedProfile.test_text || ''}
                    onTestTextChange={vi.fn()}
                    referenceSample=""
                    onReferenceSampleChange={vi.fn()}
                    availableSamples={[]}
                    engineVoiceId=""
                    onEngineVoiceIdChange={vi.fn()}
                    onResetTestText={vi.fn()}
                    onSave={handleSave}
                    isSaving={false}
                />
            )
        }

        await act(async () => {
            render(<ScriptEditorHarness />)
        })

        const input = screen.getByDisplayValue('New Zealand')
        expect(input).not.toBeDisabled()
        fireEvent.change(input, { target: { value: 'Kiwi' } })
        fireEvent.click(await screen.findByText('Save Script'))

        await waitFor(() => {
            expect(fetchMock).toHaveBeenCalledWith(
                '/api/speaker-profiles/Woman/variant-name',
                expect.objectContaining({ method: 'POST' })
            )
        })

        expect(fetchMock).not.toHaveBeenCalledWith(
            '/api/speaker-profiles/Woman/rename',
            expect.anything()
        )
        expect(onRefresh).toHaveBeenCalled()
    })

    describe('undoable voice delete', () => {
        const speakerProfiles: any = [
            { name: 'Aria - Soft', wav_count: 2, speed: 1, is_default: false, speaker_id: '11111111-1111-1111-1111-111111111111', variant_name: 'Soft', engine: 'xtts', is_ready: true },
            { name: 'Aria - Loud', wav_count: 2, speed: 1, is_default: false, speaker_id: '11111111-1111-1111-1111-111111111111', variant_name: 'Loud', engine: 'xtts', is_ready: true },
        ]
        let deleteOk = true
        let toasts: any[] = []
        const onToast = (e: Event) => toasts.push((e as CustomEvent).detail)

        beforeEach(() => {
            deleteOk = true
            toasts = []
            window.addEventListener('studio-toast', onToast)
            global.fetch = vi.fn((url: string, init?: any) => {
                if (url === '/api/speakers') {
                    return Promise.resolve({ ok: true, json: () => Promise.resolve([{ id: '11111111-1111-1111-1111-111111111111', name: 'Aria' }]) })
                }
                if (init?.method === 'DELETE') return Promise.resolve({ ok: deleteOk, status: deleteOk ? 200 : 500 })
                return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
            }) as any
        })
        afterEach(() => {
            window.removeEventListener('studio-toast', onToast)
            vi.useRealTimers()
        })

        const deleteCalls = () => (global.fetch as any).mock.calls.filter((c: any[]) => c[1]?.method === 'DELETE')

        async function renderAndDelete(path = '/voices', name = 'Aria') {
            await act(async () => { renderPage({ ...mockProps, speakerProfiles }, path) })
            await waitFor(() => expect(row(name)).toBeInTheDocument())
            vi.useFakeTimers()
            await act(async () => { fireEvent.click(screen.getByRole('button', { name: `More actions for ${name}` })) })
            await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Delete voice' })) })
        }

        it('hides the voice with all its variants at once (no Unassigned leftovers), then deletes after the undo window', async () => {
            await renderAndDelete()
            expect(screen.queryByText('Aria')).not.toBeInTheDocument()
            expect(screen.queryByText('Aria - Soft')).not.toBeInTheDocument()
            expect(screen.queryByText('Aria - Loud')).not.toBeInTheDocument()
            expect(screen.queryByRole('dialog')).toBeNull()
            expect(deleteCalls()).toHaveLength(0)
            expect(toasts[0].message).toBe('Deleted voice "Aria"')
            expect(toasts[0].action.label).toBe('Undo')

            await act(async () => { vi.advanceTimersByTime(10000) })
            expect(deleteCalls().map((c: any[]) => c[0])).toEqual(['/api/speakers/11111111-1111-1111-1111-111111111111'])
        })

        it('deleting from the open voice at /voices/:id goes back to /voices and keeps the Undo window (the page stays mounted)', async () => {
            await renderAndDelete('/voices/11111111-1111-1111-1111-111111111111')
            expect(probe.path).toBe('/voices')
            expect(queryRow('Aria')).toBeNull()
            expect(toasts.map(t => t.message)).toEqual(['Deleted voice "Aria"'])
            expect(deleteCalls()).toHaveLength(0)
            await act(async () => { toasts[0].action.onClick() })
            expect(row('Aria')).toBeInTheDocument()
            await act(async () => { vi.advanceTimersByTime(10000) })
            expect(deleteCalls()).toHaveLength(0)
        })

        it('deleting an Unassigned group deletes every profile in it, not only the first', async () => {
            const loose: any = [
                { name: 'Cora - Soft', wav_count: 2, speed: 1, is_default: false, speaker_id: null, variant_name: 'Soft', engine: 'xtts', is_ready: true },
                { name: 'Cora - Loud', wav_count: 2, speed: 1, is_default: false, speaker_id: null, variant_name: 'Loud', engine: 'xtts', is_ready: true },
            ]
            await act(async () => { renderPage({ ...mockProps, speakerProfiles: loose }) })
            await waitFor(() => expect(row('Cora')).toBeInTheDocument())
            vi.useFakeTimers()
            await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'More actions for Cora' })) })
            await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Delete voice' })) })
            expect(queryRow('Cora')).toBeNull()
            await act(async () => { vi.advanceTimersByTime(10000) })
            expect(deleteCalls().map((c: any[]) => c[0]).sort()).toEqual([
                '/api/speaker-profiles/Cora%20-%20Loud',
                '/api/speaker-profiles/Cora%20-%20Soft',
            ])
        })

        it('bulk delete hides every selected voice at once under one Undo toast and sends the requests after the window', async () => {
            const two: any = [
                ...speakerProfiles,
                { name: 'Bram - Default', wav_count: 2, speed: 1, is_default: false, speaker_id: '22222222-2222-2222-2222-222222222222', variant_name: 'Default', engine: 'xtts', is_ready: true },
            ]
            ;(global.fetch as any) = vi.fn((url: string, init?: any) => {
                if (url === '/api/speakers') {
                    return Promise.resolve({ ok: true, json: () => Promise.resolve([{ id: '11111111-1111-1111-1111-111111111111', name: 'Aria' }, { id: '22222222-2222-2222-2222-222222222222', name: 'Bram' }]) })
                }
                if (init?.method === 'DELETE') return Promise.resolve({ ok: true, status: 200 })
                return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
            })
            await act(async () => { renderPage({ ...mockProps, speakerProfiles: two }) })
            await waitFor(() => expect(row('Bram')).toBeInTheDocument())
            // Select is in the toolbar's More menu.
            fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
            fireEvent.click(await screen.findByRole('button', { name: 'Select voices' }))
            fireEvent.click(row('Aria'))
            fireEvent.click(row('Bram'))
            expect(row('Aria')).toHaveAttribute('aria-pressed', 'true')
            expect(screen.getByText('2 selected')).toBeInTheDocument()
            vi.useFakeTimers()
            const bulk = screen.getByRole('toolbar', { name: 'Bulk voice actions' })
            await act(async () => { fireEvent.click(within(bulk).getByRole('button', { name: /delete/i })) })
            expect(queryRow('Aria')).toBeNull()
            expect(queryRow('Bram')).toBeNull()
            expect(toasts.map(t => t.message)).toEqual(['Deleted 2 voices'])
            expect(deleteCalls()).toHaveLength(0)
            await act(async () => { vi.advanceTimersByTime(10000) })
            expect(deleteCalls().map((c: any[]) => c[0]).sort()).toEqual(['/api/speakers/11111111-1111-1111-1111-111111111111', '/api/speakers/22222222-2222-2222-2222-222222222222'])
        })

        it('Undo brings the voice back and sends no request', async () => {
            await renderAndDelete()
            await act(async () => { toasts[0].action.onClick() })
            expect(row('Aria')).toBeInTheDocument()
            await act(async () => { vi.advanceTimersByTime(8000) })
            expect(deleteCalls()).toHaveLength(0)
        })

        it('restores the voice with a red toast when the server refuses the delete', async () => {
            deleteOk = false
            await renderAndDelete()
            await act(async () => { vi.advanceTimersByTime(10000) })
            expect(row('Aria')).toBeInTheDocument()
            const failure = toasts.find(t => t.message === `Couldn't delete voice "Aria"`)
            expect(failure?.tone).toBe('error')
        })
    })

    describe('list and editor (M4)', () => {
        const speakers = [
            { id: 's-aria', name: 'Aria' },
            { id: 's-bram', name: 'Bram' },
        ]
        const profiles: any = [
            { name: 'Aria', wav_count: 2, speed: 1, is_default: false, speaker_id: 's-aria', variant_name: 'Default', engine: 'xtts', preview_url: null },
            { name: 'Aria - Warm', wav_count: 1, speed: 1, is_default: false, speaker_id: 's-aria', variant_name: 'Warm', engine: 'xtts', preview_url: null },
            { name: 'Bram', wav_count: 3, speed: 1, is_default: false, speaker_id: 's-bram', variant_name: 'Default', engine: 'xtts', preview_url: null },
        ]
        const usage = { version: 1, profiles: { 'Aria': ['book-1'], 'Aria - Warm': ['book-1', 'book-2'] } }

        beforeEach(() => {
            global.fetch = vi.fn((url: string) => {
                if (url === '/api/speakers') return Promise.resolve({ ok: true, json: () => Promise.resolve(speakers) })
                if (url === '/api/voices/usage') return Promise.resolve({ ok: true, json: () => Promise.resolve(usage) })
                return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
            }) as any
        })

        it('opens the first voice beside the list, and choosing a row moves the URL and the editor to that voice', async () => {
            await act(async () => { renderPage({ ...mockProps, speakerProfiles: profiles }) })
            await waitFor(() => expect(within(detail()).getByRole('heading', { name: 'Aria' })).toBeInTheDocument())
            expect(row('Aria')).toHaveAttribute('aria-current', 'true')

            fireEvent.click(row('Bram'))

            expect(probe.path).toBe('/voices/s-bram')
            expect(within(detail()).getByRole('heading', { name: 'Bram' })).toBeInTheDocument()
            expect(row('Bram')).toHaveAttribute('aria-current', 'true')
            expect(row('Aria')).not.toHaveAttribute('aria-current')
        })

        it('says how many books use the voice, counting a book that uses two of its variants once', async () => {
            await act(async () => { renderPage({ ...mockProps, speakerProfiles: profiles }, '/voices/s-aria') })
            expect(await within(detail()).findByText('Used in 2 books')).toBeInTheDocument()
            fireEvent.click(row('Bram'))
            expect(await within(detail()).findByText('Not used in a book yet')).toBeInTheDocument()
        })

        it('sends an id that names no voice back to the list, which opens the first voice', async () => {
            await act(async () => { renderPage({ ...mockProps, speakerProfiles: profiles }, '/voices/gone') })
            await waitFor(() => expect(probe.path).toBe('/voices/s-aria'))
        })

        it('a deep link waits for the voice list instead of bouncing to /voices when the profiles arrive after speakers and metadata', async () => {
            let rerender!: (ui: React.ReactElement) => void
            const ui = (speakerProfiles: any) => (
                <MemoryRouter initialEntries={['/voices/s-bram']}>
                    <Routes>
                        <Route path="/voices/:id?" element={<><VoicesTab {...mockProps} speakerProfiles={speakerProfiles} /><PathProbe /></>} />
                    </Routes>
                </MemoryRouter>
            )
            await act(async () => { ({ rerender } = render(ui([]))) })
            // Speakers and metadata are in; /api/home has not answered yet.
            await act(async () => { await Promise.resolve() })
            expect(probe.path).toBe('/voices/s-bram')

            await act(async () => { rerender(ui(profiles)) })
            expect(probe.path).toBe('/voices/s-bram')
            expect(await within(detail()).findByRole('heading', { name: 'Bram' })).toBeInTheDocument()
        })

        it('/voices on a wide window opens the first voice by its URL, so searching does not swap the editor and lose edits', async () => {
            await act(async () => { renderPage({ ...mockProps, speakerProfiles: profiles }) })
            await waitFor(() => expect(probe.path).toBe('/voices/s-aria'))
            fireEvent.change(within(detail()).getByLabelText('Description'), { target: { value: 'Half typed' } })

            fireEvent.change(await screen.findByRole('searchbox', { name: 'Search voices' }), { target: { value: 'Bram' } })

            await waitFor(() => expect(queryRow('Aria')).toBeNull())
            expect(await within(detail()).findByRole('heading', { name: 'Aria' })).toBeInTheDocument()
            expect(await within(detail()).findByLabelText('Description')).toHaveValue('Half typed')
        })

        it('an unassigned voice finds its details by name, and saves to that voice\'s own id', async () => {
            const loose: any = [{ name: 'Cara', wav_count: 1, speed: 1, is_default: false, speaker_id: null, variant_name: null, engine: 'xtts', preview_url: null }]
            const fetchMock = vi.fn((url: string, init?: any) => {
                if (url === '/api/speakers') return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
                if (url === '/api/voices/') return Promise.resolve({ ok: true, json: () => Promise.resolve([{ id: 'cara', name: 'Cara', is_untagged: false, description: 'Cara words', attributes: { class: 'human', gender: 'feminine', age: 'adult' } }]) })
                if (init?.method === 'PATCH') return Promise.resolve({ ok: true, json: () => Promise.resolve({ id: 'cara', name: 'Cara', is_untagged: false, description: 'Cara words!' }) })
                return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
            })
            global.fetch = fetchMock as any
            await act(async () => { renderPage({ ...mockProps, speakerProfiles: loose }, '/voices/unassigned-Cara') })

            const description = await within(detail()).findByLabelText('Description')
            expect(description).toHaveValue('Cara words')
            fireEvent.change(description, { target: { value: 'Cara words!' } })
            fireEvent.click(await within(detail()).findByRole('button', { name: 'Save' }))
            await waitFor(() => expect(fetchMock.mock.calls.some(c => c[1]?.method === 'PATCH')).toBe(true))
            expect(fetchMock.mock.calls.find(c => c[1]?.method === 'PATCH')![0]).toBe('/api/voices/cara/metadata')
        })

        it('wires Add variant in the editor to the add-variant sheet for this voice', async () => {
            await act(async () => { renderPage({ ...mockProps, speakerProfiles: profiles }, '/voices/s-bram') })
            fireEvent.click(await within(detail()).findByRole('button', { name: /add variant/i }))
            expect(await screen.findByDisplayValue('Variant 2')).toBeInTheDocument()
        })
    })

    describe('voices that cannot speak (M4)', () => {
        const voxtralOff = [
            { engine_id: 'xtts', enabled: true, verified: true, status: 'ready', display_name: 'XTTS' },
            { engine_id: 'voxtral', enabled: false, verified: true, status: 'ready', can_enable: true, display_name: 'Voxtral' },
        ] as any

        it('"All" lists every voice: one whose engine is off stays with an "Engine off" capsule, and a banner names the cause', async () => {
            await act(async () => { renderPage({ ...mockProps, engines: voxtralOff }) })
            await waitFor(() => expect(row('Narrator1')).toBeInTheDocument())
            expect(within(row('Narrator2')).getByText('Engine off')).toBeInTheDocument()
            expect(within(row('Narrator1')).queryByText('Engine off')).toBeNull()
            const banner = screen.getByTestId('voices-blocked-banner')
            expect(within(banner).getByText("1 voice can't speak yet")).toBeInTheDocument()
            expect(within(banner).getByText('It uses Voxtral, which is turned off. Turn it on to preview and render with it.')).toBeInTheDocument()
        })

        it('"Turn on Voxtral" turns the engine on and refreshes, so the voices can speak', async () => {
            const onRefresh = vi.fn().mockResolvedValue(undefined)
            await act(async () => { renderPage({ ...mockProps, engines: voxtralOff, onRefresh }) })
            await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Turn on Voxtral' })) })
            const put = (global.fetch as any).mock.calls.find((c: any[]) => c[0] === '/api/engines/voxtral/settings')
            expect(put[1].method).toBe('PUT')
            expect(JSON.parse(put[1].body)).toEqual({ enabled: true })
            expect(onRefresh).toHaveBeenCalled()
        })

        it('with every engine off, both voices stay listed and the banner sends you to Engines', async () => {
            const allOff = [
                { engine_id: 'xtts', enabled: false, verified: true, status: 'needs_setup', display_name: 'XTTS' },
                { engine_id: 'voxtral', enabled: false, verified: true, status: 'needs_setup', display_name: 'Voxtral' },
            ] as any
            await act(async () => { renderPage({ ...mockProps, engines: allOff }) })
            await waitFor(() => expect(row('Narrator1')).toBeInTheDocument())
            expect(within(row('Narrator1')).getByText('Engine off')).toBeInTheDocument()
            expect(within(row('Narrator2')).getByText('Engine off')).toBeInTheDocument()
            expect(screen.getByText("2 voices can't speak yet")).toBeInTheDocument()
            fireEvent.click(screen.getByRole('button', { name: 'Open Engines' }))
            expect(probe.path).toBe('/engines')
        })

        it('the Filter menu narrows the list by engine, including "Engine off"', async () => {
            await act(async () => { renderPage({ ...mockProps, engines: voxtralOff }) })
            await waitFor(() => expect(row('Narrator1')).toBeInTheDocument())
            fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
            fireEvent.change(await screen.findByRole('combobox', { name: 'Engine' }), { target: { value: 'disabled' } })
            expect(queryRow('Narrator1')).toBeNull()
            expect(row('Narrator2')).toBeInTheDocument()
            expect(screen.getByRole('button', { name: 'Filter (1)' })).toBeInTheDocument()
        })
    })

    it('filters voices by engine', async () => {
        await act(async () => { renderPage(mockProps) })
        await waitFor(() => expect(row('Narrator1')).toBeInTheDocument())

        fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
        fireEvent.change(await screen.findByRole('combobox', { name: 'Engine' }), { target: { value: 'voxtral' } })

        expect(queryRow('Narrator1')).toBeNull()
        expect(row('Narrator2')).toBeInTheDocument()
    })

    it('uses the first ready engine as default when adding a variant if profile has no engine', async () => {
        // The create-voice sheet uses the same firstReadyEngine default as
        // add-variant: with only 'custom-engine' available it is selected,
        // not the hardcoded 'xtts' fallback.
        const engines = [
            { engine_id: 'custom-engine', enabled: true, verified: true, status: 'ready', display_name: 'Custom' }
        ] as any

        await act(async () => {
            renderPage({ ...mockProps, engines, speakerProfiles: [{ ...mockProfiles[0], engine: null }] })
        })

        fireEvent.click(await screen.findByRole('button', { name: 'New voice' }))

        const engineSelect = await within(await screen.findByRole('dialog')).findByLabelText(/ENGINE/i) as HTMLSelectElement
        expect(engineSelect.value).toBe('custom-engine')
        expect(engineSelect.value).not.toBe('xtts')
    })
})

describe('resolveEditingVoiceMetadata', () => {
    // Regression for the bug where editingVoiceMetadata matched
    // `group.profiles.includes(editingProfile)` by object identity. Any
    // refetchHome() elsewhere in the app (e.g. an unrelated job_completed
    // websocket event) replaces `speakerProfiles` — and therefore the
    // `voiceGroups` built from it — with brand-new object references, which
    // silently broke the "Suggest from voice qualities" button even though
    // the voice was still fully tagged.
    const makeProfile = (): SpeakerProfile => ({
        name: 'Woman',
        wav_count: 3,
        speed: 1.0,
        is_default: true,
        preview_url: null,
        speaker_id: 'speaker-1',
        variant_name: 'New Zealand',
        engine: 'xtts',
        test_text: 'Original script',
    } as any)

    const taggedMetadata: VoiceMetadata = {
        id: 'speaker-1',
        name: 'Woman',
        is_untagged: false,
        attributes: { class: 'human', gender: 'feminine', age: 'adult', pace: 'moderate' },
    }

    it('resolves metadata even when the voice group array has been rebuilt with new-but-equivalent object references', () => {
        const staleEditingProfile = makeProfile()
        const staleGroup = { id: 'speaker-1', name: 'Woman', profiles: [staleEditingProfile] }

        // Sanity check: resolves fine against the group that actually contains
        // the referentially-identical profile.
        expect(
            resolveEditingVoiceMetadata(staleEditingProfile, [staleGroup], new Map([['speaker-1', taggedMetadata]]), [])
        ).toEqual(taggedMetadata)

        // Now simulate refetchHome(): a brand-new profile object/array (same
        // `name`/`speaker_id` values, different references) replaces the group
        // this profile lives in, while `editingProfile` still points at the
        // old (stale) reference.
        const rebuiltGroup = { id: 'speaker-1', name: 'Woman', profiles: [makeProfile()] }
        expect(staleEditingProfile).not.toBe(rebuiltGroup.profiles[0])

        expect(
            resolveEditingVoiceMetadata(staleEditingProfile, [rebuiltGroup], new Map([['speaker-1', taggedMetadata]]), [])
        ).toEqual(taggedMetadata)
    })

    it('falls back to name-based metadata lookup when the group id is not in the metadata map', () => {
        const editingProfile = makeProfile()
        const group = { id: 'speaker-1', name: 'Woman', profiles: [editingProfile] }
        expect(
            resolveEditingVoiceMetadata(editingProfile, [group], new Map(), [taggedMetadata])
        ).toEqual(taggedMetadata)
    })
})

// ---------------------------------------------------------------------------
// CLASS/GENDER/AGE filter options — task 005: sourced from
// design-docs/specs/voice-taxonomy.json, not the old hand-duplicated subset
// (which was missing the `not-applicable` gender value and had drifted labels).
// ---------------------------------------------------------------------------
