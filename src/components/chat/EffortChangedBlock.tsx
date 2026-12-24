import { Gauge } from 'lucide-react'
import type { ContentBlock } from '@/types'
import { useT } from '@/i18n'
import { effortChangedText } from '@/utils/effort'

/** One discreet line, like `ModelChangedBlock`: the level now in use, who asked for it, and why. */
export function EffortChangedBlock({ block }: { block: ContentBlock }) {
  const { t } = useT()
  const { level, details } = effortChangedText(t, block.metadata)
  const why = details.join(' · ')
  return (
    <div data-testid="effort-changed" className="flex items-center gap-2 py-1 my-1 select-none">
      <Gauge className="w-3 h-3 shrink-0 text-gray-500" aria-hidden="true" />
      <span className="shrink-0 text-xs text-gray-500">{t('routing.effort.title')} &rarr;</span>
      <span className="shrink-0 px-1.5 py-0.5 bg-violet-600/20 text-violet-400 text-[10px] rounded font-medium">{level}</span>
      {why && <span className="min-w-0 text-[10px] leading-snug text-gray-500">{why}</span>}
    </div>
  )
}
