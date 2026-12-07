/**
 * W10 自适应缩放（宿主层）：设计分辨率画布在任意视口等比 contain 缩放并居中。
 * 纯数学——ViewView 的 ResizeObserver 消费；设计尺寸来自画面 doc 的 canvasCfg。
 * 对 maotu 零改动：缩放施加在宿主 wrapper（translate 居中 + scale），MtPreview 内部保持 scale=1。
 */
export function computeFitScale(designW: number, designH: number, viewW: number, viewH: number): number {
  if (!(designW > 0) || !(designH > 0) || !(viewW > 0) || !(viewH > 0)) return 1
  return Math.min(viewW / designW, viewH / designH)
}

export interface FitBox { x: number; y: number; w: number; h: number }

/**
 * 内容包围盒（R50 观感一致）：扫画面里所有可见图元的 binfo，取并集。
 * 与「整张画布 contain」的区别——并排半宽下 1280×800 画布只占 0.49 倍、上下各留大片
 * letterbox；按内容取景后只缩图元群，2D 与 3D 都几乎铺满各自 pane。
 *
 * 不投影的图元（hide=true）跳过；group 的子图元 binfo 是相对百分比，顶层 binfo 已覆盖其区域，
 * 所以只扫顶层即可。空画面回退整张画布。
 */
export function contentBoxOf(doc: { canvasCfg?: { width?: number; height?: number }; json?: unknown[] }): FitBox {
  const full = { x: 0, y: 0, w: Math.max(1, Number(doc?.canvasCfg?.width) || 800), h: Math.max(1, Number(doc?.canvasCfg?.height) || 600) }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  const walk = (items: unknown[]): void => {
    for (const raw of items) {
      if (!raw || typeof raw !== 'object') continue
      const it = raw as { hide?: unknown; binfo?: { left?: number; top?: number; width?: number; height?: number }; children?: unknown[] }
      if (it.hide === true) continue
      const b = it.binfo
      if (b && Number.isFinite(b.left) && Number.isFinite(b.top) && Number.isFinite(b.width) && Number.isFinite(b.height)) {
        x0 = Math.min(x0, b.left!); y0 = Math.min(y0, b.top!)
        x1 = Math.max(x1, b.left! + b.width!); y1 = Math.max(y1, b.top! + b.height!)
      }
      if (Array.isArray(it.children)) walk(it.children)
    }
  }
  walk(Array.isArray(doc?.json) ? doc.json : [])
  if (!Number.isFinite(x0) || x1 <= x0 || y1 <= y0) return full
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/** 按内容包围盒 contain：返回缩放比与让内容居中的平移量（像素，作用于宿主 stage wrapper） */
export function computeContentFit(box: FitBox, viewW: number, viewH: number, pad = 16): { scale: number; tx: number; ty: number } {
  if (!(box.w > 0) || !(box.h > 0) || !(viewW > 0) || !(viewH > 0)) return { scale: 1, tx: 0, ty: 0 }
  const scale = Math.min((viewW - pad * 2) / box.w, (viewH - pad * 2) / box.h)
  const cx = box.x + box.w / 2
  const cy = box.y + box.h / 2
  return { scale, tx: viewW / 2 - cx * scale, ty: viewH / 2 - cy * scale }
}
