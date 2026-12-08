/**
 * spec 导出/导入（2026-12-08 方案 §7，P4）。
 *
 * 格式：`{ "version": 1, "specs": [ … ] }`（单件就是数组长度 1；也接受裸 spec 对象）。
 * 导入前逐件跑 `validateSpec`：**有错误的件跳过并回报原因**，合法的照常入库（不整包失败）。
 * 本机存储的边界不变：导入只写本机 localStorage，跨机器靠导出文件。
 */
import { validateSpec } from './spec-validate'
import { SPEC_VERSION, type TwinModelSpec } from './spec-types'

export interface SpecImportResult {
  specs: TwinModelSpec[]
  errors: string[]
}

function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

/** 把一段 JSON 文本解析成合法 spec 列表；结构不对/校验有错都进 errors */
export function parseSpecBundle(text: string): SpecImportResult {
  const errors: string[] = []
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { specs: [], errors: ['不是有效的 JSON 文件'] }
  }

  let raw: unknown[]
  if (Array.isArray(data)) {
    raw = data
  } else if (isObject(data) && Array.isArray(data.specs)) {
    if (data.version !== SPEC_VERSION) errors.push(`版本不支持（${String(data.version)}，期望 ${SPEC_VERSION}）`)
    raw = data.specs
  } else if (isObject(data) && Array.isArray(data.parts)) {
    raw = [data]
  } else {
    return { specs: [], errors: ['不是模型文件：期望 {version, specs:[…]} 或单个 spec'] }
  }

  const specs: TwinModelSpec[] = []
  const seen = new Set<string>()
  for (const [i, one] of raw.entries()) {
    if (!isObject(one) || typeof one.id !== 'string' || !Array.isArray(one.parts)) {
      errors.push(`第 ${i + 1} 件不是 spec（缺 id / parts）`)
      continue
    }
    const spec = one as unknown as TwinModelSpec
    if (seen.has(spec.id)) {
      errors.push(`「${spec.name || spec.id}」id 重复（${spec.id}）`)
      continue
    }
    seen.add(spec.id)
    const v = validateSpec(spec, specs)
    if (v.errors.length) {
      errors.push(`「${spec.name || spec.id}」被跳过：${v.errors[0]}`)
      continue
    }
    specs.push({ ...spec, version: SPEC_VERSION })
  }
  return { specs, errors }
}
