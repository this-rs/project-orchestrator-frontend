/**
 * IMAGES57ff — assertions against the real three UI surfaces, before a production fix.
 * These tests do not infer provider vision or open a session. The routing modes
 * are installed in the current-session atom, not used only as table labels.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { Provider, createStore } from 'jotai'
import {
  chatRoutingModeAtom,
  chatSessionCapabilitiesSnapshotAtom,
  chatSessionCapabilitiesAtom,
  chatSessionDeclaredFactsAtom,
  chatSessionEffectiveCapabilitiesStateAtom,
  chatSessionEngineAtom,
  chatSessionEngineFactsAtom,
  chatSessionIdAtom,
  chatSessionImagesCauseAtom,
  chatSessionImageDiagnosticAtom,
  chatSessionModelAtom,
  chatSessionProviderAtom,
  chatSessionRoutingAtom,
  providersAtom,
} from '@/atoms'
import { engineGaps } from '@/constants/engine'
import type { ProviderCapabilities } from '@/types/provider'
import { CapabilityGapsButton } from './CapabilityGapsButton'
import { ChatInput } from './ChatInput'
import { EngineBanner } from './EngineBanner'

vi.mock('@/hooks', () => ({ useIsMobile: () => false }))
vi.mock('@/services/chat', () => ({
  chatApi: { getPermissionConfig: () => Promise.resolve({ mode: 'default' }) },
}))
vi.mock('@/services/documents', () => ({
  documentsApi: { upload: vi.fn(() => new Promise(() => {})) },
}))

const { documentsApi } = await import('@/services/documents')
const upload = documentsApi.upload as unknown as ReturnType<typeof vi.fn>
const IMAGE = new File([new Uint8Array([1])], 'not-sent.png', { type: 'image/png' })
const SESSION = 'image-diagnostic-session'
const MODEL = 'model-with-explicit-image-evidence'
const MODEL_REFUSAL = 'This model does not accept images'
const UNKNOWN = 'Image support has not been established for this model/provider'

type Kind = 'codex' | 'acp'
type Mode = 'primary' | 'mixed' | 'full'
type Source = 'reported' | 'probed' | 'catalog'

function fixture(
  kind: Kind,
  source: Source,
  snapshot: Partial<ProviderCapabilities>,
  mode: Mode = 'primary',
  reasons?: string[],
) {
  const store = createStore()
  store.set(providersAtom, {
    providers: [{
      id: kind,
      kind,
      label: kind,
      health: { status: 'healthy' },
      default_model: MODEL,
      // The model layer must win over the instance, then an explicit snapshot
      // must win over BOTH. No fact here is borrowed from a picker profile.
      capabilities: { images: true, images_source: 'configured' },
      models: [{ id: MODEL, capabilities: { images: false, images_source: source } }],
    }],
    default: { provider: kind, model: MODEL, routed_by: 'default' },
  })
  store.set(chatSessionIdAtom, SESSION)
  store.set(chatSessionModelAtom, MODEL)
  store.set(chatSessionProviderAtom, { id: kind, kind })
  store.set(chatSessionCapabilitiesSnapshotAtom, snapshot)
  store.set(chatSessionEngineAtom, { engine: 'agent', degraded: ['images'] })
  store.set(chatSessionRoutingAtom, {
    routed_by: mode === 'primary' ? 'default' : 'auto',
    route_reason: null,
    routing_mode: mode,
    chosen: true,
    routing_pool: mode === 'mixed' ? [{ provider: kind, model: MODEL }] : null,
  })
  store.set(chatSessionEffectiveCapabilitiesStateAtom, {
    sessionId: SESSION,
    capabilities: {
      images: reasons
        ? { value: false, source: 'routing_pool', cause: 'pool_unavailable', via: [], unavailable_reasons: reasons }
        : { value: false, source: 'snapshot', cause: 'not_routed', via: [] },
    },
  })
  expect(store.get(chatRoutingModeAtom)).toBe(mode)
  return store
}

function showAllSurfaces(store: ReturnType<typeof createStore>) {
  const engine = store.get(chatSessionEngineFactsAtom)
  const declared = store.get(chatSessionDeclaredFactsAtom)
  const kind = store.get(chatSessionProviderAtom)?.kind
  const imageDiagnostic = store.get(chatSessionImageDiagnosticAtom)
  const items = engineGaps(engine.degraded, declared, kind, imageDiagnostic)
  const rendered = render(
    <Provider store={store}>
      <EngineBanner degraded={engine.degraded} declared={declared} kind={kind} imageDiagnostic={imageDiagnostic} />
      <CapabilityGapsButton items={items} onExpand={vi.fn()} />
      <ChatInput
        onSend={vi.fn()}
        onQueue={() => {}}
        onQueueOp={() => {}}
        onInterrupt={vi.fn()}
        isStreaming={false}
        sessionId={SESSION}
      />
    </Provider>,
  )
  fireEvent.click(screen.getByTestId('capability-gaps-button'))
  const fileInput = rendered.container.querySelector('input[type="file"]') as HTMLInputElement
  fireEvent.change(fileInput, { target: { files: [IMAGE] } })
  expect(upload).not.toHaveBeenCalled()
  return {
    refusal: screen.getByTestId('images-refused'),
    banner: screen.getByTestId('engine-banner'),
    popover: screen.getByTestId('capability-gaps-popover'),
  }
}

beforeEach(() => {
  upload.mockClear()
})

describe.each(['codex', 'acp'] as const)('%s — one image cause across actual UI surfaces', (kind) => {
  it.each(['reported', 'probed'] as const)(
    'G2: a partial snapshot preserves the %s MODEL evidence in banner, popover and composer',
    (source) => {
      const store = fixture(kind, source, { tools: true })
      expect(store.get(chatSessionImagesCauseAtom)).toBe('model')
      const { refusal, banner, popover } = showAllSurfaces(store)
      // The composer already names the model. The same literal assertion on
      // the banner discriminates its current snapshot-only adapter fallback.
      expect(refusal.textContent).toContain(MODEL_REFUSAL)
      expect(banner.textContent).toContain(MODEL_REFUSAL)
      expect(popover.textContent).toContain(MODEL_REFUSAL)
      for (const surface of [banner, popover]) {
        expect(surface.textContent).not.toContain('Images are not passed to this provider yet')
        expect(surface.textContent).not.toContain(UNKNOWN)
      }
    },
  )

  it('control: explicit false WITHOUT source stays unknown ahead of a probed catalogue', () => {
    const store = fixture(kind, 'probed', { images: false, tools: true })
    expect(store.get(chatSessionImagesCauseAtom)).toBe('unprobed')
    const { refusal, banner, popover } = showAllSurfaces(store)
    for (const surface of [refusal, banner, popover]) {
      expect(surface.textContent).toContain(UNKNOWN)
      expect(surface.textContent).not.toContain(MODEL_REFUSAL)
      expect(surface.textContent).not.toContain('Images are not passed to this provider yet')
    }
  })

  describe.each(['mixed', 'full'] as const)('%s — actual routing mode', (mode) => {
    it.each([
      ['quota_exhausted', 'Account quota exhausted'],
      ['window_unknown', 'Context window unknown'],
      ['not_allowed', 'Not allowed for this project'],
    ] as const)('G3: the SAME %s rejection survives all three surfaces', (code, label) => {
      // One real received code per fixture: never invent every possible cause
      // from the generic phrase about access/quota/context constraints.
      const store = fixture(kind, 'catalog', { images: false, images_source: 'catalog' }, mode, [code])
      expect(store.get(chatSessionImagesCauseAtom)).toBe('routing_unavailable')
      const { refusal, banner, popover } = showAllSurfaces(store)
      expect(refusal.textContent).toContain(label)
      expect(banner.textContent).toContain(label)
      expect(popover.textContent).toContain(label)
      for (const surface of [refusal, banner, popover]) {
        expect(surface.textContent).not.toContain(MODEL_REFUSAL)
        expect(surface.textContent).not.toContain('No model PO can route this conversation to accepts images')
      }
    })
  })
})


// Additional controls do not replace any of the eighteen baseline assertions.
describe.each(['codex', 'acp'] as const)('%s — diagnostic is not an attachment permission', (kind) => {
  it.each(['mixed', 'full'] as const)('%s: a negative pool never narrows an explicitly positive snapshot', (mode) => {
    const store = fixture(kind, 'probed', { images: true, images_source: 'reported' }, mode, ['quota_exhausted'])
    store.set(chatSessionEngineAtom, { engine: 'agent', degraded: [] })
    expect(store.get(chatSessionCapabilitiesAtom).images).toBe(true)
    expect(store.get(chatSessionImageDiagnosticAtom).evidence).toEqual({ images: true, images_source: 'reported' })
    expect(store.get(chatSessionImagesCauseAtom)).toBeNull()
    const rendered = render(
      <Provider store={store}>
        <EngineBanner
          degraded={store.get(chatSessionEngineFactsAtom).degraded}
          declared={store.get(chatSessionDeclaredFactsAtom)}
          kind={kind}
          imageDiagnostic={store.get(chatSessionImageDiagnosticAtom)}
        />
        <ChatInput onSend={vi.fn()} onQueue={() => {}} onQueueOp={() => {}} onInterrupt={vi.fn()} isStreaming={false} sessionId={SESSION} />
      </Provider>,
    )
    const input = rendered.container.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [IMAGE] } })
    expect(upload).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('images-refused')).toBeNull()
    expect(screen.queryByTestId('engine-banner')).toBeNull()
  })

  it('keeps a future received rejection code visible on all three surfaces', () => {
    const store = fixture(kind, 'catalog', { images: false, images_source: 'catalog' }, 'full', ['future_route_constraint'])
    const { refusal, banner, popover } = showAllSurfaces(store)
    for (const surface of [refusal, banner, popover]) expect(surface.textContent).toContain('future route constraint')
  })
})

it('an explicit diagnostic for another displayed pair never reads the global session pair', () => {
  const store = fixture('codex', 'catalog', { images: false, images_source: 'catalog' }, 'full', ['quota_exhausted'])
  render(
    <Provider store={store}>
      <EngineBanner
        degraded={['images']}
        declared={{ images: false, images_source: 'catalog' }}
        kind="acp"
        imageDiagnostic={{
          evidence: { images: false, images_source: 'reported' },
          effective: { value: false, source: 'routing_pool', cause: 'pool_unavailable', unavailable_reasons: ['window_unknown'] },
        }}
      />
    </Provider>,
  )
  expect(screen.getByTestId('engine-banner').textContent).toContain('Context window unknown')
  expect(screen.getByTestId('engine-banner').textContent).not.toContain('Account quota exhausted')
  expect(upload).not.toHaveBeenCalled()
})
