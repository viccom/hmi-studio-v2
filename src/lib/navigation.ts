import type { Router } from 'vue-router'

/** 浏览器历史里是否有一个可回到的 HMI 内部页面（登录页/站外地址不作为返回目标）。 */
export function canGoBackInHmi(router: Router): boolean {
  const state = window.history.state as { back?: unknown } | null
  const back = state?.back
  if (typeof back !== 'string' || back.length === 0) return false
  try {
    const target = router.resolve(back)
    return target.matched.length > 0 && target.path !== '/login'
  } catch {
    return false
  }
}

/**
 * Return to the previous HMI route, or to `fallback` when the page was opened
 * directly (a deep link has no usable `history.state.back`).
 */
export function goBackOrHome(router: Router, fallback = '/'): void {
  if (canGoBackInHmi(router)) {
    router.back()
    return
  }
  void router.push(fallback)
}
