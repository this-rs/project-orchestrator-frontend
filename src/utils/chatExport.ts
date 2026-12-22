import type { ChatMessage, ContentBlock } from '@/types'
import { costOfMessage, costToText } from './cost'
import { tr } from '@/i18n/lazy'
import { cancelNoticeKey } from './cancelFailure'
import { effortChangedText } from './effort'

export interface ChatExportMeta {
  sessionId?: string
  projectSlug?: string
  workspaceSlug?: string
  /** Label of the provider instance the conversation ran on (`Claude Code` for a session without one). */
  provider?: string
  model?: string
  exportedAt: Date
}

/** `Provider: X / Model: Y`, with whichever half is known. Empty when neither is. */
function providerModelLine(provider?: string, model?: string): string {
  return [provider ? `Provider: ${provider}` : '', model ? `Model: ${model}` : ''].filter(Boolean).join(' / ')
}

/**
 * Serialize a block to readable markdown.
 * Tool calls are summarized, images/binary replaced by placeholders.
 */
function blockToMarkdown(block: ContentBlock): string {
  switch (block.type) {
    case 'text':
      return block.content

    case 'thinking':
      return `<details>\n<summary>Thinking...</summary>\n\n${block.content}\n</details>`

    case 'tool_use': {
      const toolName = (block.metadata?.tool_name as string) ?? 'unknown_tool'
      // Truncate very long inputs for readability
      const input = block.content.length > 2000
        ? block.content.slice(0, 2000) + '\n[... truncated]'
        : block.content
      return `**Tool Call: \`${toolName}\`**\n\`\`\`\n${input}\n\`\`\``
    }

    case 'tool_result': {
      const content = block.content || '(empty result)'
      const truncated = content.length > 3000
        ? content.slice(0, 3000) + '\n[... truncated]'
        : content
      const isError = block.metadata?.is_error ? ' (ERROR)' : ''
      return `**Tool Result${isError}:**\n\`\`\`\n${truncated}\n\`\`\``
    }

    case 'error':
    case 'result_error':
      // A failed or refused cancel is a notice: the turn went on.
      if (block.metadata?.cancel_notice === true) {
        const code = block.metadata.code as string
        const reason = block.metadata.reason as string | undefined
        return `> **Notice:** ${tr(cancelNoticeKey(code, reason))}`
      }
      return `> **Error:** ${block.content}`

    case 'result_max_turns':
      return `> *Max turns reached*`

    case 'compact_boundary':
      return `---\n*Context compacted*\n---`

    case 'conversation_relayed':
    case 'session_closed':
    case 'compaction_recovery':
      return `> *${block.content}*`

    case 'system_init': {
      // Which harness and model answered: a session without provider predates
      // providers, i.e. Claude Code.
      const model = block.metadata?.model as string | undefined
      const provider =
        (block.metadata?.provider_label as string | undefined) ??
        (block.metadata?.provider as string | undefined) ??
        (model ? 'Claude Code' : undefined)
      const line = providerModelLine(provider, model)
      return line ? `> *System: ${block.content} — ${line}*` : `> *System: ${block.content}*`
    }

    case 'system_hint':
      return `> *System: ${block.content}*`

    case 'continue_indicator':
    case 'retry_indicator':
      return '' // Skip UI-only indicators

    case 'permission_request':
      return `> **Permission requested:** ${block.content}`

    case 'ask_user_question':
      return `> **Input requested:** ${block.content}`

    case 'model_changed':
      return `> *Model changed: ${block.content}*`

    case 'effort_changed': {
      const { level, details } = effortChangedText(tr, block.metadata)
      return `> *${[`${tr('routing.effort.title')}: ${level}`, ...details].join(' · ')}*`
    }

    case 'viz':
      return '[Visualization]'

    case 'background_activity': {
      const count = (block.metadata?.count as number | undefined) ?? 1
      const label = (block.metadata?.subagent_type ?? block.metadata?.source ?? 'background') as string
      return `> *Background activity (${label}, ${count} event${count === 1 ? '' : 's'})*`
    }

    default:
      return block.content || ''
  }
}

/**
 * Serialize a ChatMessage to markdown.
 */
function messageToMarkdown(msg: ChatMessage, index: number): string {
  const role = msg.role === 'user' ? tr('app.export.user') : tr('app.export.assistant')
  const time = msg.timestamp ? new Date(msg.timestamp).toLocaleString() : ''
  // By basis: `$0.0123`, `$0.0420 est.`, `local`, `subscription`, tokens — or nothing. Never `$0` for an unknown cost.
  const costText = costToText(costOfMessage(msg), { format: (usd) => `$${usd.toFixed(4)}`, hideZero: true })
  const costInfo = costText ? ` (${costText})` : ''
  const durationInfo = msg.duration_ms ? ` (${(msg.duration_ms / 1000).toFixed(1)}s)` : ''

  const header = `### ${index + 1}. ${role}${time ? ` — ${time}` : ''}${costInfo}${durationInfo}`

  const body = msg.blocks
    .map(blockToMarkdown)
    .filter(Boolean)
    .join('\n\n')

  return `${header}\n\n${body}`
}

/**
 * Serialize a single message to markdown without the role/index header.
 *
 * Intended for the per-message "Copy as Markdown" button — the user already
 * sees who wrote the message in the UI, so the heading would be redundant
 * when pasting elsewhere. Empty blocks (UI-only indicators) are filtered out.
 *
 * For full debug exports with headers + metadata, use `messagesToMarkdown`.
 */
export function messageBodyToMarkdown(msg: ChatMessage): string {
  return msg.blocks
    .map(blockToMarkdown)
    .filter(Boolean)
    .join('\n\n')
}

/**
 * Serialize an array of ChatMessages to a full markdown document.
 * Designed for debugging — includes all tool calls, errors, etc.
 */
export function messagesToMarkdown(
  messages: ChatMessage[],
  meta?: ChatExportMeta,
): string {
  const lines: string[] = []

  // Header
  lines.push('# Chat Export')
  if (meta?.sessionId) lines.push(`**Session:** \`${meta.sessionId}\``)
  if (meta?.projectSlug) lines.push(`**Project:** ${meta.projectSlug}`)
  if (meta?.workspaceSlug) lines.push(`**Workspace:** ${meta.workspaceSlug}`)
  if (meta?.provider || meta?.model) {
    lines.push(
      [meta.provider ? `**Provider:** ${meta.provider}` : '', meta.model ? `**Model:** ${meta.model}` : '']
        .filter(Boolean)
        .join(' / '),
    )
  }
  lines.push(`**Exported:** ${(meta?.exportedAt ?? new Date()).toLocaleString()}`)
  lines.push(`**Messages:** ${messages.length}`)
  lines.push('')
  lines.push('---')
  lines.push('')

  // Messages
  for (let i = 0; i < messages.length; i++) {
    lines.push(messageToMarkdown(messages[i], i))
    lines.push('')
  }

  return lines.join('\n')
}
