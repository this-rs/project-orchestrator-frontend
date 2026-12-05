import { useT } from '@/i18n'
import type { ImageDiagnostic } from '@/types/chat'
import { imageRefusalExplanationKey } from '@/utils/imageRefusal'

/** One refused operation's own evidence; deliberately no session/store lookup. */
export function ImageRefusalBlock({ message, diagnostic }: { message: string; diagnostic: ImageDiagnostic }) {
  const { t } = useT()
  return (
    <div role="alert" aria-label={t('chatA-messages.imageRefusal.title')} data-error-code="images_refused"
      className="my-2 px-3 py-2 rounded-lg bg-red-900/10 border border-red-500/20 text-sm text-red-400">
      <p className="font-medium">{t('chatA-messages.imageRefusal.title')}</p>
      <p>{message}</p>
      <p className="mt-1 text-xs">{t(imageRefusalExplanationKey(diagnostic))}</p>
    </div>
  )
}
