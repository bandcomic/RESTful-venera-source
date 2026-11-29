function notFound() {
  return Response.json(
    { code: 404, message: '路由未找到' },
    { status: 404, headers: { 'Cache-Control': 'no-store' } }
  )
}

export const GET = notFound
export const POST = notFound
export const PUT = notFound
export const PATCH = notFound
export const DELETE = notFound
export const HEAD = notFound
export const OPTIONS = notFound
