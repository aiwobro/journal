import config from '@payload-config'
import { validAdminWrite } from '../../../../adminAuth'
import { contentQueue, serializePostWrite } from '../../../../writeQueue'
import { REST_DELETE, REST_GET, REST_OPTIONS, REST_PATCH, REST_POST, REST_PUT } from '@payloadcms/next/routes'

let memberWrites = Promise.resolve()
let membersPending = 0
const busy = () => Response.json({ message: '写入繁忙，请稍后重试。' }, { status: 503 })

// Session writes replace a member's session array. Order them with account changes,
// including authentication itself, so a refresh cannot undo a concurrent logout.
async function serializedMemberWrite(run: () => Promise<Response>) {
  if (membersPending >= 8) return busy()
  membersPending++
  const response = memberWrites.then(run)
  memberWrites = response.then(() => {}, () => {})
  try { return await response } finally { membersPending-- }
}

type Handler = ReturnType<typeof REST_PATCH>
function guarded(handler: Handler): Handler {
  return async (request, context) => {
    const { slug } = await context.params
    const [collection, action] = slug ?? []
    const write = request.method !== 'GET' && request.method !== 'HEAD'
    const members = collection === 'users'
    const login = members && action === 'login'
    const run = () => handler(request, context)
    let response: Response
    if (members && ['first-register','forgot-password','reset-password'].includes(action)) {
      response = new Response(null, { status: 404 })
    } else if (write && !validAdminWrite(request.headers, login)) {
      response = new Response(null, { status: 403 })
    } else if (members && write) {
      response = await serializedMemberWrite(run)
      if (login && response.status === 401) {
        response = Response.json({ errors: [{ message: '登录失败，请检查账号和密码或稍后再试。' }] }, { status: 401 })
      }
    } else if (write && ['posts','albums','music','videos','places','trips','moments','media','comments','letters'].includes(collection)) {
      if (contentQueue.pending >= (collection === 'media' ? 3 : 12)) return busy()
      contentQueue.pending++
      try { response = await serializePostWrite(run) } finally { contentQueue.pending-- }
    } else {
      response = await run()
    }
    if (members) response.headers.set('Cache-Control', 'private, no-store')
    return response
  }
}

export const GET = guarded(REST_GET(config))
export const POST = guarded(REST_POST(config))
export const DELETE = guarded(REST_DELETE(config))
export const PATCH = guarded(REST_PATCH(config))
export const PUT = guarded(REST_PUT(config))
export const OPTIONS = REST_OPTIONS(config)
