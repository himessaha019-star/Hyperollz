'use client'

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, updateProfile, type User } from 'firebase/auth'
import { collection, deleteDoc, doc, FieldPath, onSnapshot, orderBy, query, serverTimestamp, setDoc, Timestamp, updateDoc, writeBatch } from 'firebase/firestore'
import { ArrowLeft, Bell, Bookmark, ChevronLeft, ChevronRight, CircleUserRound, Crown, Download, Headset, History, Home, LogOut, Pencil, Play, Search, Settings2, Shield, Smartphone, Sparkles, UserRound, X } from 'lucide-react'
import { DownloadsPage } from '@/components/hyperol/downloads-page'
import { StableImage } from '@/components/hyperol/stable-image'
import { cacheOfflineCover, deleteDownloadRecords, fetchAndSaveDownload, getDownloadRecords, putDownloadRecord, type DownloadRecord } from '@/lib/downloads'
import { auth, db } from '@/lib/firebase'
import { AdminPanel } from '@/components/hyperol/admin-panel'
import { OfflineDownloadPlayer, WatchPage } from '@/components/hyperol/watch-page'
import { categories, getAnimeCategories, type Anime, type RegisteredUser } from '@/lib/hyperol-types'

type Screen = 'home' | 'search' | 'premium' | 'downloads' | 'profile' | 'watch' | 'admin'
const adminEmail = 'abirsahaa44@gmail.com'
type LegacyHero = { id: string; title: string; imageUrl: string; videoUrl?: string; rank: number }
type SearchDiscoveryLists = { everyoneIsSearching: string[]; mostSearchedAnimeIds: string[] }

async function syncRegisteredUser(user: User) {
  const createdAt = user.metadata.creationTime
    ? Timestamp.fromDate(new Date(user.metadata.creationTime))
    : serverTimestamp()
  await setDoc(doc(db, 'users', user.uid), {
    uid: user.uid,
    email: user.email ?? '',
    displayName: user.displayName ?? '',
    createdAt,
    lastLoginAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }, { merge: true })
}

function compareCategoryOrder(left: Anime, right: Anime, category: string) {
  const leftRank = left.categoryRanks?.[category]
  const rightRank = right.categoryRanks?.[category]
  if (leftRank == null && rightRank == null) return 0
  if (leftRank == null) return 1
  if (rightRank == null) return -1
  return leftRank - rightRank
}

const imagePreloadPromises = new Map<string, Promise<void>>()

function preloadImages(urls: Array<string | undefined>) {
  return Promise.all([...new Set(urls.filter((url): url is string => Boolean(url?.trim())))].map((url) => {
    const existing = imagePreloadPromises.get(url)
    if (existing) return existing

    let settled = false
    const promise = new Promise<void>((resolve) => {
      const image = new Image()
      const finish = () => {
        if (settled) return
        settled = true
        resolve()
      }
      image.decoding = 'sync'
      image.onload = () => { void image.decode().catch(() => undefined).then(finish) }
      image.onerror = finish
      image.src = url
      if (image.complete) void image.decode().catch(() => undefined).then(finish)
    })
    imagePreloadPromises.set(url, promise)
    return promise
  }))
}

export function HyperolApp() {
  const [user, setUser] = useState<User | null>(null)
  const [guest, setGuest] = useState(false)
  const [premiumUntil, setPremiumUntil] = useState<number | null>(null)
  const [premiumClock, setPremiumClock] = useState(() => Date.now())
  const [authResolved, setAuthResolved] = useState(false)
  const [authMode, setAuthMode] = useState<'login' | 'create'>('login')
  const [screen, setScreen] = useState<Screen>('home')
  const [animes, setAnimes] = useState<Anime[]>([])
  const [animeLoading, setAnimeLoading] = useState(true)
  const [animeLoadError, setAnimeLoadError] = useState(false)
  const [isOnline, setIsOnline] = useState(true)
  const homeConnectionErrorRef = useRef(false)
  const [animeRetryKey, setAnimeRetryKey] = useState(0)
  const [retryingHome, setRetryingHome] = useState(false)
  const [legacyHeroes, setLegacyHeroes] = useState<LegacyHero[]>([])
  const [users, setUsers] = useState<RegisteredUser[]>([])
  const [premiumByUid, setPremiumByUid] = useState<Record<string, { isPremium?: boolean; activatedAt?: RegisteredUser['createdAt']; expiresAt?: RegisteredUser['createdAt'] }>>({})
  const [searchDiscoveryLists, setSearchDiscoveryLists] = useState<SearchDiscoveryLists | null>(null)
  const setUserPremium = async (uid: string, enabled: boolean) => {
    const previous = premiumByUid[uid]
    const now = Timestamp.now()
    const expiresAt = enabled
      ? Timestamp.fromDate(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000))
      : now
    const nextMembership = {
      uid,
      isPremium: enabled,
      activatedAt: enabled ? now : previous?.activatedAt ?? now,
      expiresAt,
    }
    setPremiumByUid((current) => ({ ...current, [uid]: nextMembership }))
    try {
      await setDoc(doc(db, 'premiumMembers', uid), nextMembership, { merge: true })
    } catch (error) {
      setPremiumByUid((current) => {
        const restored = { ...current }
        if (previous) restored[uid] = previous
        else delete restored[uid]
        return restored
      })
      throw error
    }
  }

  const [search, setSearch] = useState('')
  const [searchSubmitted, setSearchSubmitted] = useState(false)
  const [recentSearches, setRecentSearches] = useState<string[]>([])
  const [selected, setSelected] = useState<Anime | null>(null)
  const [heroIndex, setHeroIndex] = useState(0)
  const [visibleCount, setVisibleCount] = useState(24)
  const [downloads, setDownloads] = useState<DownloadRecord[]>([])
  const [localVideoUrl, setLocalVideoUrl] = useState<string>()
  const [localPlaybackRecord, setLocalPlaybackRecord] = useState<DownloadRecord | null>(null)
  const downloadQueueRef = useRef<Promise<void>>(Promise.resolve())
  const activeDownloadRef = useRef<{ id: string; controller: AbortController } | null>(null)
  const pausedDownloadsRef = useRef(new Set<string>())
  const resumeResolversRef = useRef(new Map<string, () => void>())
  const removedDownloadsRef = useRef(new Set<string>())
  const queuedDownloadsRef = useRef(new Set<string>())
  const lastProgressSaveRef = useRef(0)
  const librarySentinel = useRef<HTMLDivElement | null>(null)
  const isAdmin = !!user && (user.email ?? '').trim().toLowerCase() === adminEmail
  const adminOnly = isAdmin && !guest
  const isPremium = premiumUntil !== null && premiumUntil > premiumClock
  const featured = useMemo(() => animes
    .filter((anime) => anime.showInTop20)
    .sort((left, right) => (left.heroRank ?? 99) - (right.heroRank ?? 99))
    .slice(0, 20), [animes])
  const carouselItems = useMemo(() => {
    const items = [...featured]
    const usedRanks = new Set(items.map((anime) => anime.heroRank ?? 0))
    const usedTitles = new Set(items.map((anime) => anime.title.trim().toLowerCase()))
    for (const hero of legacyHeroes) {
      const titleKey = hero.title.trim().toLowerCase()
      if (usedRanks.has(hero.rank) || usedTitles.has(titleKey)) continue
      items.push({
        id: hero.id,
        title: hero.title,
        categories: [],
        posterUrl: hero.imageUrl,
        videoUrl: hero.videoUrl,
        showInTop20: true,
        heroRank: hero.rank,
      })
      usedRanks.add(hero.rank)
      usedTitles.add(titleKey)
    }
    return items.sort((left, right) => (left.heroRank ?? 99) - (right.heroRank ?? 99)).slice(0, 20)
  }, [featured, legacyHeroes])
  const offlineCoverUrlsByAnimeId = useMemo(() => new Map(animes.map((anime) => [anime.id, anime.offlineDownloadCoverUrl?.trim()])), [animes])

  useEffect(() => {
    let active = true
    void getDownloadRecords().then((stored) => {
      if (!active) return
      const recovered = stored.map((record) => {
        if (record.status === 'downloaded' && !record.media) return { ...record, status: 'failed' as const, error: 'This older download has no saved video data. Download it again to play offline.' }
        if (record.status === 'downloading') return { ...record, status: 'queued' as const }
        return record
      })
      setDownloads(recovered)
      const pending = recovered.filter((record) => record.status === 'queued')
      if (pending.length) queueDownloads(pending)
      recovered.forEach((record) => { if (record !== stored.find((item) => item.id === record.id)) void putDownloadRecord(record).catch(() => undefined) })
    }).catch(() => undefined)
    return () => { active = false }
  }, [])

  useEffect(() => () => { if (localVideoUrl) URL.revokeObjectURL(localVideoUrl) }, [localVideoUrl])

  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined)
  }, [])

  useEffect(() => {
    if (premiumUntil === null) return
    const timer = window.setInterval(() => setPremiumClock(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [premiumUntil])

  useEffect(() => {
    let active = true
    let latestHeroVersion = 0
    let unsubscribeMembership: (() => void) | null = null
    const unsubscribeAuth = onAuthStateChanged(auth, (currentUser) => {
      unsubscribeMembership?.()
      unsubscribeMembership = null
      setUser(currentUser)
      setPremiumUntil(null)
      setAuthResolved(true)
      if (currentUser) {
        void syncRegisteredUser(currentUser).catch(() => undefined)
        unsubscribeMembership = onSnapshot(doc(db, 'premiumMembers', currentUser.uid), (snapshot) => {
          if (auth.currentUser?.uid !== currentUser.uid) return
          const membership = snapshot.data()
          const expiresAt = membership?.expiresAt
          setPremiumUntil(membership?.isPremium === true && expiresAt instanceof Timestamp ? expiresAt.toMillis() : null)
        }, () => setPremiumUntil(null))
      }
    }, () => { setPremiumUntil(null); setAuthResolved(true) })
    const unsubscribeHeroes = onSnapshot(query(collection(db, 'heroBanners'), orderBy('rank', 'asc')), (snapshot) => {
      const version = ++latestHeroVersion
      const nextHeroes = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as LegacyHero).slice(0, 20)
      void preloadImages(nextHeroes.map((hero) => hero.imageUrl)).then(() => {
        if (active && version === latestHeroVersion) setLegacyHeroes(nextHeroes)
      })
    })
    const unsubscribeSearchLists = onSnapshot(doc(db, 'searchSettings', 'discovery'), (snapshot) => {
      if (!snapshot.exists()) {
        setSearchDiscoveryLists(null)
        return
      }
      const data = snapshot.data()
      setSearchDiscoveryLists({
        everyoneIsSearching: Array.isArray(data.everyoneIsSearching) ? data.everyoneIsSearching.filter((term): term is string => typeof term === 'string') : [],
        mostSearchedAnimeIds: Array.isArray(data.mostSearchedAnimeIds) ? data.mostSearchedAnimeIds.filter((id): id is string => typeof id === 'string').slice(0, 10) : [],
      })
    }, () => setSearchDiscoveryLists(null))
    return () => { active = false; unsubscribeAuth(); unsubscribeMembership?.(); unsubscribeHeroes(); unsubscribeSearchLists() }
  }, [])

  useEffect(() => {
    const updateConnection = () => {
      setIsOnline(false)
      homeConnectionErrorRef.current = true
    }
    setIsOnline(navigator.onLine)
    if (!navigator.onLine) homeConnectionErrorRef.current = true
    window.addEventListener('offline', updateConnection)
    return () => window.removeEventListener('offline', updateConnection)
  }, [])

  useEffect(() => {
    let active = true
    let snapshotVersion = 0
    const unsubscribeAnime = onSnapshot(query(collection(db, 'anime'), orderBy('createdAt', 'desc')), (snapshot) => {
      const version = ++snapshotVersion
      const nextAnimes = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as Anime)
      void preloadImages(nextAnimes.flatMap((anime) => [anime.heroImageUrl, anime.posterUrl])).then(() => {
        if (!active || version !== snapshotVersion) return
        setAnimes(nextAnimes)
        setAnimeLoadError(false)
        setAnimeLoading(false)
      })
    }, () => {
      snapshotVersion += 1
      if (!active) return
      setAnimeLoadError(true)
      homeConnectionErrorRef.current = true
      setAnimeLoading(false)
    })
    return () => { active = false; unsubscribeAnime() }
  }, [animeRetryKey])

  const retryHome = () => {
    const online = navigator.onLine
    setIsOnline(online)
    setRetryingHome(true)
    setAnimeLoading(true)
    setAnimeLoadError(false)
    homeConnectionErrorRef.current = !online
    setAnimeRetryKey((key) => key + 1)
    window.setTimeout(() => setRetryingHome(false), 700)
  }

  useEffect(() => {
    if (!adminOnly) {
      setUsers([])
      setPremiumByUid({})
      return
    }
    const unsubscribeUsers = onSnapshot(query(collection(db, 'users'), orderBy('createdAt', 'desc')), (snapshot) => {
      setUsers(snapshot.docs.map((item) => ({ uid: item.id, ...item.data() }) as RegisteredUser))
    }, () => setUsers([]))
    const unsubscribeMemberships = onSnapshot(collection(db, 'premiumMembers'), (snapshot) => {
      setPremiumByUid(Object.fromEntries(snapshot.docs.map((item) => [item.id, item.data()])))
    }, () => setPremiumByUid({}))
    return () => { unsubscribeUsers(); unsubscribeMemberships() }
  }, [adminOnly])

  useEffect(() => {
    if (carouselItems.length < 2 || screen !== 'home') return
    const timer = window.setInterval(() => setHeroIndex((index) => (index + 1) % carouselItems.length), 5500)
    return () => window.clearInterval(timer)
  }, [carouselItems.length, screen])

  useEffect(() => {
    if (heroIndex >= carouselItems.length) setHeroIndex(0)
  }, [carouselItems.length, heroIndex])

  const filtered = useMemo(() => animes.filter((anime) => anime.title?.toLowerCase().includes(search.trim().toLowerCase())), [animes, search])
  const searchMatches = useMemo(() => {
    const rawQuery = search.trim().toLowerCase()
    const seasonMatch = rawQuery.match(/\bseason\s*(\d+)\b|\bs\s*(\d+)\b/i)
    const requestedSeason = seasonMatch ? Number(seasonMatch[1] ?? seasonMatch[2]) : null
    const query = rawQuery.replace(/\bseason\s*\d+\b|\bs\s*\d+\b/gi, '').replace(/\s+/g, ' ').trim()
    const queryTokens = query.split(/\s+/).filter((token) => token.length > 1)
    if (!rawQuery) return []
    const uniqueByTitle = new Map<string, { anime: Anime; index: number; score: number }>()
    animes.forEach((anime, index) => {
      const title = anime.title.trim().toLowerCase()
      const metadata = [
        ...(anime.categories ?? []),
        anime.category ?? '',
        anime.language ?? '',
        ...(anime.seasons ?? []).flatMap((season) => [season.title ?? '', `season ${season.number}`, ...(season.episodes ?? []).map((episode) => episode.title ?? '')]),
      ].join(' ').toLowerCase()
      const normalizedTitle = title.replace(/[^a-z0-9]+/g, ' ').trim()
      const titleTokens = normalizedTitle.split(/\s+/)
      const matchesFullTitle = query.length > 0 && title.includes(query)
      const matchesTitleTokens = queryTokens.length > 0 && queryTokens.every((token) => titleTokens.some((titleToken) => titleToken.includes(token)))
      const hasRequestedSeason = requestedSeason === null || !(anime.seasons?.length) || (anime.seasons ?? []).some((season) => Number(season.number) === requestedSeason)
      const matchesTitle = hasRequestedSeason && (matchesFullTitle || matchesTitleTokens)
      const matchesMetadata = requestedSeason === null && (rawQuery === query ? metadata.includes(query) : metadata.includes(rawQuery))
      if (!matchesTitle && !matchesMetadata) return
      const score = matchesFullTitle ? title === query ? 0 : title.startsWith(query) ? 1 : 2 : matchesTitle ? 2 : 3
      const key = title
      const existing = uniqueByTitle.get(key)
      if (!existing || score < existing.score) uniqueByTitle.set(key, { anime, index, score })
    })
    return [...uniqueByTitle.values()]
      .sort((left, right) => left.score - right.score || left.index - right.index)
      .map(({ anime }) => anime)
  }, [animes, search])
  const searchSuggestions = useMemo(() => searchMatches.slice(0, 8), [searchMatches])
  const searchResults = searchMatches
  const rankedAnime = useMemo(() => {
    if (searchDiscoveryLists) {
      return searchDiscoveryLists.mostSearchedAnimeIds
        .map((id) => animes.find((anime) => anime.id === id))
        .filter((anime): anime is Anime => Boolean(anime))
        .slice(0, 10)
    }
    const ordered = [...animes].sort((left, right) => (left.heroRank ?? Number.MAX_SAFE_INTEGER) - (right.heroRank ?? Number.MAX_SAFE_INTEGER))
    return ordered.slice(0, 10)
  }, [animes, searchDiscoveryLists])
  const trendingTerms = useMemo(() => searchDiscoveryLists?.everyoneIsSearching ?? (rankedAnime.length ? rankedAnime : animes).slice(0, 6).map((anime) => anime.title), [animes, rankedAnime, searchDiscoveryLists])
  const recordSearch = (term: string) => {
    const normalized = term.trim()
    if (!normalized) return
    setSearch(normalized)
    setRecentSearches((current) => [normalized, ...current.filter((item) => item.toLowerCase() !== normalized.toLowerCase())].slice(0, 6))
  }
  const submitSearch = (term = search) => {
    const normalized = term.trim()
    if (!normalized) return
    recordSearch(normalized)
    setSearchSubmitted(true)
    setScreen('search')
  }
  const chooseSearchSuggestion = (anime: Anime) => submitSearch(anime.title)
  const goHome = () => { setSearch(''); setSearchSubmitted(false); setScreen('home') }
  const openSearch = () => { setSearch(''); setSearchSubmitted(false); setScreen('search') }
  useEffect(() => {
    if (!librarySentinel.current || visibleCount >= filtered.length || (screen !== 'home' && screen !== 'search')) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setVisibleCount((count) => Math.min(count + 24, filtered.length))
    }, { rootMargin: '220px' })
    observer.observe(librarySentinel.current)
    return () => observer.disconnect()
  }, [filtered.length, screen, visibleCount])

  const openWatch = (anime: Anime) => { setLocalVideoUrl(undefined); setLocalPlaybackRecord(null); setSelected(anime); setScreen('watch') }
  const saveDownloadState = (record: DownloadRecord) => {
    if (removedDownloadsRef.current.has(record.id)) return
    setDownloads((current) => [record, ...current.filter((item) => item.id !== record.id)])
    return putDownloadRecord(record)
  }
  const waitForDownloadResume = async (id: string) => {
    while (pausedDownloadsRef.current.has(id) && !removedDownloadsRef.current.has(id)) {
      setDownloads((current) => current.map((record) => record.id === id ? { ...record, status: 'paused', updatedAt: Date.now() } : record))
      await new Promise<void>((resolve) => resumeResolversRef.current.set(id, resolve))
    }
  }
  const queueDownloads = (records: DownloadRecord[]) => {
    const additions = records.filter((record) => {
      removedDownloadsRef.current.delete(record.id)
      return !queuedDownloadsRef.current.has(record.id) && !downloads.some((saved) => saved.id === record.id && (saved.status === 'downloaded' || saved.status === 'downloading' || saved.status === 'queued'))
    })
    if (!additions.length) return
    additions.forEach((record) => {
      queuedDownloadsRef.current.add(record.id)
      const queued = { ...record, status: 'queued' as const, updatedAt: Date.now(), error: undefined }
      setDownloads((current) => [queued, ...current.filter((item) => item.id !== queued.id)])
      void putDownloadRecord(queued).catch(() => setDownloads((current) => current.map((item) => item.id === queued.id ? { ...item, status: 'failed', error: 'Could not save this download to this device.' } : item)))
    })
    downloadQueueRef.current = downloadQueueRef.current.then(async () => {
      for (const queued of additions) {
        if (removedDownloadsRef.current.has(queued.id)) continue
        let active: DownloadRecord = { ...queued, status: 'downloading', updatedAt: Date.now(), bytesDownloaded: queued.bytesDownloaded ?? 0, totalBytes: queued.totalBytes ?? 0, transferSpeed: 0, error: undefined }
        const controller = new AbortController()
        activeDownloadRef.current = { id: queued.id, controller }
        try {
          await waitForDownloadResume(queued.id)
          if (removedDownloadsRef.current.has(queued.id)) continue
          active = { ...active, status: 'downloading', updatedAt: Date.now() }
          await saveDownloadState(active)
          const animeCover = offlineCoverUrlsByAnimeId.get(queued.animeId)
          const coverCandidates = [animeCover, queued.posterUrl].filter((url): url is string => !!url?.trim())
          for (const coverUrl of [...new Set(coverCandidates)]) {
            try { await cacheOfflineCover(queued.animeId, coverUrl); break } catch { continue }
          }
          const media = await fetchAndSaveDownload(active, {
            signal: controller.signal,
            waitIfPaused: () => waitForDownloadResume(queued.id),
            onProgress: (progress) => {
              active = { ...active, ...progress, status: pausedDownloadsRef.current.has(queued.id) ? 'paused' : 'downloading', updatedAt: Date.now() }
              saveDownloadState(active)?.catch(() => undefined)
            },
          })
          if (removedDownloadsRef.current.has(queued.id)) continue
          const complete = { ...active, status: 'downloaded' as const, media, bytesDownloaded: media.size, totalBytes: media.size, transferSpeed: 0, updatedAt: Date.now() }
          await putDownloadRecord(complete)
          setDownloads((current) => [complete, ...current.filter((item) => item.id !== complete.id)])
        } catch (cause) {
          if (removedDownloadsRef.current.has(queued.id)) continue
          const message = cause instanceof Error ? cause.message : 'The file could not be downloaded.'
          const failed = { ...active, status: 'failed' as const, error: message.includes('Failed to fetch') ? 'The file host blocked browser downloads (CORS). Check its access settings.' : message, updatedAt: Date.now(), media: undefined }
          try { await putDownloadRecord(failed) } catch { failed.error = `${failed.error} The device could not save the download record.` }
          setDownloads((current) => [failed, ...current.filter((item) => item.id !== failed.id)])
        } finally {
          if (activeDownloadRef.current?.id === queued.id) activeDownloadRef.current = null
          queuedDownloadsRef.current.delete(queued.id)
          pausedDownloadsRef.current.delete(queued.id)
          resumeResolversRef.current.get(queued.id)?.()
          resumeResolversRef.current.delete(queued.id)
        }
      }
    }).catch(() => undefined)
  }
  const pauseDownload = (id: string) => {
    pausedDownloadsRef.current.add(id)
    if (activeDownloadRef.current?.id === id) {
      const record = downloads.find((item) => item.id === id)
      if (record) saveDownloadState({ ...record, status: 'paused', updatedAt: Date.now() })?.catch(() => undefined)
    } else {
      const record = downloads.find((item) => item.id === id)
      if (record) saveDownloadState({ ...record, status: 'paused', updatedAt: Date.now() })?.catch(() => undefined)
    }
  }
  const resumeDownload = (id: string) => {
    pausedDownloadsRef.current.delete(id)
    resumeResolversRef.current.get(id)?.()
    resumeResolversRef.current.delete(id)
    const record = downloads.find((item) => item.id === id)
    if (record) saveDownloadState({ ...record, status: activeDownloadRef.current?.id === id ? 'downloading' : 'queued', updatedAt: Date.now() })?.catch(() => undefined)
  }
  const removeDownloads = async (ids: string[]) => {
    ids.forEach((id) => {
      removedDownloadsRef.current.add(id)
      pausedDownloadsRef.current.delete(id)
      if (activeDownloadRef.current?.id === id) activeDownloadRef.current.controller.abort()
      resumeResolversRef.current.get(id)?.()
      resumeResolversRef.current.delete(id)
    })
    await deleteDownloadRecords(ids)
    setDownloads((current) => current.filter((record) => !ids.includes(record.id)))
    if (localPlaybackRecord && ids.includes(localPlaybackRecord.id)) {
      setLocalVideoUrl(undefined)
      setLocalPlaybackRecord(null)
    }
  }
  const saveSeries = (records: DownloadRecord[], saved: boolean) => {
    const savedAt = saved ? Date.now() : undefined
    records.forEach((record) => {
      const updated = { ...record, savedAt, updatedAt: Date.now() }
      setDownloads((current) => current.map((item) => item.id === updated.id ? updated : item))
      void putDownloadRecord(updated).catch(() => undefined)
    })
  }
  const playDownload = (record: DownloadRecord) => {
    if (!record.media) return
    setLocalVideoUrl(URL.createObjectURL(record.media))
    setLocalPlaybackRecord(record)
    setScreen('downloads')
  }
  const closeOfflinePlayer = () => {
    setLocalVideoUrl(undefined)
    setLocalPlaybackRecord(null)
  }
  const saveOfflineProgress = (currentTime: number, duration: number) => {
    if (!localPlaybackRecord || !duration || Math.abs(currentTime - lastProgressSaveRef.current) < 2) return
    lastProgressSaveRef.current = currentTime
    const updated = { ...localPlaybackRecord, watchProgress: Math.max(0, Math.min(100, currentTime / duration * 100)), updatedAt: Date.now() }
    setLocalPlaybackRecord(updated)
    setDownloads((current) => current.map((record) => record.id === updated.id ? updated : record))
    void putDownloadRecord(updated).catch(() => undefined)
  }
  if (!authResolved)  return <main className="startup-screen" aria-label="Loading Hyperol" />
  if (!user && !guest) return <AuthScreen mode={authMode} setMode={setAuthMode} onGuest={() => { setGuest(true); setScreen('home') }} />

  const handleLogout = async () => {
    setGuest(false)
    setUser(null)
    if (auth.currentUser) await signOut(auth)
    setScreen('home')
  }

  const saveAnime = async (form: FormData, id?: string) => {
    if (!adminOnly) return
    const title = String(form.get('title') ?? '').trim()
    const posterUrl = String(form.get('posterUrl') ?? '').trim()
    const categoriesValue = JSON.parse(String(form.get('categories') ?? '[]')) as string[]
    const chosenCategories = categoriesValue.filter((category) => categories.includes(category as (typeof categories)[number]))
    if (!title || !posterUrl || !chosenCategories.length) throw new Error('Required anime details are missing.')
    const existing = id ? animes.find((anime) => anime.id === id) : undefined
    const submittedCategoryRanks = JSON.parse(String(form.get('categoryRanks') ?? '{}')) as Record<string, number>
    const categoryRanks = Object.fromEntries(chosenCategories.map((category) => {
      const currentRank = Number(submittedCategoryRanks[category] ?? existing?.categoryRanks?.[category])
      const nextRank = Math.max(0, ...animes.filter((anime) => anime.id !== id && getAnimeCategories(anime).includes(category)).map((anime) => anime.categoryRanks?.[category] ?? 0)) + 1
      return [category, Number.isFinite(currentRank) && currentRank > 0 ? currentRank : nextRank]
    }))
    const seasons = JSON.parse(String(form.get('seasons') ?? '[]'))
    const showInTop20 = String(form.get('showInTop20')) === 'true'
    const heroImageUrl = String(form.get('heroImageUrl') ?? '').trim()
    const requestedRank = Math.max(1, Math.min(20, Number(form.get('heroRank')) || existing?.heroRank || 1))
    const animeRef = id ? doc(db, 'anime', id) : doc(collection(db, 'anime'))
    const animeData = {
      title,
      category: chosenCategories[0],
      categories: chosenCategories,
      categoryRanks,
      posterUrl,
      language: String(form.get('language') ?? existing?.language ?? 'Hindi'),
      stream480p: String(form.get('stream480p') ?? '').trim(),
      stream720p: String(form.get('stream720p') ?? '').trim(),
      seasons,
      showInTop20,
      heroImageUrl,
      heroRank: showInTop20 ? requestedRank : 0,
    }

    const featuredBefore = animes
      .filter((anime) => anime.showInTop20 && anime.id !== id)
      .sort((left, right) => (left.heroRank ?? 99) - (right.heroRank ?? 99))
    const featuredAfter = [...featuredBefore]
    if (showInTop20) featuredAfter.splice(Math.min(requestedRank - 1, featuredAfter.length), 0, { ...animeData, id: animeRef.id } as Anime)
    const visibleFeatured = featuredAfter.slice(0, 20)
    const batch = writeBatch(db)
    for (const oldAnime of featuredBefore) {
      const rank = visibleFeatured.findIndex((item) => item.id === oldAnime.id)
      batch.update(doc(db, 'anime', oldAnime.id), { showInTop20: rank >= 0, heroRank: rank >= 0 ? rank + 1 : 0 })
    }
    const assignedRank = visibleFeatured.findIndex((item) => item.id === animeRef.id)
    const finalData = { ...animeData, heroRank: showInTop20 && assignedRank >= 0 ? assignedRank + 1 : 0 }
    if (id) batch.set(animeRef, finalData, { merge: true })
    else batch.set(animeRef, { ...finalData, createdAt: serverTimestamp() })
    await batch.commit()
  }

  const deleteAnime = async (id: string) => {
    if (!adminOnly) return
    await deleteDoc(doc(db, 'anime', id))
  }

  const reorderHeroes = async (ordered: Anime[]) => {
    if (!adminOnly) return
    const batch = writeBatch(db)
    ordered.forEach((anime, index) => batch.update(doc(db, 'anime', anime.id), { showInTop20: true, heroRank: index + 1 }))
    await batch.commit()
  }

  const reorderCategory = async (category: string, ordered: Anime[]) => {
    if (!adminOnly) return
    const batch = writeBatch(db)
    ordered.forEach((anime, index) => batch.update(doc(db, 'anime', anime.id), new FieldPath('categoryRanks', category), index + 1))
    await batch.commit()
  }

  const saveOfflineDownloadCover = async (id: string, url: string) => {
    if (!adminOnly) return
    const coverUrl = url.trim()
    await updateDoc(doc(db, 'anime', id), { offlineDownloadCoverUrl: coverUrl })
    const anime = animes.find((item) => item.id === id)
    for (const candidate of [...new Set([coverUrl, anime?.posterUrl].filter((value): value is string => !!value?.trim()))]) {
      try { await cacheOfflineCover(id, candidate); break } catch { continue }
    }
  }

  const saveSearchDiscoveryLists = async (everyoneIsSearching: string[], mostSearchedAnimeIds: string[]) => {
    if (!adminOnly) return
    const uniqueTerms = everyoneIsSearching.map((term) => term.trim()).filter(Boolean)
    const uniqueAnimeIds = [...new Set(mostSearchedAnimeIds)].slice(0, 10)
    await setDoc(doc(db, 'searchSettings', 'discovery'), {
      everyoneIsSearching: uniqueTerms,
      mostSearchedAnimeIds: uniqueAnimeIds,
    }, { merge: true })
  }

  return <main className="app-shell">
    {screen !== 'downloads' && <header className="topbar"><button className="brand" aria-label="Hyperol home" onClick={goHome}><img className="brand-mark" src="/hyperol-logo.png" alt="" width="36" height="36" loading="eager" fetchPriority="high" /></button>{screen === 'search' ? <form className="search-pill" role="search" onSubmit={(event) => { event.preventDefault(); submitSearch() }}><Search size={17} aria-hidden="true" /><input aria-label="Search anime" aria-autocomplete="list" aria-controls="anime-search-suggestions" aria-expanded={Boolean(search.trim() && !searchSubmitted)} value={search} onChange={(event) => { setSearch(event.target.value); setSearchSubmitted(false) }} onKeyDown={(event) => { if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault() }} placeholder="Search anime" autoFocus /><button type="button" aria-label="Clear search" className={`clear-search ${search ? 'visible' : ''}`} onClick={() => { setSearch(''); setSearchSubmitted(false) }}><X size={14} /></button><button className="search-submit" type="submit">Search</button></form> : <button type="button" className="search-pill search-trigger" aria-label="Open anime search" onClick={openSearch}><Search size={17} aria-hidden="true" /><span>Search anime</span></button>}{screen === 'search' && search.trim() && !searchSubmitted && <div id="anime-search-suggestions" className="search-suggestions" role="listbox" aria-label="Matching anime">{searchSuggestions.length ? searchSuggestions.map((anime) => <button type="button" role="option" aria-selected="false" className="search-suggestion" key={anime.id} onClick={() => chooseSearchSuggestion(anime)}><span className="suggestion-poster">{anime.posterUrl && <StableImage src={anime.posterUrl} alt="" loading="lazy" />}</span><span className="suggestion-title">{anime.title}</span><ChevronRight size={16} aria-hidden="true" /></button>) : <p className="suggestion-empty">No matching anime yet.</p>}</div>}</header>}

    {screen === 'home' && (retryingHome || !isOnline || homeConnectionErrorRef.current || animeLoadError ? <section className="home-connection-state" role="status" aria-live="polite">
      {retryingHome ? <><span className="home-loading-spinner" aria-hidden="true" /><p>Checking your connection…</p></> : <><p>Check your internet connection</p><button type="button" className="home-retry-button" onClick={retryHome}>Retry</button></>}
    </section> : <>
      {animeLoading ? <section className="hero-section" aria-hidden="true"><div className="loading-hero" /></section> : carouselItems.length > 0 ? <section className="hero-section" aria-label="Top 20 hero banners"><div className="hero-frame" onTouchStart={(event) => { event.currentTarget.dataset.touchX = String(event.touches[0].clientX) }} onTouchEnd={(event) => { const start = Number(event.currentTarget.dataset.touchX); const delta = event.changedTouches[0].clientX - start; if (Math.abs(delta) > 40) setHeroIndex((index) => (index + (delta < 0 ? 1 : carouselItems.length - 1)) % carouselItems.length) }}>
        {carouselItems.map((anime, index) => <img key={`${anime.id}-${index}`} src={anime.heroImageUrl || anime.posterUrl || undefined} alt="" className={`hero-image${index === heroIndex ? ' is-active' : ''}`} loading="eager" decoding="sync" fetchPriority={index === heroIndex ? 'high' : 'auto'} />)}
        <div className="hero-shade" /><div className="hero-copy"><span className="rank-badge">#{carouselItems[heroIndex]?.heroRank ?? heroIndex + 1}</span><h1>{carouselItems[heroIndex]?.title}</h1><button className="watch-button" onClick={() => openWatch(carouselItems[heroIndex])}><Play size={14} fill="currentColor" /> Watch</button></div>
        {carouselItems.length > 1 && <><button className="carousel-arrow prev" aria-label="Previous banner" onClick={() => setHeroIndex((index) => (index + carouselItems.length - 1) % carouselItems.length)}><ChevronLeft /></button><button className="carousel-arrow next" aria-label="Next banner" onClick={() => setHeroIndex((index) => (index + 1) % carouselItems.length)}><ChevronRight /></button><div className="hero-dots">{carouselItems.map((anime, index) => <button key={anime.id} aria-label={`Show banner ${index + 1}`} className={index === heroIndex ? 'active' : ''} onClick={() => setHeroIndex(index)} />)}</div></>}
      </div></section> : <section className="empty-hero"><Sparkles size={18} /><span>Discover your next favorite</span></section>}
      {categories.map((category) => <AnimeRow key={category} category={category} items={animes.filter((anime) => getAnimeCategories(anime).includes(category)).sort((left, right) => compareCategoryOrder(left, right, category))} loading={animeLoading} loadError={animeLoadError} onSelect={openWatch} />)}
      <section className="all-section"><div className="section-heading"><div><span className="eyebrow">THE LIBRARY</span><h2>View All</h2></div><span className="count-label">{animes.length} titles</span></div>{animeLoading ? <AnimeGridSkeleton /> : animeLoadError ? <p className="row-empty" role="status">Unable to load anime right now.</p> : animes.length === 0 ? <EmptyState /> : <><div className="anime-grid">{animes.slice(0, visibleCount).map((anime) => <AnimeCard key={anime.id} anime={anime} onSelect={() => openWatch(anime)} />)}</div>{visibleCount < animes.length && <div ref={librarySentinel} className="load-more" role="status" aria-label="Loading more anime">Scroll for more</div>}</>}</section>
    </>)}

    {screen === 'search' && <section className="page-section search-page">
      {search.trim() && searchSubmitted ? <>
        <div className="search-results-heading"><span className="eyebrow">SEARCH RESULTS</span><p>{searchResults.length} {searchResults.length === 1 ? 'title' : 'titles'} for <strong>{search.trim()}</strong></p></div>
        {animeLoading ? <AnimeGridSkeleton /> : animeLoadError ? <p className="row-empty" role="status">Unable to load anime right now.</p> : searchResults.length ? <div className="anime-grid">{searchResults.map((anime) => <AnimeCard key={anime.id} anime={anime} onSelect={() => openWatch(anime)} />)}</div> : <EmptyState message="No anime found." />}
      </> : <>
        <div className="discovery-heading"><span className="eyebrow">FIND YOUR NEXT SERIES</span><h1>Search</h1><p>Pick up where you left off or see what’s popular.</p></div>
        {animeLoading ? <AnimeGridSkeleton /> : animeLoadError ? <p className="row-empty" role="status">Unable to load anime right now.</p> : <>
          <section className="search-discovery-section" aria-labelledby="recent-heading">
            <div className="search-section-heading"><h2 id="recent-heading">Recent</h2><button type="button" className="search-clear-history" disabled={!recentSearches.length} onClick={() => setRecentSearches([])}>Clear</button></div>
            {recentSearches.length ? <div className="search-chips">{recentSearches.map((term) => <button type="button" className="search-chip" key={term} onClick={() => submitSearch(term)}>{term}</button>)}</div> : <p className="search-hint">Your searches will appear here.</p>}
          </section>
          <section className="search-discovery-section" aria-labelledby="everyone-searching-heading">
            <div className="search-section-heading"><h2 id="everyone-searching-heading">Everyone is searching</h2></div>
            {trendingTerms.length ? <div className="search-chips">{trendingTerms.map((term) => <button type="button" className="search-chip trending-chip" key={term} onClick={() => submitSearch(term)}>{term}</button>)}</div> : <p className="search-hint">Popular titles will appear here.</p>}
          </section>
          <section className="search-discovery-section ranked-search-section" aria-labelledby="most-searched-heading">
            <div className="search-section-heading"><h2 id="most-searched-heading">Most searched</h2></div>
            {rankedAnime.length ? <ol className="ranked-search-list">{rankedAnime.map((anime, index) => <li key={anime.id}><span className="search-rank">{index + 1}</span><button type="button" className="ranked-search-item" onClick={() => openWatch(anime)}><span className="ranked-search-poster">{anime.posterUrl && <StableImage src={anime.posterUrl} alt="" loading="lazy" />}</span><span className="ranked-search-copy"><strong>{anime.title}</strong><span>{getAnimeCategories(anime).slice(0, 2).join(' · ') || 'Anime'}</span></span><ChevronRight size={17} aria-hidden="true" /></button></li>)}</ol> : <p className="search-hint">No anime added yet.</p>}
          </section>
        </>}
      </>}
    </section>}
    {screen === 'watch' && <WatchPage item={selected} animes={animes} onSelectAnime={openWatch} onBack={goHome} onViewDownloads={() => setScreen('downloads')} onQueueDownloads={queueDownloads} isPremium={isPremium} onRequirePremium={() => setScreen('premium')} initialEpisodeId={localPlaybackRecord?.episodeId} localVideoUrl={localVideoUrl} onOfflineProgress={saveOfflineProgress} />}
    {screen === 'premium' && <section className="premium-page"><div className="premium-heading"><div className="premium-mark"><Crown size={25} /></div><span className="eyebrow">HYPEROL MEMBERSHIP</span><h1>Choose your plan</h1><p>More ways to enjoy the stories you love.</p></div><div className="premium-plan-list"><article className="premium-plan-card free-plan"><div className="premium-plan-title"><div><span className="eyebrow">START HERE</span><h2>Free</h2></div><span className="plan-price">₹0 <small>/mo</small></span></div><ul><li>Watch available anime</li><li>480p streaming quality</li><li>No monthly subscription</li></ul><button type="button" className="plan-action current-plan-button" disabled>{isPremium ? 'Free Plan' : 'Current Plan'}</button></article><div className="popular-plan-badge">MOST POPULAR</div><article className="premium-plan-card paid-plan"><div className="premium-plan-title"><div><span className="eyebrow">UNLOCK IT ALL</span><h2>Premium</h2></div><span className="plan-price">₹20 <small>/ 1 Month</small></span></div><ul><li>Ad-free Watching</li><li>Offline Downloads</li><li>720p Unlocked</li><li>OVA &amp; Special/Exclusive Episodes</li></ul>{isPremium ? <button type="button" className="plan-action subscribe-button" disabled>Activated</button> : <a className="plan-action subscribe-button" href={`https://wa.me/918653193144?text=${encodeURIComponent('Hi, I would like to subscribe to the ₹20 / 1 Month Premium plan.')}`} target="_blank" rel="noreferrer">Subscribe Now</a>}</article></div></section>}
    {screen === 'downloads' && <>{localPlaybackRecord && localVideoUrl && <OfflineDownloadPlayer record={localPlaybackRecord} records={downloads} videoUrl={localVideoUrl} onPlayRecord={playDownload} onClose={closeOfflinePlayer} onProgress={saveOfflineProgress} />}<DownloadsPage records={downloads} offlineCoverUrlsByAnimeId={offlineCoverUrlsByAnimeId} onBack={goHome} onRetry={(record) => queueDownloads([{ ...record, status: 'queued', error: undefined, updatedAt: Date.now() }])} onPause={pauseDownload} onResume={resumeDownload} onDelete={(ids) => { void removeDownloads(ids).catch(() => undefined) }} onPlay={playDownload} onSaveSeries={saveSeries} /></>}
    {screen === 'profile' && <ProfilePage user={user} guest={guest} isPremium={isPremium} adminOnly={adminOnly} onOpenAdmin={() => setScreen('admin')} onDownloads={() => setScreen('downloads')} onSignOut={handleLogout} />}
    {screen === 'admin' && adminOnly && <AdminPanel animes={animes} users={users} premiumByUid={premiumByUid} onSetUserPremium={setUserPremium} animeLoading={animeLoading} animeLoadError={animeLoadError} searchTags={trendingTerms} mostSearchedAnimeIds={rankedAnime.map((anime) => anime.id)} onSaveSearchLists={saveSearchDiscoveryLists} onSaveAnime={saveAnime} onDeleteAnime={deleteAnime} onReorderHeroes={reorderHeroes} onReorderCategory={reorderCategory} onSaveOfflineDownloadCover={saveOfflineDownloadCover} />}

    {screen !== 'watch' && <nav className="bottom-nav" aria-label="Main navigation">{([{ id: 'home', label: 'Home', icon: Home }, { id: 'search', label: 'Search', icon: Search }, { id: 'premium', label: 'Premium', icon: Crown }, { id: 'downloads', label: 'Downloads', icon: Download }, { id: 'profile', label: 'Profile', icon: UserRound }] as const).map(({ id, label, icon: Icon }) => {
      const isSelected = screen === id || (screen === 'admin' && id === 'profile')
      return <button key={id} aria-current={isSelected ? 'page' : undefined} className={`nav-item${isSelected ? ' selected' : ''}${id === 'premium' ? ' premium-nav-item' : ''}`} onClick={() => id === 'home' ? goHome() : id === 'search' ? openSearch() : setScreen(id)}><span className="nav-icon"><Icon size={id === 'premium' ? 22 : 19} stroke={id === 'premium' ? '#000000' : isSelected ? 'url(#active-nav-gradient)' : undefined} strokeWidth={isSelected || id === 'premium' ? 2.2 : 1.7}>{isSelected && id !== 'premium' && <defs><linearGradient id="active-nav-gradient" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#ff5500" /><stop offset="72%" stopColor="#ff7a00" /><stop offset="100%" stopColor="#ff9900" /></linearGradient></defs>}</Icon></span><span className="nav-label">{label}</span><span className="nav-indicator" aria-hidden="true" /></button>
    })}</nav>}
  </main>
}

function ProfilePage({ user, guest, isPremium, adminOnly, onOpenAdmin, onDownloads, onSignOut }: { user: User | null; guest: boolean; isPremium: boolean; adminOnly: boolean; onOpenAdmin: () => void; onDownloads: () => void; onSignOut: () => Promise<void> }) {
  const displayName = user?.displayName?.trim() || user?.email?.split('@')[0] || 'Guest user'
  const accountLine = guest ? 'Browsing as guest' : user?.email || 'Account details unavailable'
  const menuItems: { label: string; Icon: typeof History; onClick?: () => void }[] = [
    { label: 'Watch History', Icon: History },
    { label: 'Downloads', Icon: Download, onClick: onDownloads },
    { label: 'My List', Icon: Bookmark },
    { label: 'Notifications', Icon: Bell },
    { label: 'Settings', Icon: Settings2 },
    { label: 'My Devices', Icon: Smartphone },
    { label: 'Contact Admin', Icon: Headset },
  ]

  return <section className="profile-page profile-screen">
    <header className="profile-screen-heading">
      <span className="eyebrow">YOUR ACCOUNT</span>
      <h1>Profile</h1>
      <p>Manage your account and membership.</p>
    </header>
    <article className="profile-user-card">
      <div className="profile-user-main">
        <div className="profile-avatar-wrap">
          <div className="profile-user-avatar">{user?.photoURL ? <img src={user.photoURL} alt={`${displayName} avatar`} referrerPolicy="no-referrer" /> : <CircleUserRound size={32} aria-hidden="true" />}</div>
          <span className="profile-avatar-edit" aria-hidden="true"><Pencil size={12} /></span>
        </div>
        <div className="profile-user-details">
          <h2>{displayName}</h2>
          <span className="profile-user-email">{accountLine}</span>
          <span className={`profile-membership-pill${isPremium ? ' premium' : ''}`}><span aria-hidden="true" />{isPremium ? 'Premium Member' : 'Free Member'}</span>
        </div>
      </div>
      {adminOnly && <button type="button" className="profile-admin-button" onClick={onOpenAdmin}><Shield size={17} aria-hidden="true" /><span>Admin Panel</span><ChevronRight size={17} aria-hidden="true" /></button>}
    </article>
    <nav className="profile-menu-card" aria-label="Profile options">
      {menuItems.map(({ label, Icon, onClick }) => <button key={label} type="button" className="profile-menu-row" onClick={onClick} disabled={!onClick}>
        <span className="profile-menu-icon"><Icon size={18} aria-hidden="true" /></span>
        <span className="profile-menu-label">{label}</span>
        {onClick ? <ChevronRight className="profile-menu-chevron" size={17} aria-hidden="true" /> : <span className="profile-soon-pill">Soon</span>}
      </button>)}
    </nav>
    <button type="button" className="profile-signout-button" onClick={() => { void onSignOut() }}><LogOut size={17} aria-hidden="true" />Sign Out</button>
  </section>
}

function AuthScreen({ mode, setMode, onGuest }: { mode: 'login' | 'create'; setMode: (mode: 'login' | 'create') => void; onGuest: () => void }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') ?? '').trim().toLowerCase()
    const password = String(form.get('password') ?? '')
    const displayName = String(form.get('displayName') ?? '').trim()
    setBusy(true)
    try {
      if (mode === 'login') {
        await signInWithEmailAndPassword(auth, email, password)
      } else {
        const credential = await createUserWithEmailAndPassword(auth, email, password)
        if (displayName) await updateProfile(credential.user, { displayName })
        await syncRegisteredUser(credential.user).catch(() => undefined)
      }
    } catch (cause) {
      const code = typeof cause === 'object' && cause !== null && 'code' in cause ? String(cause.code) : ''
      const authErrors: Record<string, string> = {
        'auth/email-already-in-use': 'An account with this email already exists. Try logging in.',
        'auth/invalid-credential': 'Email or password is incorrect.',
        'auth/invalid-email': 'Enter a valid email address.',
        'auth/weak-password': 'Choose a password with at least 6 characters.',
        'auth/too-many-requests': 'Too many attempts. Wait a moment and try again.',
        'auth/network-request-failed': 'Network error. Check your connection and retry.',
      }
      setError(authErrors[code] ?? 'Could not complete authentication. Check your details and try again.')
    } finally { setBusy(false) }
  }
  return <main className="auth-shell"><img className="auth-logo" src="/hyperol-logo.png" alt="Hyperol logo" width="52" height="52" loading="eager" fetchPriority="high" onError={(event) => { event.currentTarget.hidden = true }} /><span className="eyebrow">YOUR NEXT OBSESSION STARTS HERE</span><h1>Stories that<br /><em>stay with you.</em></h1><p className="auth-intro">Anime, all in one place.</p><div className="auth-card"><div className="auth-tabs"><button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>Login</button><button type="button" className={mode === 'create' ? 'active' : ''} onClick={() => setMode('create')}>Create Account</button></div><form onSubmit={submit} className="auth-form">{mode === 'create' && <label>Display name <span className="optional-label">Optional</span><input name="displayName" autoComplete="name" maxLength={80} placeholder="Your name" /></label>}<label>Email address<input name="email" type="email" autoComplete="email" placeholder="you@example.com" required /></label><label>Password<input name="password" type="password" minLength={6} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} placeholder="At least 6 characters" required /></label><button className="primary-action" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Login' : 'Create account'}</button></form>{error && <p role="alert" className="form-error">{error}</p>}<button className="guest-button" onClick={onGuest}>Continue as Guest <ChevronRight size={16} /></button></div><p className="auth-footnote">A home for the stories you love.</p></main>
}

function AnimeRow({ category, items, loading, loadError, onSelect }: { category: string; items: Anime[]; loading: boolean; loadError: boolean; onSelect: (item: Anime) => void }) {
  return <section className="category-section"><div className="section-heading row-heading"><div><span className="eyebrow">CURATED FOR YOU</span><h2>{category}</h2></div>{items.length > 0 && <span className="count-label">{items.length}</span>}</div>{loading ? <div className="row-skeleton" aria-hidden="true"><span /><span /><span /></div> : loadError ? <p className="row-empty" role="status">Unable to load this category.</p> : items.length === 0 ? <p className="row-empty">No anime added yet.</p> : <div className="horizontal-cards">{items.map((anime) => <AnimeCard key={anime.id} anime={anime} onSelect={() => onSelect(anime)} />)}</div>}</section>
}

function AnimeCard({ anime, onSelect }: { anime: Anime; onSelect: () => void }) {
  return <button className="anime-card" onClick={onSelect}><span className="poster-wrap">{anime.posterUrl ? <StableImage src={anime.posterUrl} alt={`${anime.title} poster`} loading="lazy" /> : <span className="poster-empty"><Play size={18} /></span>}<span className="language-badge">{anime.language || 'Hindi'}</span></span><span className="anime-title">{anime.title}</span></button>
}

function EmptyState({ message = 'No anime added yet.' }: { message?: string }) { return <div className="empty-library"><div className="empty-symbol"><Sparkles size={18} /></div><p>{message}</p><span>{message === 'No anime added yet.' ? 'When the library is updated, titles will appear here.' : 'Try another title or clear your search.'}</span></div> }

function AnimeGridSkeleton() { return <div className="anime-grid loading-grid" aria-label="Loading anime" role="status">{Array.from({ length: 6 }, (_, index) => <span className="loading-poster" key={index} />)}</div> }
