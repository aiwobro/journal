export type Identity = 'visitor' | 'author' | 'admin'
export type Remark = {
  id: number; nickname: string; kind: Identity; message: string; date: string
}
export type Thread = Remark & { replies: Remark[]; more: boolean }
export type Discussion = { items: Thread[]; more: boolean }

const forbidden = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b\u202a-\u202e\u2066-\u2069\ufeff]/u
const reserved = /站主|管理员|作者|官方|博主|admin|moderator|author/i
const links = /(?:[a-z]+:\/\/|www\.|<\/?[a-z!]|javascript:)/i

export function commentError(nickname: string, message: string, visitor: boolean, label = '评论') {
  if (visitor) {
    const name = nickname.normalize('NFKC')
    if (!name.trim() || nickname.length > 24 || !/^[\p{L}\p{M}\p{N} ·._-]+$/u.test(name)) {
      return '昵称限 1–24 个字符，请使用文字、数字或简单分隔符。'
    }
    if (reserved.test(name.replace(/[ ·._-]/g,''))) return '请使用个人昵称，不要冒用站内身份。'
  }
  if (!message.trim() || message.length > 1000 || message.split('\n').length > 30) {
    return label + '请写 1–1000 个字符，最多 30 行。'
  }
  if (forbidden.test(message) || links.test(message.normalize('NFKC'))) return '只支持纯文字，请移除链接、HTML 或控制字符。'
  return ''
}

// No visitor identifier or client-provided network header. Only short-lived keyed fingerprints.
export function commentBudget() {
  let recent: { article: number; digest: string; at: number }[] = []
  return (article: number, digest: string, at = Date.now()) => {
    recent = recent.filter(row => at - row.at < 60000)
    if (recent.some(row => row.digest === digest)) return 'duplicate'
    if (recent.length >= 40 || recent.filter(row => row.article === article).length >= 10) return 'busy'
    recent.push({ article, digest, at })
    return 'ok'
  }
}
