// A streamed admin page can already have sent status 200 before notFound().
export function GET() {
  return new Response(null, { status: 404, headers: { 'Cache-Control': 'private, no-store' } })
}
