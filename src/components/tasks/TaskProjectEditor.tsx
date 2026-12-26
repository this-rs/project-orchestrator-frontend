import { useEffect, useState } from 'react'
import { useT } from '@/i18n'
import { tasksApi, type TaskExecutionProject } from '@/services/tasks'

/** The choice is applied explicitly and re-read after the acknowledged mutation. */
export function TaskProjectEditor({ taskId, disabled, revision, onSaved }: {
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
      if (current.project_id !== (chosen || null)) {
        setError(t('forms.executionProjectNotSaved'))
        return
      }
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
