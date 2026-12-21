import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Router } from 'vue-router'
import { goBackOrHome } from './navigation'

function fakeRouter() {
  return {
    back: vi.fn(),
    push: vi.fn(),
    resolve: vi.fn((path: string) => ({
      path,
      matched: path === '/outside' ? [] : [{}],
    })),
  } as unknown as Router & {
    back: ReturnType<typeof vi.fn>
    push: ReturnType<typeof vi.fn>
    resolve: ReturnType<typeof vi.fn>
  }
}

describe('goBackOrHome', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/view/plant-demo')
  })

  it('uses browser history when a previous HMI route exists', () => {
    window.history.replaceState({ back: '/' }, '', '/view/plant-demo')
    const router = fakeRouter()

    goBackOrHome(router)

    expect(router.back).toHaveBeenCalledOnce()
    expect(router.push).not.toHaveBeenCalled()
  })

  it('uses the fallback for a direct/deep-linked page', () => {
    const router = fakeRouter()

    goBackOrHome(router, '/screens3d')

    expect(router.back).not.toHaveBeenCalled()
    expect(router.push).toHaveBeenCalledWith('/screens3d')
  })

  it('does not navigate back into login or outside the HMI route table', () => {
    const login = fakeRouter()
    window.history.replaceState({ back: '/login' }, '', '/view/plant-demo')
    goBackOrHome(login)
    expect(login.back).not.toHaveBeenCalled()
    expect(login.push).toHaveBeenCalledWith('/')

    const outside = fakeRouter()
    window.history.replaceState({ back: '/outside' }, '', '/view/plant-demo')
    goBackOrHome(outside, '/screens3d')
    expect(outside.back).not.toHaveBeenCalled()
    expect(outside.push).toHaveBeenCalledWith('/screens3d')
  })
})
