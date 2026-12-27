import { api, buildQuery } from './api'
import { listed, taskOf } from './shapes'
import type { PlanProject } from './plans'
import type {
  Task,
  TaskWithPlan,
  TaskDetails,
  Step,
  Decision,
  StepProgress,
  PaginatedResponse,
  UpdateTaskRequest,
  SessionWithLinks,
} from '@/types'

interface ListParams {
  plan_id?: string
  status?: string
  priority_min?: number
  priority_max?: number
  tags?: string
  assigned_to?: string
  limit?: number
  offset?: number
  sort_by?: string
  sort_order?: 'asc' | 'desc'
  /** Filter tasks by workspace (all projects in the workspace) */
  workspace_slug?: string
  /** Filter tasks by project */
  project_id?: string
}

export interface TaskExecutionProject {
  project_id: string | null
  effective_project_id: string | null
  projects: PlanProject[]
}

export interface TaskPlace {
  task_id: string
  plan_id: string
  plan_title: string
  project: PlanProject | null
}

export const tasksApi = {
  // Tasks
  list: (params: ListParams = {}) =>
    api.get<PaginatedResponse<TaskWithPlan>>(`/tasks${buildQuery(params)}`),

  get: async (taskId: string): Promise<TaskDetails> =>
    taskOf(await api.get<Parameters<typeof taskOf>[0]>(`/tasks/${taskId}`)),

  update: async (taskId: string, data: UpdateTaskRequest): Promise<void> => {
    await api.patch<void>(`/tasks/${taskId}`, { ...data, model_alias: data.model_alias === null ? '' : data.model_alias })
  },

  delete: (taskId: string) => api.delete(`/tasks/${taskId}`),

  getPlace: (taskId: string) => api.get<TaskPlace>(`/tasks/${taskId}/plan`),
  getExecutionProject: (taskId: string) => api.get<TaskExecutionProject>(`/tasks/${taskId}/execution-project`),
  setExecutionProject: (taskId: string, projectId: string) =>
    api.put(`/tasks/${taskId}/execution-project`, { project_id: projectId }),
  clearExecutionProject: (taskId: string) =>
    api.delete(`/tasks/${taskId}/execution-project`),

  // Dependencies
  addDependencies: (taskId: string, dependencyIds: string[]) =>
    api.post(`/tasks/${taskId}/dependencies`, { depends_on: dependencyIds }),

  removeDependency: (taskId: string, dependencyId: string) =>
    api.delete(`/tasks/${taskId}/dependencies/${dependencyId}`),

  getBlockers: async (taskId: string) => listed(await api.get<Task[]>(`/tasks/${taskId}/blockers`)),

  getBlocking: async (taskId: string) => listed(await api.get<Task[]>(`/tasks/${taskId}/blocking`)),

  // Steps
  listSteps: (taskId: string) =>
    api.get<Step[]>(`/tasks/${taskId}/steps`),

  addStep: (taskId: string, data: { description: string; verification?: string }) =>
    api.post<Step>(`/tasks/${taskId}/steps`, data),

  updateStep: async (stepId: string, data: string | { status?: string; description?: string; verification?: string }): Promise<void> => {
    await api.patch<void>(`/steps/${stepId}`, typeof data === 'string' ? { status: data } : data)
  },

  deleteStep: (stepId: string) => api.delete(`/steps/${stepId}`),

  getStepProgress: (taskId: string) =>
    api.get<StepProgress>(`/tasks/${taskId}/steps/progress`),

  // Decisions
  addDecision: (
    taskId: string,
    data: {
      description: string
      rationale: string
      alternatives?: string[]
      chosen_option?: string
    }
  ) => api.post<Decision>(`/tasks/${taskId}/decisions`, data),

  // Commits — backend returns CommitNode[] (flat array with "hash" field)
  getCommits: async (taskId: string) => {
    const raw = await api.get<{ hash: string; message: string; author: string; timestamp: string }[]>(
      `/tasks/${taskId}/commits`
    )
    return { items: (raw || []).map(c => ({ sha: c.hash, message: c.message, author: c.author, timestamp: c.timestamp })) }
  },

  linkCommit: (taskId: string, commitSha: string) =>
    api.post(`/tasks/${taskId}/commits`, { commit_hash: commitSha }),

  // Context & Prompt (for agent execution)
  getContext: (planId: string, taskId: string) =>
    api.get<{
      task: Task
      steps: Step[]
      constraints: { constraint_type: string; description: string }[]
      decisions: Decision[]
      target_files: {
        path: string
        language: string
        symbols: string[]
        dependent_files: string[]
        dependencies: string[]
      }[]
      similar_code: { path: string; snippet: string; relevance: number }[]
    }>(`/plans/${planId}/tasks/${taskId}/context`),

  getPrompt: (planId: string, taskId: string) =>
    api.get<{ prompt: string }>(`/plans/${planId}/tasks/${taskId}/prompt`),

  /** Get all chat sessions linked to this task */
  getSessions: (taskId: string) =>
    api.get<SessionWithLinks[]>(`/tasks/${taskId}/sessions`),
}
