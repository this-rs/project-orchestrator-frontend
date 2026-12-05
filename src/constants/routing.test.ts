import { describe, expect, it } from 'vitest'
import { loadLocale } from '@/i18n/store'
import { createTranslator } from '@/i18n/translate'
import { routingRejectionLabel } from './routing'

const enT = createTranslator('en', await loadLocale('en')).t
const frT = createTranslator('fr', await loadLocale('fr')).t
const en = (rejected: string, why?: string | null) => routingRejectionLabel(enT, rejected, why)
const fr = (rejected: string, why?: string | null) => routingRejectionLabel(frT, rejected, why)

describe('routingRejectionLabel', () => {
  it('window_unknown (backend #649) reads as words, not as the raw code', () => {
    expect(en('window_unknown')).toBe('Context window unknown')
    expect(fr('window_unknown')).toBe('Fenêtre de contexte inconnue')
  })

  it('window_unknown says why when the cause is known', () => {
    expect(en('window_unknown', 'catalog_offline')).toBe('Context window unknown: catalog offline')
    expect(en('window_unknown', 'not_in_catalog')).toBe('Context window unknown: model not in the catalog')
    expect(fr('window_unknown', 'catalog_offline')).toBe('Fenêtre de contexte inconnue : catalogue hors ligne')
    expect(fr('window_unknown', 'not_in_catalog')).toBe('Fenêtre de contexte inconnue : modèle absent du catalogue')
  })

  it('an unknown cause falls back to the plain label, never hidden', () => {
    expect(en('window_unknown', 'brand_new_cause')).toBe('Context window unknown')
  })

  it('known codes use their label, an unknown code stays visible', () => {
    expect(en('no_tools')).toBe('Cannot call tools')
    expect(en('brand_new_reason')).toBe('brand new reason')
  })
})


describe('image routing facts are named without inventing a model refusal', () => {
  it('known unknown/adapter codes keep their distinct English and French causes', () => {
    expect(en('images_unknown')).toBe('Image support is unknown')
    expect(en('image_adapter_unavailable')).toBe('This adapter does not carry images')
    expect(fr('images_unknown')).toBe('Prise en charge des images inconnue')
    expect(fr('image_adapter_unavailable')).toBe('Cet adaptateur ne transporte pas les images')
  })
  it.each(['ar', 'de', 'en', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'uk', 'vi', 'zh'] as const)(
    '%s has both image reasons instead of the raw-code fallback', async (locale) => {
      const translate = createTranslator(locale, await loadLocale(locale)).t
      expect(routingRejectionLabel(translate, 'images_unknown')).not.toBe('images unknown')
      expect(routingRejectionLabel(translate, 'image_adapter_unavailable')).not.toBe('image adapter unavailable')
      expect(routingRejectionLabel(translate, 'future_image_reason')).toBe('future image reason')
    },
  )
})
