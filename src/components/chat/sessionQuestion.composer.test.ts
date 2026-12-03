import { describe, expect, it } from 'vitest'
import type { ChatMessage, ContentBlock } from '@/types'
import { historyEventsToMessages } from '@/utils/chatAssembly'
import { currentQuestion, questionAwaitsPerson } from './sessionQuestion'

const question = (id: string, extra: Record<string, unknown> = {}): ContentBlock => ({
  id: `block-${id}`, type: 'ask_user_question', content: '',
  metadata: { tool_call_id: id, questions: [{ question: `Question ${id}?`, options: [{ label: 'Yes' }], multiSelect: false }], ...extra },
})
const message = (blocks: ContentBlock[], role: 'assistant' | 'user' = 'assistant'): ChatMessage => ({
  id: 'm', role, blocks, timestamp: new Date(0),
})

describe('the question owned by the composer', () => {
  it('selects a native question from complete history and deduplicated tool/control events', () => {
    const questions = [{ question: 'Which disk?', header: 'Disk', multiSelect: false, options: [{ label: 'sda' }] }]
    const messages = historyEventsToMessages([
      { type: 'user_message', content: 'Prepare the disks', created_at: 1_790_000_000 },
      { type: 'assistant_text', content: 'One choice remains.', created_at: 1_790_000_001 },
      { type: 'tool_use', id: 'disk-question', tool: 'AskUserQuestion', input: { questions }, created_at: 1_790_000_002 },
      { type: 'ask_user_question', tool_call_id: 'disk-question', questions, created_at: 1_790_000_003 },
    ])
    expect(messages.flatMap((m) => m.blocks).filter((b) => b.type === 'ask_user_question')).toHaveLength(1)
    expect(currentQuestion(messages)).toMatchObject({ requestId: 'disk-question', questions })
  })

  it('takes the latest question, never an older unanswered question', () => {
    expect(currentQuestion([message([question('old'), question('current')])])?.requestId).toBe('current')
  })

  it('does not resurrect the previous question once the newest was answered', () => {
    expect(currentQuestion([message([question('old'), question('current', { submitted: true })])])).toBeNull()
  })

  it('does not cross a newer user message', () => {
    expect(currentQuestion([message([question('old')]), message([{ id: 'text', type: 'text', content: 'new turn' }], 'user')])).toBeNull()
  })

  it.each(['session_closed', 'result_error', 'result_max_turns'] as const)('does not cross a %s boundary', (type) => {
    expect(currentQuestion([message([question('old'), { id: 'end', type, content: '' }])])).toBeNull()
  })

  it('can select a newer question after a closed segment', () => {
    expect(currentQuestion([message([question('old'), { id: 'end', type: 'session_closed', content: '' }]), message([question('new')])])?.requestId).toBe('new')
  })

  it('does not mistake a tool receipt or isStreaming=false for an answer', () => {
    expect(currentQuestion([message([question('current'), { id: 'receipt', type: 'tool_result', content: 'received' }])])?.requestId).toBe('current')
  })

  it('accepts a free-form question without options and normalizes its shape', () => {
    expect(currentQuestion([message([question('free', { questions: [{ question: 'Tell me more' }] })])])?.questions).toEqual([
      { question: 'Tell me more', options: [], multiSelect: false },
    ])
  })

  it.each([[], [{ question: 3 }], [{ question: 'Bad options', options: 'not an array' }], [{ question: 'Bad option', options: [{ label: 4 }] }]])('does not fall back to an old question after malformed latest metadata %#', (questions) => {
    expect(currentQuestion([message([question('old'), question('malformed', { questions })])])).toBeNull()
  })

  it('uses the block id only when no tool call id was supplied', () => {
    expect(currentQuestion([message([question('fallback', { tool_call_id: undefined })])])?.requestId).toBe('block-fallback')
  })

  it('requires a valid identifier', () => {
    const invalid = { ...question('invalid', { tool_call_id: '' }), id: '' }
    expect(currentQuestion([message([invalid])])).toBeNull()
  })

  it('a stale positive reason is not actionable on a non-live session', () => {
    expect(questionAwaitsPerson({ live: false, streaming: false, pending_permissions: 0, monitors: 0, bash_tasks: 0, state: 'waiting_on_person', state_reason: { rule: 'question_open' } })).toBe(false)
  })
})
