/**
 * CodeRenderer — views for code exploration MCP tools. What a tool answers is what the API answers
 * (`docs/api/reference.md` of the backend, « Code Exploration »): the names below are its names.
 *
 * Handles: search_code, search_project_code, search_workspace_code,
 * get_file_symbols, find_references, get_call_graph, analyze_impact,
 * get_architecture, find_similar_code, find_trait_implementations,
 * find_type_traits, get_impl_blocks, get_file_dependencies.
 */

import { useState } from 'react'
import { useT } from '@/i18n'
import {
  StatusBadge, SectionHeader, McpContainer, truncate, basename,
  CollapsibleList,
} from './utils'
import { detectLanguage, tokenizeLine } from '../syntax'
import { Check, Copy } from 'lucide-react'

// ---------------------------------------------------------------------------
// Copy-path button — small clipboard icon that copies a file path on click
// ---------------------------------------------------------------------------

function CopyPathButton({ path }: { path: string }) {
  const { t } = useT()
  const [copied, setCopied] = useState(false)

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation()
    navigator.clipboard.writeText(path)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <button
      onClick={handleCopy}
      title={t('chatA-tools.code.copyPath')}
      className="shrink-0 p-0.5 rounded hover:bg-white/[0.08] text-gray-600 hover:text-gray-400 transition-colors"
    >
      {copied ? (
        <Check className="w-3 h-3 text-green-400" />
      ) : (
        <Copy className="w-3 h-3" />
      )}
    </button>
  )
}

// ---------------------------------------------------------------------------
// Syntax-highlighted snippet
// ---------------------------------------------------------------------------

function HighlightedSnippet({ snippet, filePath }: { snippet: string; filePath: string }) {
  const language = detectLanguage(filePath)
  const lines = snippet.split('\n').slice(0, 6) // cap at 6 lines for compactness

  return (
    <pre className="mt-1 px-2 py-1.5 rounded bg-black/30 font-mono text-[10px] leading-relaxed overflow-x-auto whitespace-pre">
      {lines.map((line, i) => (
        <div key={i}>
          {tokenizeLine(line, language).map((token, j) => (
            <span key={j} className={token.className}>{token.text}</span>
          ))}
        </div>
      ))}
    </pre>
  )
}

// ---------------------------------------------------------------------------
// Search results (search_code, search_project_code, search_workspace_code)
// ---------------------------------------------------------------------------

function SearchResults({ data }: { data: unknown }) {
  const { t } = useT()
  // `{ hits }`, or the files alone: the search of a project, and the similar code.
  const found = (data as { hits?: unknown } | null)?.hits ?? data
  const items = Array.isArray(found) ? found as Record<string, unknown>[] : []
  if (items.length === 0) {
    return <div className="text-gray-600 italic">{t('chatA-tools.code.noResults')}</div>
  }

  return (
    <McpContainer>
      <SectionHeader count={items.length}>{t('chatA-tools.code.searchResults')}</SectionHeader>
      <div className="space-y-1 max-h-80 overflow-y-auto">
        <CollapsibleList
          items={items}
          limit={5}
          label={t('chatA-tools.code.label.results')}
          renderItem={(item, i) => {
            const doc = (item.document ?? item) as Record<string, unknown>
            const filePath = (doc.file_path ?? doc.path ?? '') as string
            const name = (doc.name ?? doc.symbol_name ?? '') as string
            const kind = (doc.kind ?? doc.symbol_type ?? '') as string
            const snippet = (doc.docstrings ?? doc.snippet ?? doc.body ?? doc.content ?? '') as string

            return (
              <div key={i} className="px-2 py-1.5 hover:bg-white/[0.02] rounded">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-indigo-400 text-[10px] truncate">
                    {basename(filePath)}
                  </span>
                  {name && <span className="text-gray-300 text-[11px] font-mono">{name}</span>}
                  {kind && (
                    <span className="px-1 py-0.5 rounded text-[9px] bg-white/[0.06] text-gray-500">
                      {kind}
                    </span>
                  )}
                </div>
                {filePath && (
                  <div className="flex items-center gap-1 mt-0.5">
                    <span className="font-mono text-[10px] text-gray-600 truncate">{filePath}</span>
                    <CopyPathButton path={filePath} />
                  </div>
                )}
                {snippet && (
                  <HighlightedSnippet snippet={truncate(snippet, 300)} filePath={filePath} />
                )}
              </div>
            )
          }}
        />
      </div>
    </McpContainer>
  )
}

// ---------------------------------------------------------------------------
// File symbols (get_file_symbols)
// ---------------------------------------------------------------------------

function FileSymbols({ data }: { data: Record<string, unknown> }) {
  const { t } = useT()
  const categories = ['functions', 'structs', 'enums', 'traits', 'impls', 'macros', 'constants', 'type_aliases'] as const
  const found = categories.filter(c => Array.isArray(data[c]) && (data[c] as unknown[]).length > 0)

  if (found.length === 0) {
    return <div className="text-gray-600 italic">{t('chatA-tools.code.noSymbols')}</div>
  }

  return (
    <McpContainer>
      {found.map((cat) => {
        const items = data[cat] as (string | Record<string, unknown>)[]
        return (
          <div key={cat}>
            <SectionHeader count={items.length}>{t(`chatA-tools.code.cat.${cat}`)}</SectionHeader>
            <div className="flex flex-wrap gap-1 max-h-32 overflow-y-auto">
              {items.map((item, i) => {
                const name = typeof item === 'string' ? item : (item.name ?? item.symbol_name ?? '') as string
                return (
                  <span
                    key={i}
                    className="px-1.5 py-0.5 rounded font-mono text-[10px] bg-white/[0.04] text-gray-400 border border-white/[0.04]"
                  >
                    {name}
                  </span>
                )
              })}
            </div>
          </div>
        )
      })}
    </McpContainer>
  )
}

// ---------------------------------------------------------------------------
// References (find_references)
// ---------------------------------------------------------------------------

function References({ data }: { data: unknown }) {
  const { t } = useT()
  const obj = data as Record<string, unknown>
  const refs = (obj.references ?? (Array.isArray(data) ? data : [])) as Record<string, unknown>[]

  if (refs.length === 0) {
    return <div className="text-gray-600 italic">{t('chatA-tools.code.noReferences')}</div>
  }

  // Group references by file
  const grouped = new Map<string, Record<string, unknown>[]>()
  for (const ref of refs) {
    const filePath = (ref.file_path ?? ref.path ?? '') as string
    const key = filePath || t('chatA-tools.code.unknownFile')
    if (!grouped.has(key)) grouped.set(key, [])
    grouped.get(key)!.push(ref)
  }

  const groupEntries = Array.from(grouped.entries())

  return (
    <McpContainer>
      <SectionHeader count={refs.length}>{t('chatA-tools.code.references')}</SectionHeader>
      <div className="space-y-1.5 max-h-64 overflow-y-auto">
        <CollapsibleList
          items={groupEntries}
          limit={5}
          label={t('chatA-tools.code.label.files')}
          renderItem={([filePath, fileRefs], gi) => (
            <div key={gi} className="space-y-0.5">
              <div className="flex items-center gap-1.5 px-1">
                <span className="font-mono text-indigo-400 text-[10px] truncate" title={filePath}>
                  {basename(filePath)}
                </span>
                <span className="text-[9px] text-gray-600">({fileRefs.length})</span>
                <CopyPathButton path={filePath} />
              </div>
              {fileRefs.map((ref, i) => {
                const line = ref.line as number | undefined
                const context = (ref.context ?? ref.ref_type ?? '') as string
                return (
                  <div key={i} className="flex items-center gap-2 px-3 py-0.5 hover:bg-white/[0.02] rounded text-[11px]">
                    {line != null && <span className="font-mono text-gray-600 shrink-0">:{line}</span>}
                    {context && <span className="text-gray-500 truncate">{context}</span>}
                  </div>
                )
              })}
            </div>
          )}
        />
      </div>
    </McpContainer>
  )
}

// ---------------------------------------------------------------------------
// Call graph (get_call_graph)
// ---------------------------------------------------------------------------

function CallGraphNode({ item, direction }: { item: Record<string, unknown>; direction: 'caller' | 'callee' }) {
  const name = String(item.name ?? item.function ?? '')
  const filePath = String(item.file_path ?? '')
  const depth = typeof item.depth === 'number' ? item.depth : 0
  const arrow = direction === 'caller' ? '\u2190' : '\u2192'

  return (
    <div
      className="flex items-center gap-1.5 py-0.5 text-[11px]"
      style={{ paddingLeft: `${(depth + 1) * 12}px` }}
    >
      <span className="text-gray-700 shrink-0 font-mono text-[10px] select-none">
        {depth > 0 ? '\u2514\u2500\u2500' : '\u251C\u2500\u2500'}
      </span>
      <span className="text-gray-600 shrink-0">{arrow}</span>
      <span className="font-mono text-gray-400">{name}</span>
      {filePath && (
        <span className="font-mono text-gray-600 text-[10px]">{basename(filePath)}</span>
      )}
    </div>
  )
}

/** One side of the calls: those that are one call away say their file, and come before the farther ones. */
function callsOf(names: unknown, details: unknown): Record<string, unknown>[] {
  const near = (details ?? []) as { name: string; file_path: string }[]
  const known = new Set(near.map((call) => call.name))
  const far = ((names ?? []) as string[]).filter((name) => !known.has(name))
  return [...near, ...far.map((name) => ({ name, depth: 1 }))]
}

function CallGraph({ data }: { data: Record<string, unknown> }) {
  const { t } = useT()
  const callers = callsOf(data.callers, data.caller_details)
  const callees = callsOf(data.callees, data.callee_details)

  return (
    <McpContainer>
      {callers.length > 0 && (
        <div>
          <SectionHeader count={callers.length}>{t('chatA-tools.code.calledBy')}</SectionHeader>
          <div className="max-h-40 overflow-y-auto border-l border-gray-800/50 ml-1">
            <CollapsibleList
              items={callers}
              limit={8}
              label={t('chatA-tools.code.label.callers')}
              renderItem={(c, i) => <CallGraphNode key={i} item={c} direction="caller" />}
            />
          </div>
        </div>
      )}
      {callees.length > 0 && (
        <div>
          <SectionHeader count={callees.length}>{t('chatA-tools.code.calls')}</SectionHeader>
          <div className="max-h-40 overflow-y-auto border-l border-gray-800/50 ml-1">
            <CollapsibleList
              items={callees}
              limit={8}
              label={t('chatA-tools.code.label.callees')}
              renderItem={(c, i) => <CallGraphNode key={i} item={c} direction="callee" />}
            />
          </div>
        </div>
      )}
      {callers.length === 0 && callees.length === 0 && (
        <div className="text-gray-600 italic">{t('chatA-tools.code.noCallGraph')}</div>
      )}
    </McpContainer>
  )
}

// ---------------------------------------------------------------------------
// Impact analysis (analyze_impact), and how much a node counts (get_node_importance)
// ---------------------------------------------------------------------------

function ImpactAnalysis({ data }: { data: Record<string, unknown> }) {
  const { t } = useT()
  const riskLevel = (data.risk_level ?? '') as string
  const target = (data.target ?? data.node) as string | undefined
  const callerCount = data.caller_count as number | undefined
  const says = (data.suggestion ?? data.summary) as string | undefined
  const direct = (data.directly_affected ?? []) as string[]
  const farther = ((data.transitively_affected ?? []) as string[]).filter((file) => !direct.includes(file))
  const affected = [...direct, ...farther]

  return (
    <McpContainer>
      <div className="flex items-center gap-2">
        {target && <span className="font-mono text-gray-300">{target}</span>}
        {riskLevel && <StatusBadge status={riskLevel} />}
      </div>
      {says && <div className="text-[11px] text-gray-500 mt-0.5">{says}</div>}

      <div className="space-y-0.5 mt-1">
        {callerCount != null && (
          <div className="text-[11px] text-gray-500">
            <span className="text-gray-600">{t('chatA-tools.code.callersColon')}</span> {callerCount}
          </div>
        )}
        {affected.length > 0 && (
          <div>
            <SectionHeader count={affected.length}>{t('chatA-tools.code.dependentFiles')}</SectionHeader>
            <div className="space-y-0.5 max-h-32 overflow-y-auto">
              {affected.map((file, i) => (
                <div key={file} className={`font-mono text-[10px] px-2 ${i < direct.length ? 'text-gray-400' : 'text-gray-600'}`}>
                  {file}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </McpContainer>
  )
}

// ---------------------------------------------------------------------------
// Architecture overview (get_architecture)
// ---------------------------------------------------------------------------

function Architecture({ data }: { data: Record<string, unknown> }) {
  const { t } = useT()
  const languages = (data.languages ?? []) as { language: string; file_count: number }[]
  const keyFiles = (data.key_files ?? []) as { path: string; imports: number; dependents: number }[]
  const files = keyFiles
    .map((file) => ({ path: file.path, connections: file.imports + file.dependents }))
    .sort((a, b) => b.connections - a.connections)
  // At least 1: it divides.
  const maxConnections = Math.max(1, ...files.map((file) => file.connections))

  return (
    <McpContainer>
      {languages.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-1">
          {languages.map(({ language, file_count }) => (
            <span key={language} className="px-1.5 py-0.5 rounded text-[10px] bg-indigo-900/30 text-indigo-400 border border-indigo-800/20">
              {language}: {file_count}
            </span>
          ))}
        </div>
      )}

      {files.length > 0 && (
        <div>
          <SectionHeader count={files.length}>{t('chatA-tools.code.mostConnected')}</SectionHeader>
          <div className="space-y-0.5 max-h-64 overflow-y-auto">
            <CollapsibleList
              items={files}
              limit={8}
              label={t('chatA-tools.code.label.files')}
              renderItem={({ path, connections }) => {
                const barWidth = Math.round((connections / maxConnections) * 100)

                return (
                  <div key={path} className="flex items-center gap-2 px-2 py-0.5 text-[11px] group" title={path}>
                    <span className="font-mono text-gray-600 shrink-0 w-6 text-right">
                      {connections}
                    </span>
                    <div className="w-16 shrink-0 h-1.5 rounded-full bg-white/[0.04] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-indigo-500/60"
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                    <span className="font-mono text-gray-400 truncate">{basename(path)}</span>
                  </div>
                )
              }}
            />
          </div>
        </div>
      )}
    </McpContainer>
  )
}

// ---------------------------------------------------------------------------
// Trait implementations / type traits / impl blocks
// ---------------------------------------------------------------------------

/** Under which name the API gives each. */
const LISTED = { implementations: 'implementors', traits: 'traits', impls: 'impl_blocks' } as const

function SymbolList({ data, kind }: { data: unknown; kind: keyof typeof LISTED }) {
  const { t } = useT()
  const label = t(`chatA-tools.code.symbols.${kind}`)
  const list = ((data as Record<string, unknown> | null)?.[LISTED[kind]] ?? []) as Record<string, unknown>[]

  if (list.length === 0) {
    return <div className="text-gray-600 italic">{t(`chatA-tools.code.symbolsNone.${kind}`)}</div>
  }

  return (
    <McpContainer>
      <SectionHeader count={list.length}>{label}</SectionHeader>
      <div className="space-y-0.5 max-h-48 overflow-y-auto">
        {list.map((item, i) => {
          // A block that implements no trait has no name.
          const name = (item.name ?? item.type_name ?? item.trait_name ?? 'impl') as string
          const filePath = (item.file_path ?? '') as string
          const methods = (item.methods ?? []) as string[]
          return (
            <div key={i} className="flex items-center gap-2 px-2 py-0.5 text-[11px]">
              <span className="font-mono text-gray-300">{name}</span>
              {filePath && (
                <span className="font-mono text-gray-600 text-[10px]">{basename(filePath)}</span>
              )}
              {methods.length > 0 && (
                <span className="font-mono text-gray-600 text-[10px] truncate">{methods.join(', ')}</span>
              )}
            </div>
          )
        })}
      </div>
    </McpContainer>
  )
}

// ---------------------------------------------------------------------------
// File dependencies (get_file_dependencies)
// ---------------------------------------------------------------------------

function FileDepItem({ path }: { path: string }) {
  return (
    <div className="flex items-center gap-1 group px-2 hover:bg-white/[0.02] rounded">
      <span className="font-mono text-[10px] text-gray-500 truncate" title={path}>{path}</span>
      <span className="opacity-0 group-hover:opacity-100 transition-opacity">
        <CopyPathButton path={path} />
      </span>
    </div>
  )
}

function FileDependencies({ data }: { data: Record<string, unknown> }) {
  const { t } = useT()
  const imports = ((data.imports ?? []) as { path: string }[]).map((file) => file.path)
  const dependents = ((data.imported_by ?? []) as { path: string }[]).map((file) => file.path)

  return (
    <McpContainer>
      {imports.length > 0 && (
        <div>
          <SectionHeader count={imports.length}>{t('chatA-tools.code.imports')}</SectionHeader>
          <div className="space-y-0.5 max-h-32 overflow-y-auto">
            <CollapsibleList
              items={imports}
              limit={6}
              label={t('chatA-tools.code.label.imports')}
              renderItem={(f, i) => <FileDepItem key={i} path={f} />}
            />
          </div>
        </div>
      )}
      {dependents.length > 0 && (
        <div>
          <SectionHeader count={dependents.length}>{t('chatA-tools.code.importedBy')}</SectionHeader>
          <div className="space-y-0.5 max-h-32 overflow-y-auto">
            <CollapsibleList
              items={dependents}
              limit={6}
              label={t('chatA-tools.code.label.dependents')}
              renderItem={(f, i) => <FileDepItem key={i} path={f} />}
            />
          </div>
        </div>
      )}
    </McpContainer>
  )
}

// ---------------------------------------------------------------------------
// Dispatcher
// ---------------------------------------------------------------------------

const CODE_RENDERERS: Record<string, React.ComponentType<{ data: unknown }>> = {
  search_code: ({ data }) => <SearchResults data={data} />,
  search_project_code: ({ data }) => <SearchResults data={data} />,
  search_workspace_code: ({ data }) => <SearchResults data={data} />,
  find_similar_code: ({ data }) => <SearchResults data={data} />,
  get_file_symbols: ({ data }) => <FileSymbols data={(data ?? {}) as Record<string, unknown>} />,
  find_references: ({ data }) => <References data={data} />,
  get_call_graph: ({ data }) => <CallGraph data={(data ?? {}) as Record<string, unknown>} />,
  analyze_impact: ({ data }) => <ImpactAnalysis data={(data ?? {}) as Record<string, unknown>} />,
  get_architecture: ({ data }) => <Architecture data={(data ?? {}) as Record<string, unknown>} />,
  find_trait_implementations: ({ data }) => <SymbolList data={data} kind="implementations" />,
  find_type_traits: ({ data }) => <SymbolList data={data} kind="traits" />,
  get_impl_blocks: ({ data }) => <SymbolList data={data} kind="impls" />,
  get_file_dependencies: ({ data }) => <FileDependencies data={(data ?? {}) as Record<string, unknown>} />,
  get_node_importance: ({ data }) => <ImpactAnalysis data={(data ?? {}) as Record<string, unknown>} />,
}

/** Whether an action has a view of its own. The others are shown as they are. */
export function hasCodeView(action: string): boolean {
  return action in CODE_RENDERERS
}

export function CodeRenderer({ action, parsed }: { action: string; parsed: unknown; toolInput?: Record<string, unknown> }) {
  const Comp = CODE_RENDERERS[action]
  if (!Comp) return null
  return <Comp data={parsed} />
}
