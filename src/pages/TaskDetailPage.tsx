import { AnchoredConversations } from '@/components/anchors/AnchoredConversations'
import { useUiContext } from '@/hooks/useUiContext'
import { useEffect, useState, useCallback, useMemo } from 'react'
import { useParams, useLocation } from 'react-router-dom'
import { useAtomValue } from 'jotai'
import { ClipboardList, FileCode2, Flag, FolderKanban, Link2, Pencil, Plus, Trash2, Unlink } from 'lucide-react'
import {
  EntityList,
  EntityRow,
  ErrorState,
  Facts,
  FormDialog,
  LinkEntityDialog,
  PageContainer,
  PageHeader,
  PriorityText,
  RelativeTime,
  Section,
  StatusMenu,
  StatusText,
  formatAbsolute,
  ProgressLine,
  ViewToggle,
} from '@/components/ui'
import type { ParentLink } from '@/components/ui/PageHeader'
import { LinkedDiscussions } from '@/components/discussions/LinkedDiscussions'
import { TaskModelAlias } from '@/components/tasks/TaskModelAlias'
import { tasksApi, plansApi, projectsApi, workspacesApi, decisionsApi } from '@/services'
import { useFormDialog, useLinkDialog, useToast, useWorkspaceSlug, useViewTransition, useViewMode } from '@/hooks'
import { workspacePath } from '@/utils/paths'
import { useT } from '@/i18n'
import { computeStepRefreshKey } from '@/utils/stepRefreshKey'
import { taskRefreshAtom, projectRefreshAtom, planRefreshAtom } from '@/atoms'
import { CreateStepForm, CreateDecisionForm, EditTaskForm, EditStepForm } from '@/components/forms'
import { CommitList } from '@/components/commits'
import { UniversalKanban, createStepKanbanConfig } from '@/components/kanban'
import {
  CommitShaField,
  DecisionRow,
  DetailSkeleton,
  EmptyLine,
  SectionAddButton,
  StepRow,
} from '@/components/tasks/DetailRows'
import type { TaskExecutionProject } from '@/services/tasks'
import type { Task, Step, Decision, Commit, TaskStatus, StepStatus, DecisionStatus, Project } from '@/types'

// The API response structure
interface TaskApiResponse {
  task: Task
  steps: Step[]
  decisions: Decision[]
  depends_on: string[]
  modifies_files: string[]
}

// Router state passed from referring pages (PlanDetailPage, TasksPage, etc.)
interface TaskLocationState {
  planId?: string
  planTitle?: string
  projectId?: string
  projectSlug?: string
  projectName?: string
}

export function TaskDetailPage() {
  const { t } = useT()
  const { taskId } = useParams<{ taskId: string }>()
  const { navigate } = useViewTransition()
  const location = useLocation()
  const wsSlug = useWorkspaceSlug()
  const editTaskDialog = useFormDialog()
  const editStepDialog = useFormDialog()
  const stepFormDialog = useFormDialog()
  const [editingStep, setEditingStep] = useState<Step | null>(null)
  const decisionFormDialog = useFormDialog()
  const commitFormDialog = useFormDialog()
  const linkDialog = useLinkDialog()
  const toast = useToast()
  const taskRefresh = useAtomValue(taskRefreshAtom)
  const projectRefresh = useAtomValue(projectRefreshAtom)
  const planRefresh = useAtomValue(planRefreshAtom)
  const [task, setTask] = useState<Task | null>(null)
  const [steps, setSteps] = useState<Step[]>([])
  const [decisions, setDecisions] = useState<Decision[]>([])
  const [blockers, setBlockers] = useState<Task[]>([])
  const [blocking, setBlocking] = useState<Task[]>([])
  const [commits, setCommits] = useState<Commit[]>([])
  const [commitShaInput, setCommitShaInput] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Discussions linked to this task (counted by <LinkedDiscussions>)
  const [discussionCount, setDiscussionCount] = useState<number | undefined>(undefined)

  // Parent resolution state
  const [parentPlanId, setParentPlanId] = useState<string | null>(null)
  const [parentPlanTitle, setParentPlanTitle] = useState<string | null>(null)
  const [parentProject, setParentProject] = useState<Project | null>(null)
  const [assignmentRevision, setAssignmentRevision] = useState(0)
  const [parentMilestone, setParentMilestone] = useState<{ id: string; title: string; type: 'workspace' | 'project' } | null>(null)

  const fetchData = useCallback(async () => {
    if (!taskId) return
    setError(null)
    // Only show the loading skeleton on initial load, not on WS-triggered refreshes
    const isInitialLoad = !task
    if (isInitialLoad) setLoading(true)
    try {
      // The API returns { task, steps, decisions, depends_on, modifies_files }
      const response = (await tasksApi.get(taskId)) as unknown as TaskApiResponse

      // Handle both nested and flat response structures
      const taskData = response.task || response
      setTask(taskData)
      setDecisions(response.decisions || [])

      // Fetch steps via dedicated endpoint (task.steps can have stale statuses)
      // Also fetch blockers, blocking, and commits in parallel
      const [stepsData, blockersData, blockingData, commitsData] = await Promise.all([
        tasksApi.listSteps(taskId).catch(() => [] as Step[]),
        tasksApi.getBlockers(taskId).catch(() => ({ items: [] })),
        tasksApi.getBlocking(taskId).catch(() => ({ items: [] })),
        tasksApi.getCommits(taskId).catch(() => ({ items: [] })),
      ])
      setSteps(stepsData)
      setBlockers(blockersData.items || [])
      setBlocking(blockingData.items || [])
      setCommits(commitsData.items || [])
    } catch (error) {
      console.error('Failed to fetch task:', error)
      setError(t('siteOps.taskDetail.loadFailed'))
    } finally {
      if (isInitialLoad) setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- task is a data object (would cause infinite loop)
  }, [taskId, taskRefresh, projectRefresh, planRefresh])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  // Resolve parent plan & project
  useEffect(() => {
    if (!taskId) return
    const state = location.state as TaskLocationState | null
    const controller = new AbortController()

    async function resolveParents() {
      // The server is the authority for task-specific execution placement.
      // Router state can still supply plan labels when the read is unavailable,
      // but never supplies a guessed project.
      let planId = state?.planId ?? null
      let planTitle = state?.planTitle ?? null
      let project: Project | null = null
      try {
        const place = await tasksApi.getPlace(taskId!)
        planId = place.plan_id
        planTitle = place.plan_title
        project = place.project as Project | null
      } catch {
        // A missing or invalid execution project must not become the plan default.
      }
      if (controller.signal.aborted) return
      setParentPlanId(planId)
      setParentPlanTitle(planTitle)
      setParentProject(project)

      // 3. Resolve milestone — find if this plan belongs to a milestone
      if (planId) {
        try {
          // Check workspace milestones
          const wsMilestones = await workspacesApi.listMilestones(wsSlug, { limit: 100 })
          for (const ms of wsMilestones.items || []) {
            try {
              const detail = await workspacesApi.getMilestone(ms.id)
              if (Array.isArray(detail.plans) && detail.plans.some((p: { id: string }) => p.id === planId)) {
                if (!controller.signal.aborted) {
                  setParentMilestone({ id: detail.id, title: detail.title, type: 'workspace' })
                }
                return
              }
            } catch {
              /* skip */
            }
          }

          // Check project milestones
          const planData = (await plansApi.get(planId)) as unknown as { plan?: { project_id?: string } }
          const projId = planData.plan?.project_id || (planData as unknown as { project_id?: string }).project_id
          if (projId) {
            try {
              const projMilestones = await projectsApi.listMilestones(projId, { limit: 100 })
              for (const ms of projMilestones.items || []) {
                try {
                  const detail = await projectsApi.getMilestone(ms.id)
                  if (Array.isArray(detail.plans) && detail.plans.some((p: { id: string }) => p.id === planId)) {
                    if (!controller.signal.aborted) {
                      setParentMilestone({ id: detail.milestone.id, title: detail.milestone.title, type: 'project' })
                    }
                    return
                  }
                } catch {
                  /* skip */
                }
              }
            } catch {
              /* graceful degradation */
            }
          }
        } catch {
          /* graceful degradation */
        }
      }
    }

    resolveParents()
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once on mount + when taskId changes
  }, [taskId, wsSlug, assignmentRevision, taskRefresh, planRefresh])

  const stepForm = CreateStepForm({
    onSubmit: async (data) => {
      if (!taskId) return
      const newStep = await tasksApi.addStep(taskId, data)
      setSteps((prev) => [...prev, newStep])
      toast.success(t('taskDetail.toast.stepAdded'))
    },
  })

  const decisionForm = CreateDecisionForm({
    onSubmit: async (data) => {
      if (!taskId) return
      const newDecision = await tasksApi.addDecision(taskId, data)
      setDecisions((prev) => [...prev, newDecision])
      toast.success(t('taskDetail.toast.decisionAdded'))
    },
  })

  const handleDecisionStatusChange = async (decision: Decision, newStatus: DecisionStatus) => {
    try {
      await decisionsApi.update(decision.id, { status: newStatus })
      setDecisions((prev) => prev.map((d) => (d.id === decision.id ? { ...d, status: newStatus } : d)))
      toast.success(t('taskDetail.toast.decisionStatus', { status: newStatus }))
    } catch {
      toast.error(t('taskDetail.toast.decisionStatusFailed'))
    }
  }

  const handleDeleteDecision = async (decision: Decision) => {
    await decisionsApi.delete(decision.id)
    setDecisions((prev) => prev.filter((d) => d.id !== decision.id))
    toast.success(t('taskDetail.toast.decisionDeleted'))
  }

  const [stepsViewMode, setStepsViewMode] = useViewMode()

  // Step kanban config — wraps local steps data as a fetchFn
  const stepFetchFn = useCallback(
    async (params: Record<string, unknown>) => {
      const status = params.status as string
      const items = steps.filter((s) => s.status === status)
      return { items, total: items.length, limit: 100, offset: 0 }
    },
    [steps],
  )

  const handleStepStatusChange = useCallback(async (stepId: string, newStatus: string) => {
    await tasksApi.updateStep(stepId, { status: newStatus })
    setSteps((prev) => prev.map((s) => (s.id === stepId ? { ...s, status: newStatus as StepStatus } : s)))
  }, [])

  const stepKanbanConfig = useMemo(
    () => createStepKanbanConfig({ fetchFn: stepFetchFn, onStatusChange: handleStepStatusChange }),
    [stepFetchFn, handleStepStatusChange],
  )

  const stepKanbanRefreshKey = useMemo(() => computeStepRefreshKey(steps), [steps])

  const editStepForm = EditStepForm({
    initialValues: { description: editingStep?.description ?? '', verification: editingStep?.verification },
    onSubmit: async (data) => {
      if (!editingStep) return
      await tasksApi.updateStep(editingStep.id, data)
      setSteps((prev) => prev.map((s) => (s.id === editingStep.id ? { ...s, ...data } : s)))
      toast.success(t('taskDetail.toast.stepUpdated'))
    },
  })

  const editTaskForm = EditTaskForm({
    initialValues: {
      title: task?.title ?? undefined,
      description: task?.description,
      priority: task?.priority ?? undefined,
      estimated_complexity: task?.estimated_complexity ?? undefined,
      tags: task?.tags,
    },
    onSubmit: async (data) => {
      if (!task) return
      await tasksApi.update(task.id, data)
      setTask({ ...task, ...data })
      toast.success(t('taskDetail.toast.taskUpdated'))
    },
  })

  const openAddDependency = () =>
    linkDialog.open({
      title: t('taskDetail.dialog.addDependency'),
      submitLabel: t('taskDetail.dialog.add'),
      fetchOptions: async () => {
        const data = await tasksApi.list({ limit: 100 })
        const existingIds = new Set([taskId, ...blockers.map((b) => b.id)])
        return (data.items || [])
          .filter((item) => !existingIds.has(item.id))
          .map((item) => ({ value: item.id, label: item.title || item.description || t('taskDetail.untitledShort'), description: item.status }))
      },
      onLink: async (depId) => {
        await tasksApi.addDependencies(taskId!, [depId])
        const blockersData = await tasksApi.getBlockers(taskId!).catch(() => ({ items: [] }))
        setBlockers(blockersData.items || [])
        toast.success(t('taskDetail.toast.dependencyAdded'))
      },
    })

  const openLinkCommit = () => {
    setCommitShaInput('')
    commitFormDialog.open({ title: t('taskDetail.dialog.linkCommit'), submitLabel: t('taskDetail.dialog.link'), size: 'sm' })
  }
  const openAddStep = () => stepFormDialog.open({ title: t('taskDetail.dialog.addStep') })
  const openAddDecision = () => decisionFormDialog.open({ title: t('taskDetail.dialog.addDecision'), size: 'lg' })

  useUiContext('task', task?.id, task?.title || task?.description?.slice(0, 80))

  if (error) return <ErrorState title={t('taskDetail.loadFailedTitle')} description={t('taskDetail.loadFailed')} onRetry={fetchData} />
  if (loading || !task) return <DetailSkeleton />

  const tags = task.tags || []
  const acceptanceCriteria = task.acceptance_criteria || []
  const affectedFiles = task.affected_files || []
  const completedSteps = steps.filter((s) => s.status === 'completed').length
  const stepProgress = steps.length > 0 ? (completedSteps / steps.length) * 100 : 0
  const title = task.title || task.description?.slice(0, 80) || t('taskDetail.fallbackTitle')

  // Parent links — ascending: milestone → project → plan
  const parentLinks: ParentLink[] = []
  if (parentMilestone) {
    const msPath =
      parentMilestone.type === 'project' ? `/project-milestones/${parentMilestone.id}` : `/milestones/${parentMilestone.id}`
    parentLinks.push({
      icon: Flag,
      label: parentMilestone.type === 'project' ? t('taskDetail.parent.projectMilestone') : t('taskDetail.parent.milestone'),
      name: parentMilestone.title,
      href: workspacePath(wsSlug, msPath),
    })
  }
  if (parentProject) {
    parentLinks.push({
      icon: FolderKanban,
      label: t('taskDetail.parent.project'),
      name: parentProject.name,
      href: workspacePath(wsSlug, `/projects/${parentProject.slug}`),
    })
  }
  if (parentPlanId && parentPlanTitle) {
    parentLinks.push({
      icon: ClipboardList,
      label: t('taskDetail.parent.plan'),
      name: parentPlanTitle,
      href: workspacePath(wsSlug, `/plans/${parentPlanId}`),
    })
  }

  const handleModelAliasChange = async (alias: string | null) => {
    try {
      await tasksApi.update(task.id, { model_alias: alias })
      setTask({ ...task, model_alias: alias })
      toast.success(t('taskDetail.toast.aliasUpdated'))
    } catch (err) {
      toast.error(t('taskDetail.toast.aliasFailed'))
      throw err
    }
  }

  const handleTaskStatusChange = async (newStatus: TaskStatus) => {
    try {
      await tasksApi.update(task.id, { status: newStatus })
      setTask({ ...task, status: newStatus })
      toast.success(t('tasks.toast.statusUpdated'))
    } catch {
      toast.error(t('tasks.toast.statusFailed'))
    }
  }

  const complexity =
    task.estimated_complexity || task.actual_complexity
      ? task.actual_complexity
        ? t('taskDetail.header.complexityActual', { estimated: task.estimated_complexity ?? '–', actual: task.actual_complexity })
        : t('taskDetail.header.complexity', { estimated: task.estimated_complexity ?? '–' })
      : null

  return (
    <PageContainer width="wide" className="space-y-6">
      <PageHeader
        title={title}
        entityRef={{ kind: 'task', id: task.id }}
        viewTransitionName={`task-title-${task.id}`}
        description={task.title ? task.description : undefined}
        parentLinks={parentLinks.length > 0 ? parentLinks : undefined}
        status={<StatusMenu kind="task" status={task.status} onChange={handleTaskStatusChange} />}
        meta={[
          <PriorityText key="p" priority={task.priority} />,
          task.assigned_to ? <span key="a">@{task.assigned_to}</span> : null,
          steps.length > 0 ? (
            <span key="steps" className="tabular-nums">
              {t('taskDetail.header.stepsCount', { done: completedSteps, total: steps.length })}
            </span>
          ) : null,
          complexity,
          <RelativeTime
            key="u"
            date={task.updated_at ?? task.created_at}
            prefix={task.updated_at ? t('taskDetail.header.updated') : t('taskDetail.header.created')}
          />,
        ]}
        overflowActions={[
          { label: t('taskDetail.header.edit'), icon: Pencil, onClick: () => editTaskDialog.open({ title: t('taskDetail.dialog.editTask') }) },
          { label: t('taskDetail.dialog.addStep'), icon: Plus, onClick: openAddStep },
          { label: t('taskDetail.dialog.addDecision'), icon: Plus, onClick: openAddDecision },
          { label: t('taskDetail.dialog.addDependency'), icon: Plus, onClick: openAddDependency },
          { label: t('taskDetail.dialog.linkCommit'), icon: Link2, onClick: openLinkCommit },
          {
            label: t('taskDetail.header.delete'),
            icon: Trash2,
            variant: 'danger',
            onClick: async () => {
              await tasksApi.delete(task.id)
              toast.success(t('taskDetail.toast.taskDeleted'))
              // Navigate to parent plan if known, otherwise task list
              const target = parentPlanId ? workspacePath(wsSlug, `/plans/${parentPlanId}`) : workspacePath(wsSlug, '/tasks')
              navigate(target, { type: 'back-button' })
            },
            confirm: {
              title: t('taskDetail.header.deleteTitle'),
              description: t('taskDetail.header.deleteBody'),
            },
          },
        ]}
      >
        {tags.map((tag, index) => (
          <span key={`${tag}-${index}`} className="rounded border border-white/[0.08] px-1.5 text-[11px] leading-5 text-gray-400">
            #{tag}
          </span>
        ))}
      </PageHeader>

      {/* ── Steps ── */}
      <Section
        title={t('taskDetail.steps.title')}
        count={steps.length}
        description={steps.length > 0 ? t('taskDetail.steps.completed', { done: completedSteps, total: steps.length }) : undefined}
        action={
          <>
            {steps.length > 0 && <ViewToggle value={stepsViewMode} onChange={setStepsViewMode} />}
            <SectionAddButton label={t('taskDetail.steps.add')} onClick={openAddStep} />
          </>
        }
      >
        {steps.length > 0 && <ProgressLine value={stepProgress} label={t('taskDetail.steps.progress')} className="mb-2" />}
        {steps.length === 0 ? (
          <EmptyLine>{t('taskDetail.steps.none')}</EmptyLine>
        ) : stepsViewMode === 'kanban' ? (
          <UniversalKanban config={stepKanbanConfig} refreshTrigger={stepKanbanRefreshKey} />
        ) : (
          <EntityList aria-label={t('taskDetail.steps.title')}>
            {steps.map((step, index) => (
              <StepRow
                key={step.id || index}
                step={step}
                index={index}
                onStatusChange={async (newStatus) => {
                  try {
                    await tasksApi.updateStep(step.id, { status: newStatus })
                    setSteps((prev) => prev.map((s) => (s.id === step.id ? { ...s, status: newStatus } : s)))
                    toast.success(t('taskDetail.toast.stepStatusUpdated'))
                  } catch {
                    toast.error(t('taskDetail.toast.stepFailed'))
                  }
                }}
                onEdit={() => {
                  setEditingStep(step)
                  editStepDialog.open({ title: t('taskDetail.dialog.editStep') })
                }}
                onDelete={async () => {
                  await tasksApi.deleteStep(step.id)
                  setSteps((prev) => prev.filter((s) => s.id !== step.id))
                  toast.success(t('taskDetail.toast.stepDeleted'))
                }}
              />
            ))}
          </EntityList>
        )}
      </Section>

      {/* ── Discussions ── */}
      <Section title={t('taskDetail.discussions')} count={discussionCount}>
        <LinkedDiscussions
          entity={{ type: 'task', id: task.id }}
          projectId={parentProject?.id}
          projectSlug={parentProject?.slug}
          hideCount
          onCountChange={setDiscussionCount}
          resume={{ planId: parentPlanId, taskStatuses: { [task.id]: task.status } }}
        />
      </Section>

      {/* ── Acceptance criteria ── */}
      {acceptanceCriteria.length > 0 && (
        <Section title={t('taskDetail.acceptance')} count={acceptanceCriteria.length}>
          <ul className="space-y-1.5 pl-5 list-disc marker:text-gray-500">
            {acceptanceCriteria.map((criterion, index) => (
              <li key={index} className="text-sm text-gray-300 break-words min-w-0">
                {criterion}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {/* ── Affected files ── */}
      {affectedFiles.length > 0 && (
        <Section title={t('taskDetail.affectedFiles')} count={affectedFiles.length}>
          <EntityList aria-label={t('taskDetail.affectedFiles')}>
            {affectedFiles.map((file, index) => (
              <EntityRow
                key={`${file}-${index}`}
                title={<span className="font-mono text-xs break-all">{file}</span>}
                ariaLabel={t('taskDetail.openInExplorer', { file })}
                href={workspacePath(wsSlug, `/code?file=${encodeURIComponent(file)}`)}
                leading={<FileCode2 className="w-3.5 h-3.5 text-gray-500" aria-hidden="true" />}
                chevron
              />
            ))}
          </EntityList>
        </Section>
      )}

      {/* ── Dependencies ── */}
      <Section title={t('taskDetail.dependencies.blockedBy')} count={blockers.length} action={<SectionAddButton label={t('taskDetail.dependencies.addDependency')} onClick={openAddDependency} />}>
        {blockers.length === 0 ? (
          <EmptyLine>{t('taskDetail.dependencies.noBlockers')}</EmptyLine>
        ) : (
          <EntityList aria-label={t('taskDetail.dependencies.blockedBy')}>
            {blockers.map((blocker) => (
              <DependencyRow
                key={blocker.id}
                task={blocker}
                wsSlug={wsSlug}
                onRemove={async () => {
                  await tasksApi.removeDependency(taskId!, blocker.id)
                  setBlockers((prev) => prev.filter((b) => b.id !== blocker.id))
                  toast.success(t('taskDetail.toast.dependencyRemoved'))
                }}
              />
            ))}
          </EntityList>
        )}
      </Section>

      <Section title={t('taskDetail.dependencies.blocking')} count={blocking.length}>
        {blocking.length === 0 ? (
          <EmptyLine>{t('taskDetail.dependencies.notBlocking')}</EmptyLine>
        ) : (
          <EntityList aria-label={t('taskDetail.dependencies.blocking')}>
            {blocking.map((blocked) => (
              <DependencyRow key={blocked.id} task={blocked} wsSlug={wsSlug} />
            ))}
          </EntityList>
        )}
      </Section>

      {/* ── Decisions ── */}
      <Section title={t('taskDetail.decisions.title')} count={decisions.length} action={<SectionAddButton label={t('taskDetail.decisions.add')} onClick={openAddDecision} />}>
        {decisions.length === 0 ? (
          <EmptyLine>{t('taskDetail.decisions.none')}</EmptyLine>
        ) : (
          <EntityList aria-label={t('taskDetail.decisions.title')}>
            {decisions.map((decision) => (
              <DecisionRow
                key={decision.id}
                decision={decision}
                wsSlug={wsSlug}
                onStatusChange={(status) => handleDecisionStatusChange(decision, status)}
                onDelete={() => handleDeleteDecision(decision)}
              />
            ))}
          </EntityList>
        )}
      </Section>

      {/* ── Commits ── */}
      <Section title={t('taskDetail.commits.title')} count={commits.length} action={<SectionAddButton label={t('taskDetail.commits.link')} icon={Link2} onClick={openLinkCommit} />}>
        <CommitList commits={commits} emptyMessage={t('taskDetail.commits.none')} />
      </Section>

      {/* ── Details ── */}
      <AnchoredConversations targetType="task" targetId={task.id} />

      <Section title={t('taskDetail.details.title')}>
        <Facts
          items={[
            { label: t('taskDetail.details.status'), value: <StatusText kind="task" status={task.status} /> },
            { label: t('taskDetail.details.priority'), value: task.priority != null ? String(task.priority) : undefined },
            { label: t('taskDetail.details.assignedTo'), value: task.assigned_to },
            { label: t('taskDetail.details.estComplexity'), value: task.estimated_complexity != null ? String(task.estimated_complexity) : undefined },
            { label: t('taskDetail.details.actualComplexity'), value: task.actual_complexity != null ? String(task.actual_complexity) : undefined },
            { label: t('taskDetail.details.plan'), value: parentPlanTitle ?? undefined },
            { label: t('taskDetail.details.created'), value: formatAbsolute(task.created_at) },
            { label: t('taskDetail.details.updated'), value: task.updated_at ? formatAbsolute(task.updated_at) : undefined },
            { label: t('taskDetail.details.started'), value: task.started_at ? formatAbsolute(task.started_at) : undefined },
            { label: t('taskDetail.details.completed'), value: task.completed_at ? formatAbsolute(task.completed_at) : undefined },
            { label: t('taskDetail.details.id'), value: <span className="font-mono text-xs text-gray-400 break-all">{task.id}</span> },
          ]}
        />
        <TaskProjectEditor key={task.id} taskId={task.id} disabled={task.status === 'in_progress'}
          revision={`${taskRefresh}:${planRefresh}`} onSaved={() => setAssignmentRevision(n => n + 1)} />
        <TaskModelAlias value={task.model_alias} onChange={handleModelAliasChange} />
      </Section>

      {/* ENTITY_GRAPH_SLOT entity_type="task" entity_id={task.id} */}

      <FormDialog {...editStepDialog.dialogProps} onSubmit={editStepForm.submit}>
        {editStepForm.fields}
      </FormDialog>
      <FormDialog {...editTaskDialog.dialogProps} onSubmit={editTaskForm.submit}>
        {editTaskForm.fields}
      </FormDialog>
      <FormDialog {...stepFormDialog.dialogProps} onSubmit={stepForm.submit}>
        {stepForm.fields}
      </FormDialog>
      <FormDialog {...decisionFormDialog.dialogProps} onSubmit={decisionForm.submit}>
        {decisionForm.fields}
      </FormDialog>
      <FormDialog
        {...commitFormDialog.dialogProps}
        onSubmit={async () => {
          const sha = commitShaInput.trim()
          if (!sha || !taskId) return false
          await tasksApi.linkCommit(taskId, sha)
          toast.success(t('taskDetail.toast.commitLinked'))
          setCommitShaInput('')
          fetchData()
        }}
      >
        <CommitShaField value={commitShaInput} onChange={setCommitShaInput} entity="task" />
      </FormDialog>
      <LinkEntityDialog {...linkDialog.dialogProps} />
    </PageContainer>
  )
}

// ── Dependency row ──────────────────────────────────────────────────────

function DependencyRow({ task, wsSlug, onRemove }: { task: Task; wsSlug: string; onRemove?: () => Promise<void> }) {
  const { t } = useT()
  const title = task.title || task.description || t('taskDetail.untitled')
  return (
    <EntityRow
      title={title}
      entityRef={{ kind: 'task', id: task.id }}
      href={workspacePath(wsSlug, `/tasks/${task.id}`)}
      muted={task.status === 'completed'}
      meta={[
        <StatusText key="s" kind="task" status={task.status} />,
        <PriorityText key="p" priority={task.priority} />,
      ]}
      actions={
        onRemove
          ? [
              {
                label: t('taskDetail.dependencies.unlink'),
                icon: Unlink,
                variant: 'danger',
                onClick: onRemove,
                confirm: {
                  title: t('taskDetail.dependencies.unlinkTitle'),
                  description: t('taskDetail.dependencies.unlinkBody', { title }),
                  confirmLabel: t('taskDetail.dependencies.unlink'),
                },
              },
            ]
          : undefined
      }
      chevron={!onRemove}
    />
  )
}


/** The choice is applied explicitly and re-read after the acknowledged mutation. */
function TaskProjectEditor({ taskId, disabled, revision, onSaved }: {
  taskId: string
  disabled: boolean
  revision: string
  onSaved: () => void
}) {
  const { t } = useT()
  const [state, setState] = useState<TaskExecutionProject | null>(null)
  const [chosen, setChosen] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    tasksApi.getExecutionProject(taskId).then(value => {
      if (!active) return
      setState(value)
      setChosen(value.project_id ?? '')
      setError('')
    }).catch(err => {
      if (active) {
        setState(null)
        setError(String(err))
      }
    })
    return () => { active = false }
  }, [taskId, revision])
  const save = async () => {
    if (!state || busy || disabled) return
    setBusy(true)
    setError('')
    try {
      if (chosen) await tasksApi.setExecutionProject(taskId, chosen)
      else await tasksApi.clearExecutionProject(taskId)
      const current = await tasksApi.getExecutionProject(taskId)
      setState(current)
      setChosen(current.project_id ?? '')
      onSaved()
    } catch (err) {
      // No success without re-reading the acknowledged value.
      setError(String(err))
    } finally {
      setBusy(false)
    }
  }
  const invalidOverride = state?.project_id && !state.projects.some(p => p.id === state.project_id)
  const selected = state?.projects.find(p => p.id === state.effective_project_id)
  return (
    <div className="space-y-2 py-2">
      <label className="block text-sm" htmlFor={`execution-project-${taskId}`}>{t('forms.executionProject')}</label>
      {state && <>
        <select id={`execution-project-${taskId}`} className="w-full rounded border p-2 bg-transparent"
          value={chosen} disabled={disabled || busy} onChange={event => setChosen(event.target.value)}>
          <option value="">{t('forms.inheritExecutionProject')}</option>
          {invalidOverride && <option value={state.project_id!} disabled>{t('forms.invalidExecutionProject')}</option>}
          {state.projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
        </select>
        <p className="text-sm">{selected?.name ?? t('forms.invalidExecutionProject')}</p>
        <button type="button" className="rounded border px-3 py-1 text-sm disabled:opacity-50"
          disabled={disabled || busy || chosen === (state.project_id ?? '')}
          onClick={() => void save()}>{t('forms.saveExecutionProject')}</button>
      </>}
      {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
    </div>
  )
}
