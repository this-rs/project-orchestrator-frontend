import { api, buildQuery } from './api'
import { planOf } from './shapes'
import type {
  Plan,
  PlanDetails,
  Task,
  Constraint,
  ConstraintType,
  DependencyGraph,
  WaveComputationResult,
  PaginatedResponse,
  CreatePlanRequest,
  CreateTaskRequest,
  SessionWithLinks,
} from '@/types'

export interface PlanProject {
  id: string
  slug: string
  name: string
}

interface ListParams {
  limit?: number
  offset?: number
  status?: string
  priority_min?: number
  priority_max?: number
  search?: string
  sort_by?: string
  sort_order?: 'asc' | 'desc'
  /** Filter plans by workspace (all projects in the workspace) */
  workspace_slug?: string
  /** Filter plans by project */
  project_id?: string
}

export const plansApi = {
  // Plans
  list: (params: ListParams = {}) =>
    api.get<PaginatedResponse<Plan>>(`/plans${buildQuery(params)}`),

  get: async (planId: string): Promise<PlanDetails> =>
    planOf(await api.get<Parameters<typeof planOf>[0]>(`/plans/${planId}`)),

  create: (data: CreatePlanRequest) => api.post<Plan>('/plans', data),

  update: async (planId: string, data: { title?: string; description?: string; priority?: number; status?: string }): Promise<void> => {
    await api.patch<void>(`/plans/${planId}`, data)
  },

  updateStatus: async (planId: string, status: string): Promise<void> => {
    await api.patch<void>(`/plans/${planId}`, { status })
  },

  delete: (planId: string) => api.delete(`/plans/${planId}`),

  listProjects: (planId: string) =>
    api.get<PlanProject[]>(`/plans/${planId}/project`),

  // Add membership, and designate this project as the execution default.
  linkToProject: (planId: string, projectId: string) =>
    api.put(`/plans/${planId}/project`, { project_id: projectId }),

  // Legacy endpoint clears ALL memberships. Never use on a blank edit selection.
  unlinkFromProject: (planId: string) =>
    api.delete(`/plans/${planId}/project`),

  // Dependency graph
  getDependencyGraph: (planId: string) =>
    api.get<DependencyGraph>(`/plans/${planId}/dependency-graph`),

  // Wave computation
  getWaves: (planId: string) =>
    api.get<WaveComputationResult>(`/plans/${planId}/waves`),

  // Tasks in plan
  createTask: (planId: string, { dependencies, depends_on, ...data }: CreateTaskRequest) => {
    if (dependencies !== undefined && depends_on !== undefined) throw new Error('Use only depends_on')
    return api.post<Task>(`/plans/${planId}/tasks`, { ...data, depends_on: depends_on ?? dependencies })
  },

  getNextTask: (planId: string) =>
    api.get<Task | null>(`/plans/${planId}/next-task`),

  // Constraints
  listConstraints: (planId: string) =>
    api.get<Constraint[]>(`/plans/${planId}/constraints`),

  addConstraint: (
    planId: string,
    data: { constraint_type: ConstraintType; description: string; enforced_by?: string }
  ) => api.post<Constraint>(`/plans/${planId}/constraints`, data),

  updateConstraint: (constraintId: string, data: { constraint_type?: ConstraintType; description?: string; enforced_by?: string }) =>
    api.patch<void>(`/constraints/${constraintId}`, data),

  deleteConstraint: (constraintId: string) =>
    api.delete(`/constraints/${constraintId}`),

  // Commits — backend returns CommitNode[] (flat array with "hash" field)
  getCommits: async (planId: string) => {
    const raw = await api.get<{ hash: string; message: string; author: string; timestamp: string }[]>(
      `/plans/${planId}/commits`
    )
    return { items: (raw || []).map(c => ({ sha: c.hash, message: c.message, author: c.author, timestamp: c.timestamp })) }
  },

  linkCommit: (planId: string, commitSha: string) =>
    api.post(`/plans/${planId}/commits`, { commit_hash: commitSha }),

  /** Get all chat sessions linked to this plan (runner + manual + transitive) */
  getSessions: (planId: string) =>
    api.get<SessionWithLinks[]>(`/plans/${planId}/sessions`),
}
