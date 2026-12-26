import { useCallback, useEffect, useRef } from 'react'
import { useAtomValue, useSetAtom } from 'jotai'
import {
  eventBusStatusAtom,
  planRefreshAtom,
  taskRefreshAtom,
  projectRefreshAtom,
  milestoneRefreshAtom,
  noteRefreshAtom,
  workspaceRefreshAtom,
  chatSessionRefreshAtom,
  skillRefreshAtom,
} from '@/atoms'
import { useEventBus } from './useEventBus'
import type { CrudEvent, EntityType } from '@/types'

const DEBOUNCE_MS = 500

/**
 * Top-level hook that listens to WebSocket CRUD events and bumps
 * refresh counters for each entity type. Pages include the relevant
 * counter atom in their useEffect deps to auto-refetch.
 *
 * What changed while the socket was cut (the server restarted, the machine slept) was
 * told to nobody: every counter is bumped once it is back.
 */
export function useCrudEventRefresh() {
  const bumpPlan = useSetAtom(planRefreshAtom)
  const bumpTask = useSetAtom(taskRefreshAtom)
  const bumpProject = useSetAtom(projectRefreshAtom)
  const bumpMilestone = useSetAtom(milestoneRefreshAtom)
  const bumpNote = useSetAtom(noteRefreshAtom)
  const bumpWorkspace = useSetAtom(workspaceRefreshAtom)
  const bumpChatSession = useSetAtom(chatSessionRefreshAtom)
  const bumpSkill = useSetAtom(skillRefreshAtom)

  const timers = useRef<Map<EntityType, ReturnType<typeof setTimeout>>>(new Map())

  const handleEvent = useCallback(
    (event: CrudEvent) => {
      const entityType = event.entity_type

      // Debounce per entity type to avoid rapid-fire refetches
      const existing = timers.current.get(entityType)
      if (existing) clearTimeout(existing)

      timers.current.set(
        entityType,
        setTimeout(() => {
          timers.current.delete(entityType)

          switch (entityType) {
            case 'plan':
            case 'decision':
            case 'constraint':
              bumpPlan((c) => c + 1)
              break
            case 'task':
            case 'step':
              bumpTask((c) => c + 1)
              break
            case 'project':
            case 'commit':
            case 'release':
              bumpProject((c) => c + 1)
              break
            case 'milestone':
              bumpMilestone((c) => c + 1)
              break
            case 'note':
              bumpNote((c) => c + 1)
              break
            case 'workspace':
              bumpWorkspace((c) => c + 1)
              // When projects are added/removed from a workspace (linked/unlinked),
              // also bump project refresh so workspace-scoped project lists update
              // (e.g. ChatPanel's ProjectSelect, overview page).
              if (event.action === 'linked' || event.action === 'unlinked') {
                bumpProject((c) => c + 1)
              }
              break
            case 'workspace_milestone':
            case 'resource':
            case 'component':
              bumpWorkspace((c) => c + 1)
              break
            case 'chat_session':
              bumpChatSession((c) => c + 1)
              break
            case 'skill':
              bumpSkill((c) => c + 1)
              break
            case 'protocol_run':
              // Protocol run events are handled by useProtocolRunEvents
              // for the intelligence graph. Bump project refresh for any
              // views that display run lists (e.g. protocol detail pages).
              bumpProject((c) => c + 1)
              break
          }
        }, DEBOUNCE_MS),
      )
    },
    [
      bumpPlan,
      bumpTask,
      bumpProject,
      bumpMilestone,
      bumpNote,
      bumpWorkspace,
      bumpChatSession,
      bumpSkill,
    ],
  )

  const resync = useCallback(() => {
    // All entity kinds may have been lost. Pending per-kind refreshes
    // are superseded by this one, but later writes still schedule theirs.
    for (const timer of timers.current.values()) clearTimeout(timer)
    timers.current.clear()
    const all = [bumpPlan, bumpTask, bumpProject, bumpMilestone, bumpNote, bumpWorkspace, bumpChatSession, bumpSkill]
    for (const bump of all) bump((c) => c + 1)
  }, [bumpPlan, bumpTask, bumpProject, bumpMilestone, bumpNote, bumpWorkspace, bumpChatSession, bumpSkill])

  useEventBus(handleEvent, resync)
  useEffect(() => {
    const pending = timers.current
    return () => {
      for (const timer of pending.values()) clearTimeout(timer)
      pending.clear()
    }
  }, [])

  const status = useAtomValue(eventBusStatusAtom)
  const cut = useRef(false)
  const opened = useRef(false)
  useEffect(() => {
    if (status === 'reconnecting') cut.current = true
    if (status !== 'connected' || (opened.current && !cut.current)) return
    opened.current = true
    cut.current = false
    resync()
  }, [status, resync])
}
