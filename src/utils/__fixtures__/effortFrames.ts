import type { EffortChangedEvent } from '@/types/effort'

/** Frames of the shared effort contract (decision 43c3cc9e): the backend did not emit them yet when they were written. */
export const EFFORT_BY_USER: EffortChangedEvent = { type: 'effort_changed', effort: 'max', requested: 'max', source: 'user', reason: null }
export const EFFORT_BY_AUTO: EffortChangedEvent = { type: 'effort_changed', effort: 'high', requested: 'high', source: 'auto', reason: 'segment_complex' }
export const EFFORT_CLAMPED: EffortChangedEvent = { type: 'effort_changed', effort: 'high', requested: 'xhigh', source: 'user', reason: 'not_supported' }
export const EFFORT_UNKNOWN_REASON: EffortChangedEvent = { type: 'effort_changed', effort: 'low', requested: 'low', source: 'auto', reason: 'brand_new_code' }
