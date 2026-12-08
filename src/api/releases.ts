import { api } from './http'
import type { Franchise, Paginated, Release, ReleaseFull } from './types'

// Только с параметром page API отдаёт { data, meta }
export function getLatest (page: number, limit = 30): Promise<Paginated<Release>> {
  return api<Paginated<Release>>('/anime/releases/latest', { query: { page, limit } })
}

export function getRelease (idOrAlias: number | string): Promise<ReleaseFull> {
  return api<ReleaseFull>(`/anime/releases/${idOrAlias}`)
}

export async function getEpisodeReleaseId (episodeId: string): Promise<number> {
  const { release_id: releaseId } = await api<{ release_id: number }>(`/anime/releases/episodes/${episodeId}`, {
    query: { include: 'release_id' }
  })
  return releaseId
}

export function searchReleases (query: string): Promise<Release[]> {
  return api<Release[]>('/app/search/releases', { query: { query } })
}

// франшизы меняются редко: держим ответ до перезапуска, повторный заход в тайтл не ждёт сеть
const franchiseCache = new Map<number, Promise<Franchise[]>>()

export function getFranchises (releaseId: number): Promise<Franchise[]> {
  let request = franchiseCache.get(releaseId)
  if (!request) {
    request = api<Franchise[]>(`/anime/franchises/release/${releaseId}`)
    request.catch(() => franchiseCache.delete(releaseId))
    franchiseCache.set(releaseId, request)
  }
  return request
}
