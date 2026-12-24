import { describe, expect, it } from 'vitest'
import { activeTranslator } from '@/i18n'
import { readModelEfforts } from '@/types/effort'
import { normalizeProviderModel } from '@/services/providers'
import { EFFORT_BY_AUTO, EFFORT_BY_USER, EFFORT_CLAMPED, EFFORT_UNKNOWN_REASON } from './__fixtures__/effortFrames'
import { historyEventsToMessages } from './chatAssembly'
import { messageBodyToMarkdown } from './chatExport'
import { effortChangedText, effortShort, effortSummary, hasNoEffortSetting, offeredEfforts, type EffortState } from './effort'

const { t } = activeTranslator()
const state = (s: Partial<EffortState>): EffortState => ({ choice: null, applied: null, awaiting: false, modelDefault: null, ...s })

describe('levels offered', () => {
  it('offers what the model announces, in order, and no manual level when it says nothing', () => {
    expect(offeredEfforts([{ supported: ['low', 'max'] }])).toEqual(['low', 'max'])
    expect(offeredEfforts([{}])).toEqual([])
    expect(offeredEfforts([])).toEqual([])
  })

  it('offers only what every ticked model has', () => {
    expect(offeredEfforts([{ supported: ['low', 'medium', 'high', 'max'] }, { supported: ['medium', 'high', 'xhigh'] }])).toEqual(['medium', 'high'])
    expect(offeredEfforts([{ supported: ['high', 'max'] }, {}])).toEqual([])
    expect(offeredEfforts([{ supported: ['max'] }, { supported: [] }])).toEqual([])
  })

  it('tells "no setting" ([]) from "not said" (absent)', () => {
    expect(hasNoEffortSetting([{ supported: [] }])).toBe(true)
    expect(hasNoEffortSetting([{}])).toBe(false)
    expect(hasNoEffortSetting([])).toBe(false)
  })

  it('reads the wire: unknown levels dropped, null and absent are "not said", both spellings', () => {
    expect(readModelEfforts({ supported_efforts: ['max', 'ultra', 'low'], default_effort: 'high' })).toEqual({ supported: ['low', 'max'], default: 'high' })
    expect(readModelEfforts({ supportedEfforts: [] })).toEqual({ supported: [] })
    expect(readModelEfforts({ supported_efforts: null, default_effort: 'ultra' })).toEqual({})
    expect(normalizeProviderModel({ id: 'm', supported_efforts: [], default_effort: 'low' })).toEqual({ id: 'm', supported_efforts: [], default_effort: 'low' })
    expect(normalizeProviderModel({ id: 'm' })).toEqual({ id: 'm' })
  })
})

describe('effortSummary', () => {
  it.each<[string, Partial<EffortState>]>([
    ['high', { choice: 'high' }],
    ['high', { choice: 'high', applied: 'high' }],
    ['auto effort', { choice: 'auto' }],
    ['auto (high)', { choice: 'auto', applied: 'high' }],
    ['default effort', {}],
    ['default (medium)', { modelDefault: 'medium' }],
    ['default (high)', { applied: 'high', modelDefault: 'medium' }],
    // The level the engine runs is not the one chosen: both are said.
    ['high (you chose max)', { choice: 'max', applied: 'high' }],
    // Just chosen, no turn has run yet: that is not a disagreement.
    ['high (next: max)', { choice: 'max', applied: 'high', awaiting: true }],
    ['high (next: default)', { applied: 'high', awaiting: true }],
  ])('%s', (text, s) => {
    expect(effortSummary(t, state(s))).toBe(text)
  })
})

it('effortShort: the level in use, for a phone', () => {
  expect(effortShort(t, state({ choice: 'max', applied: 'high' }))).toBe('high')
  expect(effortShort(t, state({ choice: 'max' }))).toBe('max')
  expect(effortShort(t, state({ choice: 'max', unconfirmed: true }))).toBe('max ?')
  expect(effortShort(t, state({ choice: 'auto' }))).toBe('auto')
  expect(effortShort(t, state({ choice: 'auto', applied: 'high' }))).toBe('auto (high)')
  expect(effortShort(t, state({ modelDefault: 'medium' }))).toBe('medium')
  expect(effortShort(t, state({}))).toBe('default')
})

describe('effort_changed in the thread', () => {
  const line = (event: object) => {
    const { level, details } = effortChangedText(t, event)
    return [level, ...details].join(' · ')
  }

  it('says the level, who asked and why; an unknown code is never shown', () => {
    expect(line(EFFORT_BY_USER)).toBe('max · your choice')
    expect(line(EFFORT_BY_AUTO)).toBe('high · chosen by Auto · difficult work')
    expect(line(EFFORT_CLAMPED)).toBe('high · your choice · extra high was asked · this model does not offer the level asked')
    expect(line(EFFORT_UNKNOWN_REASON)).toBe('low · chosen by Auto')
    expect(line({ effort: null, requested: null, source: 'default', reason: null })).toBe('default')
    expect(line({ effort: null, requested: 'max', source: 'user', reason: null })).toBe('not known · your choice · max was asked')
    expect(line({ effort: 'toString', source: 'martian', reason: 4 })).toBe('not known')
  })

  it('is one block of the reloaded history, and one line of the export', () => {
    const messages = historyEventsToMessages([{ ...EFFORT_CLAMPED, created_at: 1 }] as never[])
    const blocks = messages.flatMap((m) => m.blocks)
    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toMatchObject({ type: 'effort_changed', metadata: { effort: 'high', requested: 'xhigh', source: 'user', reason: 'not_supported' } })
    expect(messageBodyToMarkdown(messages[0])).toBe('> *Effort: high · your choice · extra high was asked · this model does not offer the level asked*')
  })
})
