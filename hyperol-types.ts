export const categories = ['Trending', 'Isekai', 'Romance', 'Action', 'Fantasy'] as const

export type Category = (typeof categories)[number]

export type Episode = {
  id: string
  number: number
  title: string
  stream480p: string
  stream720p: string
  download480p?: string
  download720p?: string
}

export type Season = {
  id: string
  number: number
  title: string
  episodes: Episode[]
}

export type Anime = {
  id: string
  title: string
  category?: string
  categories?: string[]
  categoryRanks?: Record<string, number>
  posterUrl: string
  language?: string
  stream480p?: string
  stream720p?: string
  videoUrl?: string
  seasons?: Season[]
  showInTop20?: boolean
  heroImageUrl?: string
  heroRank?: number
  offlineDownloadCoverUrl?: string
  createdAt?: { toDate?: () => Date } | Date | string
}

export type RegisteredUser = {
  uid: string
  email: string
  displayName?: string
  createdAt?: { toDate?: () => Date } | Date | string
  lastLoginAt?: { toDate?: () => Date } | Date | string
}

export function getAnimeCategories(anime: Anime): string[] {
  const values = Array.isArray(anime.categories) ? anime.categories : anime.category ? [anime.category] : []
  return values.filter((value) => categories.includes(value as Category))
}

export function getLegacyVideoStream(anime: Anime): string {
  const url = anime.videoUrl?.trim() ?? ''
  if (!url) return ''
  try {
    if (/\.(apng|avif|bmp|gif|jpe?g|png|svg|webp)$/i.test(new URL(url).pathname)) return ''
  } catch {
    return url
  }
  return url
}

export function getAnimeSeasons(anime: Anime): Season[] {
  if (Array.isArray(anime.seasons) && anime.seasons.length > 0) {
    return anime.seasons.map((season, seasonIndex) => ({
      id: season.id || `season-${season.number || seasonIndex + 1}`,
      number: Number(season.number) || seasonIndex + 1,
      title: season.title || `Season ${seasonIndex + 1}`,
      episodes: Array.isArray(season.episodes)
        ? season.episodes.map((episode, episodeIndex) => ({
            id: episode.id || `episode-${episode.number || episodeIndex + 1}`,
            number: Number(episode.number) || episodeIndex + 1,
            title: episode.title || `Episode ${episodeIndex + 1}`,
            stream480p: episode.stream480p || anime.stream480p || getLegacyVideoStream(anime),
            stream720p: episode.stream720p || anime.stream720p || '',
            download480p: episode.download480p || '',
            download720p: episode.download720p || '',
          }))
        : [],
    }))
  }

  const stream480p = anime.stream480p || getLegacyVideoStream(anime)
  const stream720p = anime.stream720p || ''
  if (!stream480p && !stream720p) return []

  return [{
    id: 'legacy-season-1',
    number: 1,
    title: 'Season 1',
    episodes: [{
      id: 'legacy-episode-1',
      number: 1,
      title: 'Episode 1',
      stream480p,
      stream720p,
    }],
  }]
}
