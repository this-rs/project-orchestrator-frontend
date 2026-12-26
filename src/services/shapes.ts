/**
 * What the server answers, as the screens read it.
 *
 * Several routes answer a bare array where the screens read `{ items }`, and a task or a plan comes with what goes with
 * it: `{ task, steps, decisions, … }`. Read as it came, nothing failed and nothing showed. The shapes are turned here,
 * once, next to the call.
 */
import type { Constraint, Decision, Plan, PlanDetails, Step, Task, TaskDetails } from '@/types'

/** A bare array, or a page, as a page. */
export function listed<T>(raw: T[] | { items?: T[]; total?: number } | null | undefined): { items: T[]; total: number } {
  const items = Array.isArray(raw) ? raw : raw?.items ?? []
  const total = Array.isArray(raw) ? raw.length : raw?.total ?? items.length
  return { items, total }
}

/** `GET /tasks/{id}`, and each of the tasks of `GET /plans/{id}`. */
interface TaskAnswer {
  task: Task
  steps?: Step[]
  decisions?: Decision[]
  depends_on?: string[]
  modifies_files?: string[]
}

export function taskOf(raw: TaskAnswer): TaskDetails {
  const { task, steps = [], decisions = [], ...rest } = raw
  return { ...task, ...rest, task, steps, decisions }
}

/** `GET /plans/{id}`. */
interface PlanAnswer {
  plan: Plan
  tasks?: TaskAnswer[]
  constraints?: Constraint[]
}

export function planOf(raw: PlanAnswer): PlanDetails {
  const tasks = (raw.tasks ?? []).map(taskOf)
  return { ...raw.plan, plan: raw.plan, tasks, constraints: raw.constraints ?? [] }
}
