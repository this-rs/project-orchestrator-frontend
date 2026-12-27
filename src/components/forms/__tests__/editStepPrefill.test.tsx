import { useLayoutEffect, useRef, useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { EditStepForm } from '../EditStepForm'

const step = { description: 'Review leptos', verification: 'Check the graph leptos' }
const firstPaint = vi.fn()
const submit = vi.fn().mockResolvedValue(undefined)

function Editor() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const form = EditStepForm({ initialValues: { description: '' }, onSubmit: submit })
  useLayoutEffect(() => {
    if (open) firstPaint(ref.current?.querySelector('input')?.value)
  }, [open])
  return <>
    <button onClick={() => { form.reset(step); setOpen(true) }}>open</button>
    <button onClick={() => { form.reset({ description: 'second' }); setOpen(true) }}>second</button>
    <button onClick={() => setOpen(false)}>cancel</button>
    {open && <div ref={ref}>{form.fields}<button onClick={() => void form.submit()}>save</button></div>}
  </>
}

it('preloads the saved verification before paint and discards cancelled edits', () => {
  render(<Editor />)
  const click = (name: string) => fireEvent.click(screen.getByText(name))
  const verification = () => screen.getByLabelText('Verification') as HTMLInputElement
  click('open')
  expect(firstPaint).toHaveBeenLastCalledWith(step.verification)
  fireEvent.change(verification(), { target: { value: 'cancelled' } })
  click('cancel')
  click('open')
  expect(verification().value).toBe(step.verification)
  fireEvent.change(verification(), { target: { value: '' } })
  click('save')
  expect(submit).toHaveBeenCalledExactlyOnceWith({ description: step.description, verification: '' })
  click('cancel')
  click('second')
  expect(firstPaint).toHaveBeenLastCalledWith('')
})
