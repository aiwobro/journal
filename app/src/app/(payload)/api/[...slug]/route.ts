import config from '@payload-config'
import { serializePostWrite } from '../../../../writing'
import { REST_DELETE, REST_GET, REST_OPTIONS, REST_PATCH, REST_POST, REST_PUT } from '@payloadcms/next/routes'

let pending = 0
function ordered(handler: ReturnType<typeof REST_PATCH>): typeof handler {
  return async (request, context) => {
    const { slug } = await context.params
    if (!slug || !['posts','albums','music','videos','places','trips','moments','media'].includes(slug[0])) return handler(request, context)
    if (pending >= (slug[0] === 'media' ? 3 : 12)) return Response.json({ message: '写入繁忙，请稍后重试。' }, { status: 503 })
    pending++
    try {
      return await serializePostWrite(() => handler(request, context))
    } finally { pending-- }
  }
}

export const GET = REST_GET(config)
export const POST = ordered(REST_POST(config))
export const DELETE = REST_DELETE(config)
export const PATCH = ordered(REST_PATCH(config))
export const PUT = ordered(REST_PUT(config))
export const OPTIONS = REST_OPTIONS(config)
