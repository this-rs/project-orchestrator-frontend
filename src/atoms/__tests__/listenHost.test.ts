import { describe, expect, it } from 'vitest'
import { defaultSetupConfig, isValidListenHost } from '../setup'

describe('listen address of the desktop HTTP server', () => {
  it.each(['127.0.0.1', '0.0.0.0', '192.168.1.20', '::1', '::', 'fe80::1', '[::1]'])('accepts %s', (h) => {
    expect(isValidListenHost(h)).toBe(true)
  })
  it.each(['', 'localhost', '256.0.0.1', '1.2.3', 'example.com', ':::'])('refuses %j', (h) => {
    expect(isValidListenHost(h)).toBe(false)
  })
  it('starts closed, on loopback', () => {
    expect(defaultSetupConfig.httpEnabled).toBe(false)
    expect(defaultSetupConfig.httpBindAddr).toBe('127.0.0.1')
  })
})
