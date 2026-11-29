import { createHash } from 'node:crypto'
import cors from '@fastify/cors'
import Fastify from 'fastify'
import { getAppConfig } from './core/config'
import { getBaseUrlFromFastifyRequest } from './core/http'
import { proxyImage } from './core/image/proxy'
import { getComicDetail, getPhotoList, searchComic } from './core/protocol/service'
import { clearRuntimeCache } from './core/runtime/venera'
import { getSourceConfigs } from './core/sources/registry'
import { contentToken, loadChapterImages, loadCover } from './core/image/stable'
import { errorStatus } from './core/network'
import { ApiError } from './core/network'

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Rejection:', reason)
})

export async function createServer() {
  const config = getAppConfig()
  const fastify = Fastify({ logger: true })

  await fastify.register(cors, { origin: true })
  fastify.addHook('onSend', async (req,reply,payload) => {
    const policy = req.headers.cookie || req.headers.authorization ? 'private, no-store' : reply.statusCode >= 400 ? 'no-store' : reply.getHeader('Cache-Control') || 'private, no-cache'
    reply.header('Cache-Control',policy).header('CDN-Cache-Control',policy)
    if ([429,503].includes(reply.statusCode)) reply.header('Retry-After','2')
    return payload
  })
  fastify.get('/health', async () => ({status:'ok'}))
  fastify.setNotFoundHandler((req, reply) => {
    reply.code(404).type('application/json')
    return { code: 404, message: '路由未找到' }
  })
  fastify.setErrorHandler((error, req, reply) => {
    const status = errorStatus(error)
    reply.code(status).type('application/json')
    return { code: status, message: error instanceof Error ? error.message : '请求失败' }
  })
  const aliases: Record<string,string> = {'拷贝漫画':'copy_manga',MangaDex:'manga_dex',nhentai:'nhentai',Picacg:'picacg'}
  const legacySource = (query: Record<string,string>) => {
    const key = aliases[query.source] || query.source
    if (!key) throw new ApiError(400,'Missing source')
    return key
  }
  // Saved pre-TypeScript source configurations and offline identities continue working.
  for (const route of ['/comic/:id','/photo/:id/chapter/:chapter','/search/:text/:page']) {
    fastify.get(route, async (req,reply) => {
      try {
        const params = req.params as Record<string,string>, query = req.query as Record<string,string>
        const context = {baseUrl:getBaseUrlFromFastifyRequest(req.headers,req.protocol),cookie:req.headers.cookie,userAgent:req.headers['user-agent']}
        const key = legacySource(query)
        if (params.text) return await searchComic(key,params.text,Number(params.page),context)
        if (params.chapter) return await getPhotoList(key,params.id,params.chapter,context)
        return await getComicDetail(key,params.id,context)
      } catch(error) { reply.code(errorStatus(error)); return {code:errorStatus(error),message:error instanceof Error?error.message:String(error)} }
    })
  }
  for (const route of ['/proxy','/image/proxy']) {
    fastify.get(route,async(req,reply)=>{
      try {
        const query=req.query as Record<string,string>
        const result=await proxyImage({...query,url:query.url,width:query.width||query.w,quality:query.quality||query.q,source:query.source?legacySource(query):undefined},
          {baseUrl:getBaseUrlFromFastifyRequest(req.headers,req.protocol),cookie:req.headers.cookie,userAgent:req.headers['user-agent']})
        reply.header('Content-Type',result.contentType).header('Cache-Control',result.private?'private, no-store':'public, max-age=86400')
        return reply.send(result.body)
      } catch(error) { reply.code(errorStatus(error)); return {code:errorStatus(error),message:error instanceof Error?error.message:String(error)} }
    })
  }

  fastify.get('/', async () => ({
    status: 'ok',
    name: 'venera-source-converter',
    deployTarget: config.deployTarget
  }))

  fastify.get('/config', async (req) => {
    const baseUrl = getBaseUrlFromFastifyRequest(req.headers, req.protocol)
    return getSourceConfigs(baseUrl)
  })

  fastify.get<{ Params: { source: string; id: string } }>('/api/:source/album/:id', async (req, reply) => {
    try {
      const baseUrl = getBaseUrlFromFastifyRequest(req.headers, req.protocol)
      return await getComicDetail(req.params.source, req.params.id, {
        baseUrl,
        userAgent: req.headers['user-agent'],
        cookie: req.headers.cookie
      })
    } catch (error) {
      reply.code(errorStatus(error))
      return { code: errorStatus(error), message: error instanceof Error ? error.message : String(error) }
    }
  })

  fastify.get<{ Params: { source: string; text: string; page: string } }>('/api/:source/search/:text/:page', async (req, reply) => {
    try {
      const baseUrl = getBaseUrlFromFastifyRequest(req.headers, req.protocol)
      return await searchComic(req.params.source, req.params.text, Number(req.params.page) || 1, {
        baseUrl,
        userAgent: req.headers['user-agent'],
        cookie: req.headers.cookie
      })
    } catch (error) {
      reply.code(errorStatus(error))
      return { code: errorStatus(error), message: error instanceof Error ? error.message : String(error) }
    }
  })

  fastify.get<{ Params: { source: string; id: string; chapter: string } }>('/api/:source/photo/:id/chapter/:chapter', async (req, reply) => {
    try {
      const baseUrl = getBaseUrlFromFastifyRequest(req.headers, req.protocol)
      return await getPhotoList(req.params.source, req.params.id, req.params.chapter, {
        baseUrl,
        userAgent: req.headers['user-agent'],
        cookie: req.headers.cookie
      })
    } catch (error) {
      reply.code(errorStatus(error))
      return { code: errorStatus(error), message: error instanceof Error ? error.message : String(error) }
    }
  })

  fastify.get('/api/image/proxy', async (req, reply) => {
    try {
      const query = req.query as Record<string, string | undefined>
      if (!query.url) {
        reply.code(400)
        return { code: 400, message: 'Missing url' }
      }

      const baseUrl = getBaseUrlFromFastifyRequest(req.headers, req.protocol)
      const result = await proxyImage(
        {
          url: query.url,
          source: query.source,
          comicId: query.comicId,
          epId: query.epId,
          width: query.width || query.w,
          quality: query.quality || query.q,
          thumbnail: query.thumbnail,
          ifPNG: query.ifPNG,
          ifLVGL: query.ifLVGL,
          lvgl: query.lvgl
        },
        {
          baseUrl,
          userAgent: req.headers['user-agent'],
          cookie: req.headers.cookie
        }
      )

      const ifLvgl = (query.ifLVGL || '').toLowerCase()
      const inferredLvgl = query.lvgl == null && ['1','true','yes','on'].includes(ifLvgl)
      const privateResponse = Boolean(result.private) || Boolean(req.headers.authorization) || inferredLvgl

      const etag = `"${createHash('sha256').update(result.body).digest('hex').slice(0, 32)}"`
      const ifNoneMatch = req.headers['if-none-match']
      if (!privateResponse && ifNoneMatch && ifNoneMatch.split(',').map((s) => s.trim()).includes(etag)) {
        reply.code(304)
        reply.header('ETag', etag)
        reply.header('Cache-Control', 'public, max-age=86400')
        reply.header('CDN-Cache-Control', 'public, max-age=86400')
        return reply.send()
      }

      reply.header('Content-Type', result.contentType)
      reply.header('Cache-Control', privateResponse ? 'private, no-store' : 'public, max-age=86400')
      reply.header('CDN-Cache-Control', privateResponse ? 'private, no-store' : 'public, max-age=86400')
      reply.header('ETag', etag)
      reply.header('Content-Length', result.body.length)
      reply.header('X-Image-Original-Size', result.originalSize || '')
      reply.header('X-Image-Actual-Size', result.actualSize || '')
      reply.header('X-Cache', result.cacheHit ? 'HIT' : 'MISS')
      return reply.send(result.body)
    } catch (error) {
      reply.code(errorStatus(error))
      return { code: errorStatus(error), message: error instanceof Error ? error.message : String(error) }
    }
  })

  const sendStableImage = async (req: any, reply: any, upstream: string, sourceKey: string, comicId: string, epId?: string) => {
    const query = req.query as Record<string, string | undefined>
    const context = { baseUrl: getBaseUrlFromFastifyRequest(req.headers, req.protocol), userAgent: req.headers['user-agent'], cookie: req.headers.cookie }
    const result = await proxyImage({ url: upstream, source: sourceKey, comicId, epId, width: query.width || query.w, quality: query.quality || query.q, ifPNG: query.ifPNG, ifLVGL: query.ifLVGL, lvgl: query.lvgl }, context)
    const ifLvgl = (query.ifLVGL || '').toLowerCase()
    const inferred = query.lvgl == null && ['1','true','yes','on'].includes(ifLvgl)
    const privateResponse = Boolean(result.private) || Boolean(req.headers.authorization) || inferred
    const etag = `"${createHash('sha256').update(result.body).digest('hex').slice(0, 32)}"`
    const ifNoneMatch = req.headers['if-none-match']
    if (!privateResponse && ifNoneMatch && ifNoneMatch.split(',').map((s: string) => s.trim()).includes(etag)) {
      reply.code(304)
      reply.header('ETag', etag)
      reply.header('Cache-Control', 'public, max-age=86400')
      reply.header('CDN-Cache-Control', 'public, max-age=86400')
      return reply.send()
    }
    reply.header('Content-Type', result.contentType)
    reply.header('Cache-Control', privateResponse ? 'private, no-store' : 'public, max-age=86400')
    reply.header('CDN-Cache-Control', privateResponse ? 'private, no-store' : 'public, max-age=86400')
    reply.header('ETag', etag)
    reply.header('Content-Length', result.body.length)
    reply.header('X-Image-Original-Size', result.originalSize || '')
    reply.header('X-Image-Actual-Size', result.actualSize || '')
    reply.header('X-Cache', result.cacheHit ? 'HIT' : 'MISS')
    return reply.send(result.body)
  }

  fastify.get('/api/image/chapter/:source/:comicId/:epId/:hash/:page', async (req, reply) => {
    try {
      const { source, comicId, epId, hash, page } = req.params as Record<string, string>
      const context = { baseUrl: getBaseUrlFromFastifyRequest(req.headers, req.protocol), userAgent: req.headers['user-agent'], cookie: req.headers.cookie }
      const images = await loadChapterImages(source, comicId, epId, context)
      if (contentToken(images) !== hash) { reply.code(404); return { code: 404, message: '图片内容版本已变更，请重新获取章节列表' } }
      const pageNum = Number.parseInt(page, 10)
      if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > images.length) { reply.code(404); return { code: 404, message: 'Page not found' } }
      return await sendStableImage(req, reply, images[pageNum - 1], source, comicId, epId)
    } catch (error) {
      reply.code(errorStatus(error))
      return { code: errorStatus(error), message: error instanceof Error ? error.message : String(error) }
    }
  })

  fastify.get('/api/image/cover/:source/:comicId/:hash', async (req, reply) => {
    try {
      const { source, comicId } = req.params as Record<string, string>
      const context = { baseUrl: getBaseUrlFromFastifyRequest(req.headers, req.protocol), userAgent: req.headers['user-agent'], cookie: req.headers.cookie }
      const upstream = await loadCover(source, comicId, context)
      if (!upstream) { reply.code(404); return { code: 404, message: 'Cover not found' } }
      return await sendStableImage(req, reply, upstream, source, comicId)
    } catch (error) {
      reply.code(errorStatus(error))
      return { code: errorStatus(error), message: error instanceof Error ? error.message : String(error) }
    }
  })

  fastify.post('/reload', async (req, reply) => {
    if (!config.enableReload) {
      reply.code(403)
      return { code: 403, message: 'Reload is disabled' }
    }

    clearRuntimeCache()
    return { status: 'ok' }
  })

  return fastify
}

if (require.main === module) createServer().then(server => server.listen({port:getAppConfig().port,host:'0.0.0.0'})).catch((error) => {
  console.error(error)
  process.exit(1)
})
