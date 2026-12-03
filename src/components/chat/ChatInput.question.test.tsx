import '@testing-library/jest-dom/vitest'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Provider, createStore } from 'jotai'
import {
  chatAttachmentDeferredSendAtom, chatAttachmentsAtom, chatDraftInputAtom,
  chatRefLabelsAtom, chatServerFeaturesAtom, chatSessionIdAtom,
} from '@/atoms'
import { documentsApi } from '@/services/documents'
import { ChatInput } from './ChatInput'
import { historyEventsToMessages } from '@/utils/chatAssembly'
import { currentQuestion } from './sessionQuestion'
import type { ComposerQuestion } from './questionResponse'
import type { DocumentDetail } from '@/types'

const device = vi.hoisted(() => ({ mobile: false }))
vi.mock('@/hooks', () => ({ useIsMobile: () => device.mobile }))
vi.mock('@/services/chat', () => ({ chatApi: { getPermissionConfig: () => new Promise(() => {}) } }))
vi.mock('@/services/documents', () => ({ documentsApi: { upload: vi.fn() } }))

const QUESTION: ComposerQuestion = {
  blockId: 'block-1', requestId: 'request-1',
  questions: [{ question: 'Which approach?', header: 'Approach', multiSelect: false, options: [{ label: 'Alpha' }, { label: 'Beta' }] }],
}
const readyFile = { localId: 'local-1', filename: 'draft.pdf', sizeBytes: 3, mimeType: 'application/pdf', status: 'ready' as const, documentId: 'doc-1' }
const textarea = () => document.querySelector('textarea[data-chat-composer]') as HTMLTextAreaElement
const type = (text: string) => fireEvent.change(textarea(), { target: { value: text } })
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Submit' }))

function mount(initial: ComposerQuestion | null = QUESTION, streaming = true, existingStore?: ReturnType<typeof createStore>) {
  const store = existingStore ?? createStore()
  if (!existingStore) {
    store.set(chatSessionIdAtom, 's1')
    store.set(chatDraftInputAtom, 'ordinary draft')
  }
  const onSend = vi.fn()
  const onQueue = vi.fn()
  const onInterrupt = vi.fn()
  const onRespondInput = vi.fn().mockReturnValue(true)
  const ui = (question: ComposerQuestion | null, sessionId = 's1', prefill?: { text: string }) => (
    <Provider store={store}>
      <ChatInput sessionId={sessionId} question={question} onRespondInput={onRespondInput}
        onSend={onSend} onQueue={onQueue} onQueueOp={() => {}} onInterrupt={onInterrupt}
        isStreaming={streaming} prefill={prefill} />
    </Provider>
  )
  const view = render(ui(initial))
  return { ...view, store, onSend, onQueue, onInterrupt, onRespondInput,
    show: (question: ComposerQuestion | null, sessionId = 's1', prefill?: { text: string }) => {
      act(() => store.set(chatSessionIdAtom, sessionId))
      view.rerender(ui(question, sessionId, prefill))
    },
  }
}

beforeEach(() => {
  localStorage.clear()
  device.mobile = false
  vi.mocked(documentsApi.upload).mockReset().mockImplementation(() => new Promise(() => {}))
})

describe('ChatInput — answer in the main composer', () => {
  it('uses the single existing textarea and sends a choice alone through respondInput, never message or queue', () => {
    const { store, onRespondInput, onSend, onQueue, onInterrupt } = mount()
    expect(document.querySelectorAll('textarea')).toHaveLength(1)
    expect(textarea().value).toBe('')
    expect(textarea().placeholder).toBe('Or type your answer...')
    expect(textarea().parentElement?.contains(screen.getByRole('group', { name: /Which approach/ }))).toBe(true)
    expect(screen.getByRole('button', { name: 'Submit' })).toHaveProperty('disabled', true)
    fireEvent.click(screen.getByText('Alpha'))
    submit()
    submit()
    fireEvent.keyDown(textarea(), { key: 'Enter', ctrlKey: true })
    expect(onRespondInput).toHaveBeenCalledExactlyOnceWith('request-1', 'Alpha')
    expect(store.get(chatDraftInputAtom)).toBe('ordinary draft')
    expect(onSend).not.toHaveBeenCalled()
    expect(onQueue).not.toHaveBeenCalled()
    expect(onInterrupt).not.toHaveBeenCalled()
  })

  it('keeps focus in the textarea and describes an arriving question without announcing each selection', () => {
    const { show } = mount(null)
    const field = textarea()
    const idleRegion = field.parentElement?.querySelector('p[aria-live="polite"][aria-atomic="true"]')
    expect(idleRegion).toBeTruthy()
    expect(idleRegion).toBeEmptyDOMElement()
    expect(idleRegion).not.toHaveAttribute('role', 'status')
    act(() => field.focus())
    show(QUESTION)
    expect(textarea()).toBe(field)
    expect(field).toHaveFocus()
    const descriptionIds = field.getAttribute('aria-describedby')?.split(/\s+/) ?? []
    const prompt = descriptionIds.map((id) => document.getElementById(id)).find((el) => el?.getAttribute('role') === 'status')
    expect(prompt).toBe(idleRegion)
    expect(prompt).toHaveAttribute('role', 'status')
    expect(prompt).toHaveAttribute('aria-live', 'polite')
    expect(prompt).toHaveAttribute('aria-atomic', 'true')
    expect(prompt?.textContent).toContain('Which approach?')
    const announcement = prompt?.textContent
    fireEvent.click(screen.getByText('Alpha'))
    expect(prompt?.textContent).toBe(announcement)
    show(null)
    expect(idleRegion).toBeEmptyDOMElement()
    expect(idleRegion).not.toHaveAttribute('role', 'status')
    expect(idleRegion).toHaveAttribute('aria-live', 'polite')
    expect(field.parentElement?.contains(idleRegion ?? null)).toBe(true)
  })

  it('takes dictated/free text from the same textarea and restores the ordinary draft afterwards', () => {
    const { store, show, onRespondInput, onSend, onQueue } = mount(null)
    const originalField = textarea()
    show(QUESTION)
    expect(textarea()).toBe(originalField)
    type('  My own answer\nwith detail  ')
    submit()
    expect(onRespondInput).toHaveBeenCalledWith('request-1', 'My own answer\nwith detail')
    expect(store.get(chatDraftInputAtom)).toBe('ordinary draft')
    show(null)
    expect(textarea()).toBe(originalField)
    expect(textarea().value).toBe('ordinary draft')
    expect(onSend).not.toHaveBeenCalled()
    expect(onQueue).not.toHaveBeenCalled()
  })

  it('formats multiple selected answers and additional text without using the ordinary message path', () => {
    const { onRespondInput } = mount({ ...QUESTION, questions: [QUESTION.questions[0], {
      question: 'Which extras?', header: 'Extras', multiSelect: true, options: [{ label: 'Logs' }, { label: 'Metrics' }],
    }] })
    fireEvent.click(screen.getByText('Beta'))
    fireEvent.click(screen.getByText('Logs'))
    fireEvent.click(screen.getByText('Metrics'))
    type('Please keep it small')
    submit()
    expect(onRespondInput).toHaveBeenCalledWith('request-1', 'Approach: Beta\nExtras: Logs, Metrics\nPlease keep it small')
  })

  it('keeps choices and free text after a failed response, allowing a retry', () => {
    const { onRespondInput } = mount()
    onRespondInput.mockReturnValueOnce(false)
    fireEvent.click(screen.getByText('Alpha'))
    type('Some detail')
    submit()
    expect(screen.getByRole('alert').textContent).toMatch(/not sent/i)
    expect(textarea().value).toBe('Some detail')
    expect(screen.getByRole('button', { name: 'Submit' })).toHaveProperty('disabled', false)
    submit()
    expect(onRespondInput).toHaveBeenCalledTimes(2)
    expect(onRespondInput).toHaveBeenLastCalledWith('request-1', 'Alpha\nSome detail')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('does not reuse answers for a different question or conversation', () => {
    const { show, onRespondInput } = mount()
    fireEvent.click(screen.getByText('Alpha'))
    type('First answer')
    show({ ...QUESTION, blockId: 'block-2', requestId: 'request-2' })
    expect(textarea().value).toBe('')
    expect(screen.getByRole('button', { name: 'Submit' })).toHaveProperty('disabled', true)
    type('Second answer')
    show({ ...QUESTION, blockId: 'block-2', requestId: 'request-2' }, 's2')
    expect(textarea().value).toBe('')
    expect(screen.getByRole('button', { name: 'Submit' })).toHaveProperty('disabled', true)
    expect(onRespondInput).not.toHaveBeenCalled()
  })

  it('restores text and choices on a round trip without leaking between conversations', () => {
    const { show, onRespondInput } = mount()
    fireEvent.click(screen.getByText('Alpha'))
    type('Answer belonging to s1')
    // Identical block/request ids in another conversation must still be separate.
    show(QUESTION, 's2')
    expect(textarea().value).toBe('')
    expect(screen.getByRole('radio', { name: 'Alpha' })).not.toBeChecked()
    fireEvent.click(screen.getByText('Beta'))
    type('Answer belonging to s2')
    show(QUESTION, 's1')
    expect(textarea().value).toBe('Answer belonging to s1')
    expect(screen.getByRole('radio', { name: 'Alpha' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Beta' })).not.toBeChecked()
    show(QUESTION, 's2')
    expect(textarea().value).toBe('Answer belonging to s2')
    expect(screen.getByRole('radio', { name: 'Beta' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Alpha' })).not.toBeChecked()
    expect(onRespondInput).not.toHaveBeenCalled()
  })

  it('remembers every delivered answer after answering another question and returning', () => {
    const { show, onRespondInput } = mount()
    fireEvent.click(screen.getByText('Alpha'))
    type('First delivered answer')
    submit()
    const second = { ...QUESTION, blockId: 'block-2', requestId: 'request-2' }
    show(second, 's2')
    fireEvent.click(screen.getByText('Beta'))
    type('Second delivered answer')
    submit()
    show(QUESTION, 's1')
    expect(textarea().value).toBe('First delivered answer')
    expect(screen.getByRole('radio', { name: 'Alpha' })).toBeChecked()
    expect(screen.getByRole('button', { name: 'Submit' })).toBeDisabled()
    submit()
    fireEvent.keyDown(textarea(), { key: 'Enter', ctrlKey: true })
    show(second, 's2')
    expect(textarea().value).toBe('Second delivered answer')
    expect(screen.getByRole('button', { name: 'Submit' })).toBeDisabled()
    submit()
    expect(onRespondInput.mock.calls).toEqual([
      ['request-1', 'Alpha\nFirst delivered answer'],
      ['request-2', 'Beta\nSecond delivered answer'],
    ])
  })

  it('isolates a changed request id within the same block and restores each response', () => {
    const { show, onRespondInput } = mount()
    fireEvent.click(screen.getByText('Alpha'))
    type('Original request answer')
    const replacement = { ...QUESTION, requestId: 'replacement-request' }
    show(replacement)
    expect(textarea().value).toBe('')
    expect(screen.getByRole('radio', { name: 'Alpha' })).not.toBeChecked()
    fireEvent.click(screen.getByText('Beta'))
    type('Replacement answer')
    submit()
    show(QUESTION)
    expect(textarea().value).toBe('Original request answer')
    expect(screen.getByRole('radio', { name: 'Alpha' })).toBeChecked()
    expect(screen.getByRole('button', { name: 'Submit' })).not.toBeDisabled()
    submit()
    show(replacement)
    expect(textarea().value).toBe('Replacement answer')
    expect(screen.getByRole('button', { name: 'Submit' })).toBeDisabled()
    fireEvent.keyDown(textarea(), { key: 'Enter' })
    expect(onRespondInput.mock.calls).toEqual([
      ['replacement-request', 'Beta\nReplacement answer'],
      ['request-1', 'Alpha\nOriginal request answer'],
    ])
  })

  it('preserves partial answers across composer remounts in the same store, but not a fresh store', () => {
    const first = mount()
    act(() => first.store.set(chatDraftInputAtom, 'Ordinary draft untouched'))
    fireEvent.click(screen.getByText('Alpha'))
    type('Partial answer survives layout changes')
    first.unmount()
    const remounted = mount(QUESTION, true, first.store)
    expect(textarea().value).toBe('Partial answer survives layout changes')
    expect(screen.getByRole('radio', { name: 'Alpha' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Beta' })).not.toBeChecked()
    expect(remounted.store.get(chatDraftInputAtom)).toBe('Ordinary draft untouched')
    remounted.unmount()
    mount()
    expect(textarea().value).toBe('')
    expect(screen.getByRole('radio', { name: 'Alpha' })).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Submit' })).toBeDisabled()
  })

  it('retains the delivered latch across remounts without blocking a different store', () => {
    const first = mount()
    fireEvent.click(screen.getByText('Alpha'))
    type('Already delivered')
    submit()
    expect(first.onRespondInput).toHaveBeenCalledExactlyOnceWith('request-1', 'Alpha\nAlready delivered')
    first.unmount()
    const remounted = mount(QUESTION, true, first.store)
    expect(textarea().value).toBe('Already delivered')
    expect(screen.getByRole('button', { name: 'Submit' })).toBeDisabled()
    submit()
    fireEvent.keyDown(textarea(), { key: 'Enter', ctrlKey: true })
    expect(remounted.onRespondInput).not.toHaveBeenCalled()
    remounted.unmount()
    const fresh = mount()
    fireEvent.click(screen.getByText('Beta'))
    type('Another store owns its answer')
    submit()
    expect(fresh.onRespondInput).toHaveBeenCalledExactlyOnceWith('request-1', 'Beta\nAnother store owns its answer')
  })

  const replayQuestion = () => currentQuestion(historyEventsToMessages([{
    type: 'ask_user_question', tool_call_id: 'request-1', questions: QUESTION.questions, created_at: 1_790_000_001,
  }]))!

  it('restores a partial answer after history reconstructs the same request with a new block id', () => {
    const first = replayQuestion()
    const { show, onRespondInput } = mount(first)
    fireEvent.click(screen.getByText('Alpha'))
    type('Keep this answer across history replays')
    show({ ...QUESTION, requestId: 'other-request' }, 's2')
    fireEvent.click(screen.getByText('Beta'))
    type('Different conversation answer')
    const replayed = replayQuestion()
    expect(replayed.blockId).not.toBe(first.blockId)
    expect(replayed.requestId).toBe(first.requestId)
    show(replayed, 's1')
    expect(textarea().value).toBe('Keep this answer across history replays')
    expect(screen.getByRole('radio', { name: 'Alpha' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Beta' })).not.toBeChecked()
    expect(onRespondInput).not.toHaveBeenCalled()
  })

  it('does not resend a delivered answer when history gives its request a new block id', () => {
    const first = replayQuestion()
    const { show, onRespondInput } = mount(first)
    fireEvent.click(screen.getByText('Alpha'))
    type('Delivered before navigating away')
    submit()
    show({ ...QUESTION, requestId: 'other-request' }, 's2')
    type('Another answer')
    const replayed = replayQuestion()
    expect(replayed.blockId).not.toBe(first.blockId)
    expect(replayed.requestId).toBe(first.requestId)
    show(replayed, 's1')
    expect(textarea().value).toBe('Delivered before navigating away')
    expect(screen.getByRole('radio', { name: 'Alpha' })).toBeChecked()
    expect(screen.getByRole('button', { name: 'Submit' })).toBeDisabled()
    submit()
    fireEvent.keyDown(textarea(), { key: 'Enter', ctrlKey: true })
    expect(onRespondInput).toHaveBeenCalledExactlyOnceWith('request-1', 'Alpha\nDelivered before navigating away')
  })

  it('keeps external prefills in the ordinary draft, not in the question answer', () => {
    const { store, show } = mount()
    type('Answer in progress')
    show(QUESTION, 's1', { text: 'External ordinary draft' })
    expect(textarea().value).toBe('Answer in progress')
    expect(store.get(chatDraftInputAtom)).toBe('External ordinary draft')
    show(null)
    expect(textarea().value).toBe('External ordinary draft')
  })

  it.each([{ key: 'Enter' }, { key: 'Enter', metaKey: true }, { key: 'Enter', ctrlKey: true }])('desktop $key responds without enqueueing or interrupting', (key) => {
    const { onRespondInput, onSend, onQueue, onInterrupt } = mount()
    type('Answer')
    fireEvent.keyDown(textarea(), key)
    expect(onRespondInput).toHaveBeenCalledWith('request-1', 'Answer')
    expect(onSend).not.toHaveBeenCalled()
    expect(onQueue).not.toHaveBeenCalled()
    expect(onInterrupt).not.toHaveBeenCalled()
  })

  it('leaves Shift+Enter and IME confirmation to the textarea', () => {
    const { onRespondInput } = mount()
    type('Answer')
    fireEvent.keyDown(textarea(), { key: 'Enter', shiftKey: true })
    fireEvent.keyDown(textarea(), { key: 'Enter', isComposing: true })
    fireEvent.keyDown(textarea(), { key: 'Enter', ctrlKey: true, keyCode: 229 })
    expect(onRespondInput).not.toHaveBeenCalled()
  })

  it('keeps mobile Return as a newline and uses the submit button', () => {
    device.mobile = true
    const { onRespondInput } = mount()
    type('Mobile answer')
    fireEvent.keyDown(textarea(), { key: 'Enter' })
    expect(onRespondInput).not.toHaveBeenCalled()
    expect(textarea().getAttribute('enterkeyhint')).toBe('enter')
    submit()
    expect(onRespondInput).toHaveBeenCalledWith('request-1', 'Mobile answer')
  })

  it('hides normal attachment/reference controls without changing the saved draft and files', () => {
    const { store, show } = mount(null)
    act(() => {
      store.set(chatServerFeaturesAtom, ['refs_v1'])
      store.set(chatAttachmentsAtom, [readyFile])
      store.set(chatRefLabelsAtom, { 'plan:00000000-0000-0000-0000-000000000001': { kind: 'plan', id: '00000000-0000-0000-0000-000000000001', label: 'Kept plan' } })
    })
    const refs = store.get(chatRefLabelsAtom)
    show(QUESTION)
    expect(screen.queryByRole('button', { name: 'Attach a file' })).toBeNull()
    expect(screen.queryByTestId('attachment-chip')).toBeNull()
    expect(screen.queryByRole('combobox')).toBeNull()
    type('#plain answer')
    expect(screen.queryByTestId('ref-picker')).toBeNull()
    expect(store.get(chatDraftInputAtom)).toBe('ordinary draft')
    expect(store.get(chatRefLabelsAtom)).toEqual(refs)
    expect(store.get(chatAttachmentsAtom)).toEqual([readyFile])
    show(null)
    expect(screen.getByTestId('attachment-chip')).toBeTruthy()
    expect(store.get(chatRefLabelsAtom)).toEqual(refs)
  })

  it('does not attach files pasted, picked or dropped while answering', () => {
    const { container, store } = mount()
    const file = new File(['draft'], 'draft.pdf', { type: 'application/pdf' })
    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [file] } })
    fireEvent.paste(textarea(), { clipboardData: { items: [{ kind: 'file', getAsFile: () => file }] } })
    fireEvent.drop(textarea(), { dataTransfer: { types: ['Files'], files: [file] } })
    expect(documentsApi.upload).not.toHaveBeenCalled()
    expect(store.get(chatAttachmentsAtom)).toEqual([])
  })

  it.each([false, true])('a pre-question upload cannot send the ordinary draft (question closed before completion: %s)', async (closeBeforeCompletion) => {
    let complete!: (doc: DocumentDetail) => void
    vi.mocked(documentsApi.upload).mockImplementationOnce(() => new Promise((resolve) => { complete = resolve }))
    const { container, store, show, onRespondInput, onSend, onQueue } = mount(null)
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File(['draft'], 'draft.pdf', { type: 'application/pdf' })] } })
    fireEvent.keyDown(textarea(), { key: 'Enter', metaKey: true })
    expect(store.get(chatAttachmentDeferredSendAtom)).toBe('direct')
    show(QUESTION)
    type('Answer without an attachment')
    submit()
    // An ordinary upload does not hold a question response.
    expect(onRespondInput).toHaveBeenCalledWith('request-1', 'Answer without an attachment')
    if (closeBeforeCompletion) show(null)
    await act(async () => complete({ id: 'uploaded', filename: 'draft.pdf', format: 'pdf', size_bytes: 5, sha256: 'a'.repeat(64), page_count: 1, chunk_count: 1, warnings: [] }))
    await waitFor(() => expect(store.get(chatAttachmentsAtom)[0]?.status).toBe('ready'))
    expect(onSend).not.toHaveBeenCalled()
    expect(onQueue).not.toHaveBeenCalled()
    show(null)
    expect(textarea().value).toBe('ordinary draft')
    expect(store.get(chatAttachmentsAtom)[0]?.documentId).toBe('uploaded')
    expect(store.get(chatAttachmentDeferredSendAtom)).toBe(false)
    expect(onSend).not.toHaveBeenCalled()
  })
})
