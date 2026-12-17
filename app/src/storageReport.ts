import type { capacity } from './storageSpace'

export const categories = {
  database: 'SQLite 主库', wal: 'WAL 日志', shm: '共享索引', journal: '回滚日志',
  photo: '图片', audio: '音频播放', metadata: '音频元数据包', playback: '视频播放',
  original: '视频原片', poster: '自动封面', thumb: '视频缩略图', manifest: '音视频清单',
  plan: '已完成分片计划', temporary: '未完成上传及临时文件', other: '其他媒体目录文件',
}
export const kinds = { photo: '图片', audio: '音频', video: '视频', other: '待识别文件' }
export const states = {
  live: '发布版使用', draft: '草稿使用', history: '仅历史版本保护',
  pending: '处理中或可能仍在使用', unused: '未发现引用，需人工确认', unknown: '异常或无法判断',
}
export const reasons = {
  orphan: '磁盘图片无登记', unregistered: '引用的图片未登记', missing: '缺文件或无法安全核验',
  mismatch: '归属或登记关系异常', size: '文件大小或格式异常', manifest: '清单不可验证',
  pending: '上传或处理中间文件', stale: '至少 7 天未更新，可能仍可续传',
  unknown: '无法识别文件', owner: '无法确认作者', partial: '扫描不完整，无法判断引用',
}
export type Kind = keyof typeof kinds
export type State = keyof typeof states
export type Category = keyof typeof categories
export type Count = { count: number; bytes: number }
export type Item = {
  label: string; kind: Kind; owner: number; state: State; reason: keyof typeof reasons | ''
  bytes: number; original: number; updated: number; flags: number; works: number
}
export type Inventory = {
  categories: Partial<Record<Category, Count>>; rows: Item[]
  problems: { unsafe?: number; references?: number; links?: number }
}
export type Sample = { at: number; total: number; categories: Inventory['categories'] }
export type Owner = { id: number; total: number; original: number; pending: number; groups: Partial<Record<Kind, Count>> }
export type Report = Inventory & Sample & {
  previous?: Sample; disk: ReturnType<typeof capacity> | null
  states: Partial<Record<State, Count>>; reasons: Partial<Record<keyof typeof reasons, Count>>
  owners: Owner[]; ownerCount: number; matches: number
}

export const pageSize = 20
export const ownerSize = 8
export const day = 86400000
export function trend(current: Sample, previous?: Sample) {
  if (!previous || current.at - previous.at < day) return null
  const delta = current.total - previous.total
  return { delta, daily: delta * day / (current.at - previous.at) }
}
