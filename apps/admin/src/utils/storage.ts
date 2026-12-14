/**
 * localStorage 读写封装
 * 统一 try/catch，兼容浏览器隐私模式、存储空间已满等异常场景，
 * 存储失败时不影响主流程（例如只影响下次刷新后的登录态恢复）。
 */

/** 读取字符串值，不存在或异常时返回空字符串 */
export function read(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

/** 写入字符串值 */
export function write(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // 忽略存储异常，避免影响当前操作
  }
}

/** 读取 JSON 并反序列化，解析失败时返回 null */
export function readJSON<T>(key: string): T | null {
  const raw = read(key)
  if (!raw) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

/** 序列化后写入 */
export function writeJSON(key: string, value: unknown): void {
  try {
    write(key, JSON.stringify(value))
  } catch {
    // 忽略序列化异常（正常业务数据不会出现循环引用）
  }
}

/** 删除指定键 */
export function remove(key: string): void {
  try {
    window.localStorage.removeItem(key)
  } catch {
    // 忽略存储异常
  }
}
