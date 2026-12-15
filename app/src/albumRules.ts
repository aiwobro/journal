// Never store populated CMS documents, URLs or EXIF in the edition.
export type Frame = { id: number; caption?: string; place?: string; taken?: string; cover?: boolean }
export function albumPhotos(input: unknown): Frame[] | null {
  if (!Array.isArray(input) || input.length > 80) return null
  const ids = new Set<number>()
  const photos: Frame[] = []
  let cover = false
  for (const row of input) {
    if (!row || !Number.isSafeInteger(row.id) || row.id <= 0 || ids.has(row.id)) return null
    ids.add(row.id)
    const item: Frame = { id: row.id }
    for (const key of ['caption','place','taken'] as const) {
      const value = row[key]
      if (value == null || value === '') continue
      if (typeof value !== 'string' || value.length > (key === 'caption' ? 160 : 80)) return null
      if (key === 'taken' && (!/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d)?$/.test(value) ||
          !Number.isFinite(Date.parse(value+'Z')) || !new Date(value+'Z').toISOString().startsWith(value))) return null
      item[key] = value
    }
    if (row.cover === true) {
      if (cover) return null
      cover = item.cover = true
    }
    photos.push(item)
  }
  return photos
}
export const coverOf = (photos: Frame[]) => photos.find(f => f.cover) ?? photos[0]
