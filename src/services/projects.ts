import { api, buildQuery } from './api'
import { calendarInstant } from './calendarDate'
import { rememberSlugs } from '@/refs/slugRegistry'
import type {
  Project,
  Plan,
  Milestone,
  Release,
  ProjectRoadmap,
  ProjectMilestoneDetail,
  PaginatedResponse,
  CreateProjectRequest,
  ProjectProfile,
  CreateMilestoneRequest,
  CreateReleaseRequest,
  MilestoneProgress,
  SyncGoesOn,
  SyncResult,
} from '@/types'

interface ListParams {
  limit?: number
  offset?: number
  search?: string
  sort_by?: string
  sort_order?: 'asc' | 'desc'
}

export const projectsApi = {
  // Projects
  list: (params: ListParams = {}) =>
    api.get<PaginatedResponse<Project>>(`/projects${buildQuery(params)}`).then((r) => (rememberSlugs('project', r?.items), r)),

  // Every project visible to the authenticated caller, not only page one.
  listAll: async (): Promise<Project[]> => {
    const projects = new Map<string, Project>()
    let offset = 0
    for (;;) {
      const page = await projectsApi.list({ limit: 100, offset, sort_by: 'name', sort_order: 'asc' })
      for (const project of page.items) projects.set(project.id, project)
      offset += page.items.length
      if (offset >= page.total || page.has_more === false) return [...projects.values()]
      if (page.items.length === 0) throw new Error('Incomplete project page')
    }
  },

  get: (slug: string, signal?: AbortSignal) => api.get<Project>(`/projects/${slug}`, signal).then((p) => (rememberSlugs('project', [p]), p)),

  create: (data: CreateProjectRequest) =>
    api.post<Project>('/projects', data),

  /** `root_path: ''` clears the folder (a project turned into `work`). */
  update: (
    slug: string,
    data: { name?: string; description?: string | null; root_path?: string; profile?: ProjectProfile },
  ) => {
    // The slug names the resource. It cannot be changed by this endpoint.
    const { name, description, root_path, profile } = data
    return api.patch<void>(`/projects/${slug}`, { name, description, root_path, profile })
  },

  delete: (slug: string) => api.delete(`/projects/${slug}`),

  sync: (slug: string) => api.post<SyncResult | SyncGoesOn>(`/projects/${slug}/sync`),

  listPlans: (projectSlug: string, params: { status?: string; limit?: number; offset?: number } = {}) =>
    api.get<PaginatedResponse<Plan>>(`/plans${buildQuery({ ...params, project_slug: projectSlug })}`),

  getRoadmap: (projectId: string, signal?: AbortSignal) =>
    api.get<ProjectRoadmap>(`/projects/${projectId}/roadmap`, signal),

  // Milestones
  listMilestones: (projectId: string, params: { status?: string; limit?: number; offset?: number } = {}) =>
    api.get<PaginatedResponse<Milestone>>(`/projects/${projectId}/milestones${buildQuery(params)}`),

  createMilestone: (projectId: string, { title, description, target_date }: CreateMilestoneRequest) =>
    api.post<Milestone>(`/projects/${projectId}/milestones`, { title, description, target_date: calendarInstant(target_date) }),

  getMilestone: (milestoneId: string) =>
    api.get<ProjectMilestoneDetail>(
      `/milestones/${milestoneId}`
    ),

  updateMilestone: async (milestoneId: string, data: Partial<{ title: string; description: string; status: string; target_date: string }>): Promise<void> => {
    await api.patch<void>(`/milestones/${milestoneId}`, { ...data, target_date: calendarInstant(data.target_date) })
  },

  addTaskToMilestone: (milestoneId: string, taskId: string) =>
    api.post(`/milestones/${milestoneId}/tasks`, { task_id: taskId }),

  getMilestoneProgress: (milestoneId: string) =>
    api.get<MilestoneProgress>(`/milestones/${milestoneId}/progress`),

  linkPlanToMilestone: (milestoneId: string, planId: string) =>
    api.post<{ linked: boolean }>(`/milestones/${milestoneId}/plans`, { plan_id: planId }),

  unlinkPlanFromMilestone: (milestoneId: string, planId: string) =>
    api.delete<{ unlinked: boolean }>(`/milestones/${milestoneId}/plans/${planId}`),

  // Releases
  listReleases: (projectId: string, params: { status?: string; limit?: number; offset?: number } = {}) =>
    api.get<PaginatedResponse<Release>>(`/projects/${projectId}/releases${buildQuery(params)}`),

  createRelease: (projectId: string, data: CreateReleaseRequest) =>
    api.post<Release>(`/projects/${projectId}/releases`, { ...data, target_date: calendarInstant(data.target_date) }),

  getRelease: (releaseId: string) =>
    api.get<Release & { tasks: { id: string; title: string; status: string }[]; commits: { sha: string; message: string }[] }>(
      `/releases/${releaseId}`
    ),

  updateRelease: async (releaseId: string, data: Partial<{ title: string; description: string; status: string; target_date: string; released_at: string }>): Promise<void> => {
    await api.patch<void>(`/releases/${releaseId}`, { ...data, target_date: calendarInstant(data.target_date), released_at: calendarInstant(data.released_at) })
  },

  addTaskToRelease: (releaseId: string, taskId: string) =>
    api.post(`/releases/${releaseId}/tasks`, { task_id: taskId }),
}
