import { beforeEach, expect, it, vi } from 'vitest'

const get = vi.hoisted(() => vi.fn())
vi.mock('../api', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api')>()), api: { get } }))
import { ApiError } from '../api'
import { effortRouteExists } from '../effortSupport'

beforeEach(() => get.mockReset())

it('405 = the route is there, 404 = an older server; each asked once per server and account', async () => {
  get.mockRejectedValueOnce(new ApiError(405, '')).mockRejectedValueOnce(new ApiError(404, ''))
  expect(await effortRouteExists('new')).toBe(true)
  expect(await effortRouteExists('new')).toBe(true)
  expect(await effortRouteExists('old')).toBe(false)
  expect(await effortRouteExists('old')).toBe(false)
  expect(get).toHaveBeenCalledTimes(2)
  expect(get.mock.calls[0][0]).toBe('/chat/sessions/00000000-0000-0000-0000-000000000000/effort')
})

it('a network failure says nothing and is asked again', async () => {
  get.mockRejectedValueOnce(new TypeError('offline')).mockRejectedValueOnce(new ApiError(405, ''))
  expect(await effortRouteExists('late')).toBe(false)
  expect(await effortRouteExists('late')).toBe(true)
})
