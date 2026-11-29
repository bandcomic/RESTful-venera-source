import { createHash } from 'node:crypto'
import { loadSource } from '../runtime/venera'
import { ApiError } from '../network'
import type { RequestContext } from '../types'

export function contentToken(values: string[]): string {
  return createHash('sha256').update(values.join('|')).digest('hex').slice(0, 16)
}

function base(value: string): string {
  return value.replace(/\/$/, '')
}

export function stableChapterUrl(baseUrl: string, sourceKey: string, comicId: string, epId: string, token: string, page: number): string {
  return `${base(baseUrl)}/api/image/chapter/${encodeURIComponent(sourceKey)}/${encodeURIComponent(comicId)}/${encodeURIComponent(epId)}/${token}/${page}.jpg`
}

export function stableCoverUrl(baseUrl: string, sourceKey: string, comicId: string, token: string): string {
  return `${base(baseUrl)}/api/image/cover/${encodeURIComponent(sourceKey)}/${encodeURIComponent(comicId)}/${token}.jpg`
}

export async function loadChapterImages(sourceKey: string, comicId: string, epId: string, context: RequestContext): Promise<string[]> {
  const source = await loadSource(sourceKey, context)
  if (!source.comic?.loadEp) throw new ApiError(404, 'Source does not support chapter images')
  const data = await source.comic.loadEp(comicId, epId)
  const images = Array.isArray(data.images) ? data.images : []
  return images.map((url: string) => String(url))
}

export async function loadCover(sourceKey: string, comicId: string, context: RequestContext): Promise<string> {
  const source = await loadSource(sourceKey, context)
  if (!source.comic?.loadInfo) throw new ApiError(404, 'Source does not support comic detail')
  const detail = await source.comic.loadInfo(comicId)
  return detail.cover ? String(detail.cover) : ''
}
