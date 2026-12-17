// Never infer the public origin or the Secure flag from client/proxy headers.
export function adminOrigin(value = 'https://nihao.keqiao.wang') {
  const url = new URL(value)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (value !== url.origin || !(url.protocol === 'https:' || (local && url.protocol === 'http:'))) {
    throw Error('SITE_ADMIN_ORIGIN 必须为 HTTPS 源（仅本机回环可用 HTTP），不带路径和尾斜杠')
  }
  return url.origin
}

export const origin = adminOrigin(process.env.SITE_ADMIN_ORIGIN)
export const adminCookies = { sameSite: 'Strict' as const, secure: origin.startsWith('https:') }

export function validAdminWrite(headers: Headers, login: boolean) {
  const source = headers.get('origin')
  const site = headers.get('sec-fetch-site')
  if (site && site !== 'same-origin') return false
  if (source !== null) return source === origin
  // Non-browser JWT clients do not rely on ambient credentials.
  return !login && !headers.has('cookie')
}

export function validMemberPassword(value: unknown) {
  return typeof value === 'string' && value.trim().length >= 16 && value.length <= 128
}

// Payload errors may contain database values, request headers or nested causes.
export function safeError(err: unknown) {
  const status = (err as { status?: unknown } | null)?.status
  return { status: typeof status === 'number' ? status : 500 }
}
