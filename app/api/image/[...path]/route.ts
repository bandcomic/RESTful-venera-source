import { createHash } from 'node:crypto'
import { getBaseUrlFromRequest } from '@/core/http'
import { proxyImage } from '@/core/image/proxy'
import { contentToken, loadChapterImages, loadCover } from '@/core/image/stable'
import { errorStatus } from '@/core/network'

export const runtime = 'nodejs'

export async function GET(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  try {
    const { path } = await params
    const url = new URL(req.url)
    const baseUrl = getBaseUrlFromRequest(req)
    const context = {
      baseUrl,
      userAgent: req.headers.get('user-agent') || undefined,
      cookie: req.headers.get('cookie') || undefined
    }

    let upstream = ''
    let sourceKey = ''
    let comicId = ''
    let epId = ''
    if (path[0] === 'chapter' && path.length === 6) {
      sourceKey = path[1]
      comicId = path[2]
      epId = path[3]
      const hash = path[4]
      const page = Number.parseInt(path[5], 10)
      const images = await loadChapterImages(sourceKey, comicId, epId, context)
      if (contentToken(images) !== hash) {
        return Response.json({ code: 404, message: '图片内容版本已变更，请重新获取章节列表' }, { status: 404, headers: { 'Cache-Control': 'no-store' } })
      }
      if (!Number.isInteger(page) || page < 1 || page > images.length) {
        return Response.json({ code: 404, message: 'Page not found' }, { status: 404, headers: { 'Cache-Control': 'no-store' } })
      }
      upstream = images[page - 1]
    } else if (path[0] === 'cover' && path.length === 4) {
      sourceKey = path[1]
      comicId = path[2]
      upstream = await loadCover(sourceKey, comicId, context)
      if (!upstream) {
        return Response.json({ code: 404, message: 'Cover not found' }, { status: 404, headers: { 'Cache-Control': 'no-store' } })
      }
    } else {
      return Response.json({ code: 404, message: 'Not found' }, { status: 404, headers: { 'Cache-Control': 'no-store' } })
    }

    const result = await proxyImage({
      url: upstream,
      source: sourceKey,
      comicId,
      epId: epId || undefined,
      width: url.searchParams.get('width') || url.searchParams.get('w'),
      quality: url.searchParams.get('quality') || url.searchParams.get('q'),
      ifPNG: url.searchParams.get('ifPNG'),
      ifLVGL: url.searchParams.get('ifLVGL'),
      lvgl: url.searchParams.get('lvgl')
    }, context)

    const ifLvgl = (url.searchParams.get('ifLVGL') || '').toLowerCase()
    const inferredLvgl = !url.searchParams.has('lvgl') && ['1', 'true', 'yes', 'on'].includes(ifLvgl)
    const privateResponse = Boolean(result.private) || req.headers.has('authorization') || inferredLvgl
    const etag = `"${createHash('sha256').update(result.body).digest('hex').slice(0, 32)}"`
    const ifNoneMatch = req.headers.get('if-none-match')
    if (!privateResponse && ifNoneMatch && ifNoneMatch.split(',').map((s) => s.trim()).includes(etag)) {
      return new Response(null, {
        status: 304,
        headers: {
          'ETag': etag,
          'Cache-Control': 'public, max-age=86400, s-maxage=86400',
          'CDN-Cache-Control': 'public, max-age=86400'
        }
      })
    }

    return new Response(new Uint8Array(result.body), {
      headers: {
        'Content-Type': result.contentType,
        'Cache-Control': privateResponse ? 'private, no-store' : 'public, max-age=86400, s-maxage=86400',
        'CDN-Cache-Control': privateResponse ? 'private, no-store' : 'public, max-age=86400',
        'ETag': etag,
        'Content-Length': String(result.body.length),
        'X-Image-Original-Size': result.originalSize || '',
        'X-Image-Actual-Size': result.actualSize || '',
        'X-Cache': result.cacheHit ? 'HIT' : 'MISS'
      }
    })
  } catch (error) {
    return Response.json(
      { code: errorStatus(error), message: error instanceof Error ? error.message : String(error) },
      { status: errorStatus(error), headers: { 'Cache-Control': 'no-store', 'Retry-After': '2' } }
    )
  }
}
