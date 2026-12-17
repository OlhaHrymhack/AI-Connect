import { expect, it, vi } from 'vitest'
import { createGuide } from '../../src/features/onboarding/model'

it('reads after mount, saves only on completion and replays from step one', () => {
  const storage = { getItem: vi.fn(), setItem: vi.fn() }
  const guide = createGuide({ value: false }, () => storage)
  expect(storage.getItem).not.toHaveBeenCalled()
  guide.restore()
  expect(guide.step.value).toBe(1)
  guide.advance()
  guide.advance()
  expect(guide.step.value).toBe(3)
  expect(storage.setItem).not.toHaveBeenCalled()
  guide.advance()
  expect(guide.step.value).toBe(0)
  expect(storage.setItem).toHaveBeenCalledWith('ai-connect:onboarding-v1', '1')
  guide.advance()
  expect(guide.step.value).toBe(1)
})

it('remembers dismissal in the same tab when storage access throws', () => {
  const tab = { value: false }
  const blocked = (): never => { throw new Error('blocked') }
  const guide = createGuide(tab, blocked)
  guide.restore()
  expect(guide.step.value).toBe(1)
  guide.dismiss()
  const remounted = createGuide(tab, blocked)
  remounted.restore()
  expect(remounted.step.value).toBe(0)
})
