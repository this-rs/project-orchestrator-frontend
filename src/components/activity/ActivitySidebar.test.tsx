import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { ActivitySidebar } from './ActivitySidebar'

it('says each status in words, and not the name of its text', () => {
  const nothing = vi.fn()
  render(
    <ActivitySidebar categories={[]} onToggleCategory={nothing} statuses={['failed']} onToggleStatus={nothing} pulse={false} onTogglePulse={nothing} />,
  )
  for (const words of ['Running', 'Queued', 'Done', 'Failed', 'Cancelled']) {
    expect(screen.getByRole('button', { name: words })).toBeTruthy()
  }
  expect(screen.queryByText(/activity\.status/)).toBeNull()
})
