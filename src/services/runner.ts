/**
 * Runner service — polls the plan runner status endpoint and exposes
 * a React hook for real-time runner dashboard data.
 *
 * GET /api/plans/{id}/run/status -> RunSnapshot
 *
 * NOTE: The backend returns a global RunStatus (one runner at a time).
 * Fields like plan_id, status, current_wave are optional (null when no run).
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError, buildQuery } from './api'
import type { GateResultsResponse, ProgressScoreResponse } from '@/types/chat'
import type { CostBasis } from '@/types/provider'
import { tr } from '@/i18n/lazy'

// ---------------------------------------------------------------------------
// Types — aligned with backend RunStatus
// ---------------------------------------------------------------------------

/**
 * Status of a plan run. `interrupted`: the run was left `running` by a server that
 * restarted and could not be resumed safely; whether the work finished is unknown.
 */
export type PlanRunStatus = 'running' | 'completed' | 'failed' | 'cancelled' | 'budget_exceeded' | 'interrupted'

export type AgentStatus = 'spawning' | 'running' | 'verifying' | 'completed' | 'failed' | 'interrupted'

/**
 * Live OS-level metrics for an agent's subprocess.
 * Populated by `snapshot_with_resources()` on the backend — requires the
 * ChatManager wire-in step (set_pid after spawn). Until that wire-in is done,
 * this field is omitted by the backend (skip_serializing_if = "is_none").
 */
export interface ActiveAgentResources {
  pid: number
  /** Resident set size in MB. */
  rss_mb: number
  /** CPU usage % averaged over the last sysinfo refresh interval. */
  cpu_pct: number
  /** OS process status: "Run", "Sleep", "Zombie", ... */
  status: string
  /** OS thread count for the subprocess. */
  threads: number
}

export interface ActiveAgentSnapshot {
  task_id: string
  task_title: string
  session_id: string | null
  /** OS pid of the Claude Code subprocess (when the backend has set_pid). */
  pid?: number | null
  elapsed_secs: number
  /** `null` = no figure (never run, or a provider with no known price). Not zero. */
  cost_usd: number | null
  /** Where `cost_usd` comes from. Absent = `reported` (Claude Code). */
  cost_basis?: CostBasis | null
  status: AgentStatus
  /** Live OS metrics — only present when the backend returns them. */
  resources?: ActiveAgentResources | null
}

/**
 * Matches backend `RunStatus` from `runner/runner.rs`.
 *
 * The endpoint is global — a single runner processes one plan at a time.
 * When no run is active, `running` is false and optional fields are null.
 */
export interface RunSnapshot {
  running: boolean
  run_id: string | null
  plan_id: string | null
  status: PlanRunStatus | null
  current_wave: number | null
  current_task_id: string | null
  current_task_title: string | null
  active_agents: ActiveAgentSnapshot[]
  progress_pct: number
  tasks_completed: number
  tasks_total: number
  elapsed_secs: number
  /** `null` = no figure (never run, or a provider with no known price). Not zero. */
  cost_usd: number | null
  /** Where `cost_usd` comes from. Absent = `reported` (Claude Code). */
  cost_basis?: CostBasis | null
  max_cost_usd: number
}

/**
 * Virtual wave snapshot built from active_agents for display purposes.
 * The backend doesn't return wave structure — we group agents by wave.
 */
export interface WaveSnapshot {
  wave_index: number
  agents: ActiveAgentSnapshot[]
}

/**
 * Historical plan run record (from Neo4j PlanRun nodes).
 * Returned by GET /api/runs and GET /api/plans/{id}/runs.
 */
export interface PlanRun {
  run_id: string
  plan_id: string
  /** Plan title enriched by the backend (available on list endpoints). */
  plan_title?: string
  total_tasks: number
  current_wave: number
  current_task_id: string | null
  current_task_title: string | null
  active_agents: ActiveAgentSnapshot[]
  completed_tasks: string[]
  failed_tasks: string[]
  git_branch: string
  started_at: string
  completed_at: string | null
  status: PlanRunStatus
  /** `null` = no figure (never run, or a provider with no known price). Not zero. */
  cost_usd: number | null
  /** Where `cost_usd` comes from. Absent = `reported` (Claude Code). */
  cost_basis?: CostBasis | null
  triggered_by: string | { chat: { session_id: string | null } } | { schedule: { trigger_id: string } } | { webhook: { trigger_id: string; payload_hash: string | null } } | { event: { trigger_id: string; source_event: string } }
  project_id: string | null
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

export interface StartRunResponse {
  run_id: string
  plan_id: string
  total_waves: number
  total_tasks: number
}

/**
 * Where a plan's run starts: the linked project's folder and slug. The backend
 * validates `cwd` against the project's `root_path`, so a plan run must always be
 * started with these two (shared by the plan page and the Today cockpit).
 * `cwd` falls back to '.' only for a plan with no folder to run in.
 */
export function planRunTarget(project?: { root_path?: string; slug: string } | null): {
  cwd: string
  projectSlug?: string
} {
  return { cwd: project?.root_path || '.', projectSlug: project?.slug }
}

/**
 * Where a run executes. All optional: nothing chosen = the server default.
 * `provider` is an instance id, `model` a model id or an alias.
 */
export interface StartRunOptions {
  /**
   * Only for servers with the multi-project scope check. A legacy server
   * ignores additional JSON fields. Never infer support from a 202.
   * Each target must be an effective project, including inherited choices.
   */
  expectedMultiProjectScope?: {
    primaryProjectId: string
    tasks: ReadonlyArray<{ taskId: string; projectId: string }>
  }
  provider?: string | null
  model?: string | null
  /** Token budget, for an instance with no price (a USD budget could never trigger). */
  maxTokens?: number
}

export const runnerApi = {
  /**
   * Start a plan run. The backend spawns agents and executes tasks in wave order.
   * Returns 202 Accepted with run metadata.
   * Throws 409 if the plan already has an active run.
   */
  startRun: async (
    planId: string,
    cwd: string,
    projectSlug?: string,
    maxCostUsd?: number,
    options: StartRunOptions = {},
  ): Promise<StartRunResponse> => {
    const body: Record<string, unknown> = { cwd, triggered_by: 'manual' }
    if (projectSlug) body.project_slug = projectSlug
    if (maxCostUsd !== undefined && maxCostUsd > 0) body.max_cost_usd = maxCostUsd
    // Additive fields: sent only when chosen, so a run launched without a choice
    // has the exact body it always had and an older backend never sees them.
    if (options.provider) body.provider = options.provider
    if (options.model) body.model = options.model
    if (options.maxTokens !== undefined && options.maxTokens > 0) body.max_tokens = options.maxTokens
    if (options.expectedMultiProjectScope !== undefined) {
      const { primaryProjectId, tasks } = options.expectedMultiProjectScope
      const seen = new Set<string>()
      if (!primaryProjectId.trim() || !tasks.some(({ projectId }) => projectId !== primaryProjectId)) {
        throw new Error('Expected more than one project')
      }
      body.expected_multi_project_scope = {
        primary_project_id: primaryProjectId,
        tasks: tasks.map(({ taskId, projectId }) => {
          if (!projectId.trim() || !taskId.trim() || seen.has(taskId)) throw new Error('Invalid task target')
          seen.add(taskId)
          return { task_id: taskId, project_id: projectId }
        }),
      }
    }
    return api.post<StartRunResponse>(`/plans/${planId}/run`, body)
  },

  /** List all plan runs across all plans (history), optionally scoped to a workspace. */
  listAllRuns: (params?: { limit?: number; offset?: number; status?: string; workspace_slug?: string }) =>
    api.get<PlanRun[]>(`/runs${buildQuery(params ?? {})}`),

  /** List runs for a specific plan. */
  listPlanRuns: (planId: string, limit?: number) =>
    api.get<PlanRun[]>(`/plans/${planId}/runs${buildQuery({ limit })}`),

  getStatus: (planId: string) =>
    api.get<RunSnapshot>(`/plans/${planId}/run/status`),

  /** Get gate results for a pipeline run. */
  getGates: (runId: string) =>
    api.get<GateResultsResponse>(`/runs/${runId}/gates`),

  /** Get progress score for a pipeline run. */
  getProgress: (runId: string) =>
    api.get<ProgressScoreResponse>(`/runs/${runId}/progress`),

  /**
   * Update the budget limit of a running execution.
   * Takes effect immediately on the next budget check in the execution loop.
   */
  updateBudget: async (planId: string, maxCostUsd: number): Promise<void> => {
    await api.patch<void>(`/plans/${planId}/run/budget`, { max_cost_usd: maxCostUsd })
  },

  /**
   * Cancel an active run. The backend will gracefully stop all running agents.
   *
   * - 404 → no active run for this plan
   * - 409 → cancellation already in progress
   */
  /** Retry a failed task within a run. */
  retryTask: async (planId: string, taskId: string): Promise<void> => {
    await api.post<void>(`/plans/${planId}/run/tasks/${taskId}/retry`)
  },

  cancelRun: async (planId: string): Promise<void> => {
    try {
      await api.post<void>(`/plans/${planId}/run/cancel`)
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 404) {
          throw new Error(tr('app.runner.noActiveRun'))
        }
        if (err.status === 409) {
          throw new Error(tr('app.runner.cancelInProgress'))
        }
      }
      throw err
    }
  },

  /**
   * Force-cancel a stuck run. Unlike regular cancel (which sets a flag and waits),
   * force-cancel immediately clears the global runner state and persists the run
   * as cancelled. Use when agents are stuck in "spawning" or the run is stuck
   * with all tasks already completed.
   */
  forceCancelRun: async (planId: string): Promise<void> => {
    try {
      await api.post<void>(`/plans/${planId}/run/force-cancel`)
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 404) {
          throw new Error(tr('app.runner.noActiveRunForce'))
        }
      }
      throw err
    }
  },
}

// ---------------------------------------------------------------------------
// Hook: useRunnerStatus
// ---------------------------------------------------------------------------

interface UseRunnerStatusResult {
  snapshot: RunSnapshot | null
  isRunning: boolean
  error: string | null
  /** Force an immediate refresh */
  refresh: () => void
}

/**
 * Polls the runner status for a given plan at a configurable interval.
 *
 * - While the run is active (status=running), polling continues.
 * - Once completed/failed/cancelled, polling stops automatically.
 * - On error, the last known snapshot is preserved and error is set.
 */
export function useRunnerStatus(
  planId: string | undefined,
  intervalMs: number = 2000,
): UseRunnerStatusResult {
  const [snapshot, setSnapshot] = useState<RunSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const planIdRef = useRef(planId)
  planIdRef.current = planId

  const fetchStatus = useCallback(async () => {
    const id = planIdRef.current
    if (!id) return

    try {
      const data = await runnerApi.getStatus(id)
      // Only update if we're still looking at the same plan
      if (planIdRef.current === id) {
        setSnapshot(data)
        setError(null)

        // Stop polling when the run is no longer active
        if (!data.running && timerRef.current) {
          clearInterval(timerRef.current)
          timerRef.current = null
        }
      }
    } catch (err) {
      if (planIdRef.current === id) {
        setError(err instanceof Error ? err.message : tr('app.runner.fetchFailed'))
      }
    }
  }, [])

  // Start / restart polling when planId changes
  useEffect(() => {
    if (!planId) {
      setSnapshot(null)
      setError(null)
      return
    }

    // Fetch immediately
    fetchStatus()

    // Set up polling
    timerRef.current = setInterval(fetchStatus, intervalMs)

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current)
        timerRef.current = null
      }
    }
  }, [planId, intervalMs, fetchStatus])

  const isRunning = snapshot?.running === true

  return { snapshot, isRunning, error, refresh: fetchStatus }
}
