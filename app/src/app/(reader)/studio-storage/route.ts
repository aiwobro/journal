import { execFile } from 'node:child_process'
import path from 'node:path'
import { promisify } from 'node:util'
import { getPayload } from 'payload'
import config, { dataDir } from '@payload-config'
import { origin } from '../../../adminAuth'
import { checkedDirectory, mediaPolicy } from '../../../mediaFiles'
import { diskSpace } from '../../../storageSpace'
import { day, kinds, ownerSize, pageSize, states, type Count, type Inventory, type Owner,
  type Report, type Sample } from '../../../storageReport'

const reply = (status: number, data?: Report) => data
  ? Response.json(data, { status, headers: mediaPolicy })
  : new Response(null, { status, headers: mediaPolicy })

type Cache = { started: number; pending?: Promise<Report>; report?: Report; samples: Sample[] }
// Next routes can have separate module instances. One process, one scanner.
const shared = globalThis as typeof globalThis & { shanwaiStorage?: Cache }
const cache: Cache = shared.shanwaiStorage ??= { started: 0, samples: [] }

function add<K extends string>(buckets: Partial<Record<K, Count>>, key: K, bytes: number) {
  const value = buckets[key] ??= { bytes: 0, count: 0 }
  value.count++
  value.bytes += bytes
}

async function scan(): Promise<Report> {
  await checkedDirectory(dataDir)
  const { stdout } = await promisify(execFile)('/usr/bin/nice',
    ['-n', '15', '/usr/bin/python3', '-IB', path.resolve('scripts/storage_report.py'), dataDir],
    { env: { LANG: 'C.UTF-8', NODE_ENV: process.env.NODE_ENV }, timeout: 20000, maxBuffer: 3 * 1024 ** 2, encoding: 'utf8' })
  const inventory: Inventory = JSON.parse(stdout)
  const disk = await diskSpace(dataDir).catch(() => null)
  const { rows, categories, problems } = inventory
  const owners = new Map<number, Owner>()
  const report: Report = { ...inventory, disk, at: Date.now(), states: {}, reasons: {},
    owners: [], ownerCount: 0, matches: rows.length,
    total: Object.values(categories).reduce((sum, bucket) => sum + bucket.bytes, 0) }
  for (const row of rows) {
    add(report.states, row.state, row.bytes)
    if (row.reason) add(report.reasons, row.reason, row.bytes)
    const owner = owners.get(row.owner) ?? { id: row.owner, total: 0, original: 0, pending: 0, groups: {} }
    add(owner.groups, row.kind, row.bytes)
    owner.total += row.bytes
    owner.original += row.original
    if (row.state === 'pending') owner.pending += row.bytes
    owners.set(row.owner, owner)
  }
  report.owners = Array.from(owners.values()).sort((a, b) => b.total - a.total)
  report.ownerCount = owners.size
  rows.sort((a, b) => b.bytes - a.bytes || a.label.localeCompare(b.label))
  if (!problems.unsafe && !problems.references) {
    const { at, total } = report
    cache.samples = cache.samples.filter(sample => at - sample.at <= 30 * day)
    report.previous = cache.samples.find(sample => at - sample.at >= day)
    if (!cache.samples.length || at - cache.samples.at(-1)!.at >= day) cache.samples.push({ at, total, categories })
  }
  return report
}

async function refresh() {
  if (cache.pending) return cache.pending
  if (Date.now() - cache.started < 60000) return cache.report
  cache.started = Date.now()
  cache.report = undefined
  cache.pending = scan()
  try {
    return cache.report = await cache.pending
  } finally {
    cache.pending = undefined
  }
}

async function handle(request: Request, start: boolean) {
  try {
    if (start && (request.headers.get('origin') !== origin || request.headers.get('x-storage-scan') !== '1'))
      return reply(403)
    const cms = await getPayload({ config })
    const { user } = await cms.auth({ headers: request.headers })
    if (user?.role !== 'admin') return reply(404)
    const q = new URL(request.url).searchParams
    const state = q.get('state'), kind = q.get('kind'), owner = q.get('owner')
    const page = Number(q.get('page') || 1), authors = Number(q.get('authors') || 1)
    if ((state && !Object.hasOwn(states, state)) || (kind && !Object.hasOwn(kinds, kind)) ||
        (owner && !/^\d{1,16}$/.test(owner)) ||
        ![page, authors].every(n => Number.isSafeInteger(n) && n > 0 && n <= 1000)) return reply(400)
    const report = start ? await refresh() : cache.report
    if (!report) return reply(start ? 429 : 409)
    if (!start && (Date.now() - report.at > 15 * 60000 || q.get('at') !== String(report.at))) return reply(409)
    const selected = report.rows.filter(row => (!state || state === row.state) &&
      (!kind || kind === row.kind) && (!owner || owner === String(row.owner)))
    return reply(200, { ...report, matches: selected.length,
      owners: report.owners.slice((authors - 1) * ownerSize, authors * ownerSize),
      rows: selected.slice((page - 1) * pageSize, page * pageSize) })
  } catch {
    return reply(503)
  }
}

export const GET = (request: Request) => handle(request, false)
export const POST = (request: Request) => handle(request, true)
