import { api } from './http'
import type { Paginated, Profile, ReleaseFull, Timecode } from './types'

export async function login (loginOrEmail: string, password: string): Promise<string> {
  const { token } = await api<{ token: string }>('/accounts/users/auth/login', {
    method: 'POST',
    body: { login: loginOrEmail, password }
  })
  return token
}

/**
 * Вход по одноразовому коду (для ТВ): устройство берёт код, пользователь подтверждает его там, где уже вошёл
 * (сайт или Animoon на телефоне/ПК), устройство забирает токен. Код живёт ~5 минут.
 */
export async function otpGet (deviceId: string): Promise<{ code: string, remaining: number }> {
  const { otp, remaining_time: remaining } = await api<{ otp: { code: string }, remaining_time: number }>('/accounts/otp/get', {
    method: 'POST',
    body: { device_id: deviceId }
  })
  return { code: otp.code, remaining }
}

/** Код ещё не подтверждён — API отвечает ошибкой */
export async function otpLogin (code: string, deviceId: string): Promise<string> {
  const { token } = await api<{ token: string }>('/accounts/otp/login', {
    method: 'POST',
    body: { code: Number(code), device_id: deviceId }
  })
  return token
}

export function otpAccept (code: string): Promise<void> {
  return api<void>('/accounts/otp/accept', { method: 'POST', body: { code: Number(code) } })
}

export function logout (): Promise<void> {
  return api<void>('/accounts/users/auth/logout', { method: 'POST' })
}

export function getProfile (): Promise<Profile> {
  return api<Profile>('/accounts/users/me/profile')
}

export function getFavoriteIds (): Promise<number[]> {
  return api<number[]>('/accounts/users/me/favorites/ids')
}

// API отдаёт не больше 50 за запрос
export function getFavorites (page: number, limit = 50, sorting = 'FRESH_AT_DESC'): Promise<Paginated<ReleaseFull>> {
  return api<Paginated<ReleaseFull>>('/accounts/users/me/favorites/releases', {
    method: 'POST',
    body: { page, limit, f: { sorting } }
  })
}

export async function getAllFavorites (): Promise<ReleaseFull[]> {
  const first = await getFavorites(1)
  const pages = first.meta.pagination.total_pages
  const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => getFavorites(i + 2)))
  return [first, ...rest].flatMap(page => page.data)
}

export function addFavorite (releaseId: number): Promise<number[]> {
  return api<number[]>('/accounts/users/me/favorites', { method: 'POST', body: [{ release_id: releaseId }] })
}

export function removeFavorite (releaseId: number): Promise<number[]> {
  return api<number[]>('/accounts/users/me/favorites', { method: 'DELETE', body: [{ release_id: releaseId }] })
}

export function getTimecodes (since?: string): Promise<Timecode[]> {
  return api<Timecode[]>('/accounts/users/me/views/timecodes', { query: { since } })
}

export function saveTimecodes (items: { release_episode_id: string, time: number, is_watched: boolean }[]): Promise<void> {
  return api<void>('/accounts/users/me/views/timecodes', { method: 'POST', body: items })
}
