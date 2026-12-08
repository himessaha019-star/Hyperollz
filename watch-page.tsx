'use client'

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Drawer } from '@base-ui/react/drawer'
import { ArrowLeft, Check, ChevronDown, Circle, CircleCheck, Download, FastForward, Maximize, Minimize, Pause, Play, Rewind } from 'lucide-react'
import { getAnimeCategories, getAnimeSeasons, type Anime, type Episode, type Season } from '@/lib/hyperol-types'
import type { DownloadQuality, DownloadRecord } from '@/lib/downloads'
import { StableImage } from '@/components/hyperol/stable-image'

type WatchPageProps = {
  item: Anime | null
  animes: Anime[]
  onSelectAnime: (item: Anime) => void
  onBack: () => void
  onViewDownloads: () => void
  onQueueDownloads: (records: DownloadRecord[]) => void
  isPremium: boolean
  onRequirePremium: () => void
  initialEpisodeId?: string
  localVideoUrl?: string
  onOfflineProgress?: (currentTime: number, duration: number) => void
}

function cleanEpisodeTitle(episode: Episode) {
  const title = episode.title?.trim() ?? ''
  const suffix = title.replace(/^episode\s*\d+\s*[:–—.-]?\s*/i, '').trim()
  return suffix ? `Episode ${episode.number}: ${suffix}` : `Episode ${episode.number}`
}

function formatTime(seconds: number) {
  const safeSeconds = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
  const minutes = Math.floor(safeSeconds / 60)
  const remainder = safeSeconds % 60
  return `${minutes}:${String(remainder).padStart(2, '0')}`
}

function streamType(url: string) {
  const path = url.split(/[?#]/, 1)[0].toLowerCase()
  if (path.endsWith('.m3u8')) return 'application/vnd.apple.mpegurl'
  if (path.endsWith('.webm')) return 'video/webm'
  if (path.endsWith('.ogg') || path.endsWith('.ogv')) return 'video/ogg'
  return 'video/mp4'
}

type PlayerQuality = 480 | 720

function PlyrVideo({ episode, autoPlay, onNext, hasNext, onDownload, localStream, onProgress, isPremium = false, onRequirePremium, initialQuality }: { episode: Episode | null; autoPlay: boolean; onNext: () => void; hasNext: boolean; onDownload: () => void; localStream?: string; onProgress?: (currentTime: number, duration: number) => void; isPremium?: boolean; onRequirePremium?: () => void; initialQuality?: PlayerQuality }) {
  const frameRef = useRef<HTMLDivElement | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const controlsTimerRef = useRef<number | null>(null)
  const previousEpisodeIdRef = useRef(episode?.id)
  const stream480p = episode?.stream480p || ''
  const stream720p = episode?.stream720p || ''
  const [quality, setQuality] = useState<PlayerQuality>(() => initialQuality ?? (isPremium && stream720p ? 720 : 480))
  const requiresPremium = !isPremium && !localStream

  useEffect(() => {
    setQuality(initialQuality ?? (isPremium && stream720p ? 720 : 480))
  }, [episode?.id, initialQuality, isPremium, stream720p])
  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [controlsVisible, setControlsVisible] = useState(true)
  const controlsVisibleRef = useRef(true)
  const pointerMoveRevealedRef = useRef(false)
  const [seeking, setSeeking] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const selectedStream = localStream || (quality === 480 ? stream480p : stream720p)
  const progress = duration > 0 ? Math.min(100, currentTime / duration * 100) : 0

  useEffect(() => {
    const video = videoRef.current
    if (!video || !selectedStream) return

    const episodeChanged = previousEpisodeIdRef.current !== episode?.id
    previousEpisodeIdRef.current = episode?.id
    const resumeTime = episodeChanged ? 0 : video.currentTime
    const resumePlayback = episodeChanged ? autoPlay : autoPlay || !video.paused

    if (episodeChanged) {
      video.pause()
      setCurrentTime(0)
      setDuration(0)
      setSeeking(false)
      setPlaying(false)
      controlsVisibleRef.current = true
      pointerMoveRevealedRef.current = false
      setControlsVisible(true)
      if (controlsTimerRef.current !== null) window.clearTimeout(controlsTimerRef.current)
      controlsTimerRef.current = null
    }

    const handleMetadata = () => {
      if (resumeTime > 0 && Number.isFinite(video.duration)) video.currentTime = Math.min(resumeTime, video.duration)
      setDuration(Number.isFinite(video.duration) ? video.duration : 0)
      setCurrentTime(video.currentTime || 0)
      if (resumePlayback) void video.play().catch(() => undefined)
    }

    video.addEventListener('loadedmetadata', handleMetadata, { once: true })
    video.load()
    return () => video.removeEventListener('loadedmetadata', handleMetadata)
  }, [selectedStream, autoPlay])

  useEffect(() => {
    const updateFullscreen = () => setFullscreen(document.fullscreenElement === frameRef.current)
    document.addEventListener('fullscreenchange', updateFullscreen)
    return () => document.removeEventListener('fullscreenchange', updateFullscreen)
  }, [])

  const clearControlsTimer = () => {
    if (controlsTimerRef.current !== null) window.clearTimeout(controlsTimerRef.current)
    controlsTimerRef.current = null
  }

  const scheduleControlsHide = () => {
    clearControlsTimer()
    if (!playing || seeking) return
    controlsTimerRef.current = window.setTimeout(() => {
      controlsVisibleRef.current = false
      setControlsVisible(false)
      controlsTimerRef.current = null
    }, 3000)
  }

  const showControls = () => {
    controlsVisibleRef.current = true
    setControlsVisible(true)
    scheduleControlsHide()
  }

  useEffect(() => {
    clearControlsTimer()
    if (!playing || seeking) {
      controlsVisibleRef.current = true
      setControlsVisible(true)
      return
    }
    controlsVisibleRef.current = true
    setControlsVisible(true)
    scheduleControlsHide()
    return clearControlsTimer
  }, [playing, seeking])

  const revealControls = () => showControls()

  const toggleControlsFromVideo = () => {
    if (pointerMoveRevealedRef.current) {
      pointerMoveRevealedRef.current = false
      scheduleControlsHide()
      return
    }
    if (!playing) {
      controlsVisibleRef.current = true
      setControlsVisible(true)
      clearControlsTimer()
      return
    }
    if (controlsVisibleRef.current) {
      clearControlsTimer()
      controlsVisibleRef.current = false
      setControlsVisible(false)
    } else {
      showControls()
    }
  }

  const togglePlayback = () => {
    const video = videoRef.current
    if (!video || !selectedStream) return
    if (video.paused) void video.play().catch(() => undefined)
    else video.pause()
  }

  const seekBy = (amount: number) => {
    const video = videoRef.current
    if (!video || !Number.isFinite(video.duration)) return
    video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + amount))
  }

  const seekTo = (value: number) => {
    const video = videoRef.current
    if (!video || !Number.isFinite(video.duration)) return
    video.currentTime = value
    setCurrentTime(value)
  }

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await frameRef.current?.requestFullscreen()
    } catch {
      setFullscreen(false)
    }
  }

  const selectQuality = (nextQuality: PlayerQuality) => {
    if (nextQuality === 720 && requiresPremium) {
      onRequirePremium?.()
      return
    }
    if (nextQuality === 480 ? !stream480p : !stream720p) return
    setQuality(nextQuality)
  }

  return <div className={`player-frame ${controlsVisible ? '' : 'player-controls-hidden'}`} ref={frameRef} onPointerMove={(event) => { if (event.pointerType === 'mouse') { if (!controlsVisibleRef.current) pointerMoveRevealedRef.current = true; revealControls() } }} onClick={(event) => { if (event.target === event.currentTarget || event.target === videoRef.current) toggleControlsFromVideo() }} onFocusCapture={revealControls}>
    <video
      ref={videoRef}
      className="player-video player-video-fit"
      playsInline
      autoPlay={autoPlay}
      preload="metadata"
      poster="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1' height='1'%3E%3Crect width='1' height='1' fill='%23000000'/%3E%3C/svg%3E"
      aria-label={episode ? cleanEpisodeTitle(episode) : 'Video player'}
      onPlay={() => setPlaying(true)}
      onPause={() => setPlaying(false)}
      onSeeking={() => setSeeking(true)}
      onSeeked={() => setSeeking(false)}
      onTimeUpdate={(event) => { const video = event.currentTarget; const time = video.currentTime || 0; const length = Number.isFinite(video.duration) ? video.duration : 0; setCurrentTime(time); onProgress?.(time, length) }}
      onDurationChange={(event) => setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
      onLoadedMetadata={(event) => setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
    >
      {selectedStream && <source src={selectedStream} type={streamType(selectedStream)} />}
    </video>
    <div className="player-bottom-shade" aria-hidden="true" />
    <div className="player-center-controls" aria-label="Playback controls">
      <button type="button" className="player-seek-button" aria-label="Back 10 seconds" disabled={!selectedStream} onClick={() => seekBy(-10)}><Rewind aria-hidden="true" /><span>-10s</span></button>
      <button type="button" className="player-play-button" aria-label={playing ? 'Pause' : 'Play'} aria-pressed={playing} disabled={!selectedStream} onClick={togglePlayback}>{playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" fill="currentColor" />}</button>
      <button type="button" className="player-seek-button" aria-label="Forward 10 seconds" disabled={!selectedStream} onClick={() => seekBy(10)}><FastForward aria-hidden="true" /><span>+10s</span></button>
    </div>
    <div className="player-bottom-controls">
      <input
        className="player-progress"
        type="range"
        min="0"
        max={Math.max(duration, 0)}
        step="0.1"
        value={Math.min(currentTime, duration)}
        aria-label="Seek video"
        disabled={!selectedStream || duration <= 0}
        style={{ '--player-progress': `${progress}%` } as CSSProperties}
        onPointerDown={() => setSeeking(true)}
        onPointerUp={() => setSeeking(false)}
        onPointerCancel={() => setSeeking(false)}
        onChange={(event) => seekTo(Number(event.currentTarget.value))}
      />
      <div className="player-control-row">
        <span className="player-time" aria-live="off">{formatTime(currentTime)} / {formatTime(duration)}</span>
        <div className="player-control-actions">
          <button type="button" className="player-download-button" aria-label="Download episodes" title="Download episodes" onClick={() => requiresPremium ? onRequirePremium?.() : onDownload()}><Download aria-hidden="true" /></button>
          <div className="player-quality-options" aria-label="Video quality">
            <button type="button" className={`player-pill ${quality === 480 ? 'is-active' : ''}`} aria-label="480p quality" aria-pressed={quality === 480} disabled={!stream480p} onClick={() => selectQuality(480)}>480p</button>
            <button type="button" className={`player-pill ${quality === 720 ? 'is-active' : ''}`} aria-label="720p quality" aria-pressed={quality === 720} disabled={!stream720p && !requiresPremium} onClick={() => selectQuality(720)}>720p</button>
          </div>
          <button type="button" className="player-pill player-next-button" aria-label="Next episode" disabled={!hasNext} onClick={onNext}>Next</button>
          <button type="button" className="player-icon-button" aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'} onClick={() => void toggleFullscreen()}>{fullscreen ? <Minimize aria-hidden="true" /> : <Maximize aria-hidden="true" />}</button>
        </div>
      </div>
    </div>
  </div>
}

export function OfflineDownloadPlayer({ record, records, videoUrl, onPlayRecord, onClose, onProgress }: { record: DownloadRecord; records: DownloadRecord[]; videoUrl: string; onPlayRecord: (record: DownloadRecord) => void; onClose: () => void; onProgress?: (currentTime: number, duration: number) => void }) {
  const episodes = records.filter((item) => item.status === 'downloaded' && item.media && item.animeId === record.animeId).sort((a, b) => a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber)
  const currentIndex = episodes.findIndex((item) => item.id === record.id)
  const nextRecord = currentIndex >= 0 ? episodes[currentIndex + 1] : undefined
  const episode: Episode = { id: record.episodeId, number: record.episodeNumber, title: record.episodeTitle, stream480p: record.url, stream720p: record.url }

  return <section className="offline-inline-player" aria-label={`Offline player for ${record.animeTitle}`}>
    <div className="offline-player-heading"><div><strong>Playing offline</strong><span>{record.animeTitle} · Episode {record.episodeNumber}</span></div><button type="button" className="download-icon-action" aria-label="Close offline player" onClick={onClose}><ArrowLeft size={18} /></button></div>
    <PlyrVideo key={`${record.animeId}-offline`} episode={episode} autoPlay onNext={() => { if (nextRecord) onPlayRecord(nextRecord) }} hasNext={!!nextRecord} onDownload={() => undefined} localStream={videoUrl} onProgress={onProgress} initialQuality={record.quality} />
  </section>
}

function BottomSheet({ open, onOpenChange, title, description, children }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; description: string; children: ReactNode }) {
  return <Drawer.Root open={open} onOpenChange={onOpenChange}>
    <Drawer.Portal><Drawer.Backdrop className="watch-sheet-backdrop" /><Drawer.Viewport className="watch-sheet-viewport"><Drawer.Popup className="watch-sheet-popup">
      <div className="sheet-grabber" aria-hidden="true" /><Drawer.Content className="watch-sheet-content"><Drawer.Title className="watch-sheet-title">{title}</Drawer.Title><Drawer.Description className="watch-sheet-description">{description}</Drawer.Description>{children}</Drawer.Content>
    </Drawer.Popup></Drawer.Viewport></Drawer.Portal>
  </Drawer.Root>
}

export function WatchPage({ item, animes, onSelectAnime, onBack, onViewDownloads, onQueueDownloads, isPremium, onRequirePremium, initialEpisodeId, localVideoUrl, onOfflineProgress }: WatchPageProps) {
  const seasons = useMemo(() => item ? getAnimeSeasons(item) : [], [item])
  const playlist = useMemo(() => seasons.flatMap((season) => season.episodes.map((episode) => ({ season, episode }))), [seasons])
  const [seasonId, setSeasonId] = useState('')
  const [episodeId, setEpisodeId] = useState('')
  const [autoplayEpisodeId, setAutoplayEpisodeId] = useState<string | null>(null)
  const [seasonSheetOpen, setSeasonSheetOpen] = useState(false)
  const [episodeSheetOpen, setEpisodeSheetOpen] = useState(false)
  const [downloadSheetOpen, setDownloadSheetOpen] = useState(false)
  const [promptOpen, setPromptOpen] = useState(false)
  const [quality, setQuality] = useState<DownloadQuality>(720)
  const [selectedEpisodes, setSelectedEpisodes] = useState<string[]>([])
  const [queueing, setQueueing] = useState(false)
  const activeSeason = seasons.find((season) => season.id === seasonId) ?? seasons[0] ?? null
  const activeEpisode = activeSeason?.episodes.find((episode) => episode.id === episodeId) ?? activeSeason?.episodes[0] ?? null
  const activeIndex = playlist.findIndex(({ season, episode }) => season.id === activeSeason?.id && episode.id === activeEpisode?.id)
  const nextItem = activeIndex >= 0 ? playlist[activeIndex + 1] : undefined
  const related = useMemo(() => {
    if (!item) return []
    const currentCategories = getAnimeCategories(item)
    const others = animes.filter((anime) => anime.id !== item.id)
    return [...others.filter((anime) => getAnimeCategories(anime).some((category) => currentCategories.includes(category))), ...others.filter((anime) => !getAnimeCategories(anime).some((category) => currentCategories.includes(category)))].slice(0, 12)
  }, [animes, item])
  const seasonDownloadable = (activeSeason?.episodes ?? []).filter((episode) => !!(quality === 480 ? episode.download480p : episode.download720p))

  useEffect(() => {
    const requested = initialEpisodeId ? seasons.find((season) => season.episodes.some((episode) => episode.id === initialEpisodeId)) : undefined
    const firstSeason = requested ?? seasons[0]
    const firstEpisode = firstSeason?.episodes.find((episode) => episode.id === initialEpisodeId) ?? firstSeason?.episodes[0]
    setSeasonId(firstSeason?.id ?? '')
    setEpisodeId(firstEpisode?.id ?? '')
    setAutoplayEpisodeId(localVideoUrl ? firstEpisode?.id ?? null : null)
    setSelectedEpisodes([])
  }, [item?.id, seasons, initialEpisodeId, localVideoUrl])

  const chooseSeason = (id: string) => {
    const nextSeason = seasons.find((season) => season.id === id)
    setSeasonId(id)
    setEpisodeId(nextSeason?.episodes[0]?.id ?? '')
    setAutoplayEpisodeId(nextSeason?.episodes[0]?.id ?? null)
    setSeasonSheetOpen(false)
  }

  const chooseEpisode = (episode: Episode) => {
    setEpisodeId(episode.id)
    setAutoplayEpisodeId(episode.id)
    setEpisodeSheetOpen(false)
  }

  const playNext = () => {
    if (!nextItem) return
    setSeasonId(nextItem.season.id)
    setEpisodeId(nextItem.episode.id)
    setAutoplayEpisodeId(nextItem.episode.id)
  }

  const toggleEpisode = (episode: Episode) => {
    if (!(quality === 480 ? episode.download480p : episode.download720p)) return
    setSelectedEpisodes((current) => current.includes(episode.id) ? current.filter((id) => id !== episode.id) : [...current, episode.id])
  }

  const selectAll = () => setSelectedEpisodes((current) => current.length === seasonDownloadable.length ? [] : seasonDownloadable.map((episode) => episode.id))

  const beginDownloads = () => {
    if (!item || !activeSeason || !selectedEpisodes.length) return
    setQueueing(true)
    const batch: DownloadRecord[] = activeSeason.episodes.filter((episode) => selectedEpisodes.includes(episode.id)).sort((a, b) => a.number - b.number).map((episode) => ({
      id: `${item.id}:${episode.id}:${quality}`,
      animeId: item.id,
      animeTitle: item.title,
      posterUrl: item.posterUrl,
      seasonId: activeSeason.id,
      seasonTitle: activeSeason.title,
      seasonNumber: activeSeason.number,
      episodeId: episode.id,
      episodeNumber: episode.number,
      episodeTitle: cleanEpisodeTitle(episode),
      quality,
      url: quality === 480 ? episode.download480p ?? '' : episode.download720p ?? '',
      status: 'queued',
      updatedAt: Date.now(),
    }))
    onQueueDownloads(batch)
    setDownloadSheetOpen(false)
    setPromptOpen(true)
    setSelectedEpisodes([])
    setQueueing(false)
  }

  return <section className="watch-page"><button className="back-button" onClick={onBack}><ArrowLeft size={18} /> Back to browse</button>
    <PlyrVideo key={`${item?.id ?? 'empty'}-${localVideoUrl ? 'offline' : 'online'}`} episode={activeEpisode} autoPlay={Boolean(localVideoUrl) || activeEpisode?.id === autoplayEpisodeId} onNext={playNext} hasNext={!!nextItem} onDownload={() => setDownloadSheetOpen(true)} localStream={localVideoUrl} onProgress={localVideoUrl ? onOfflineProgress : undefined} isPremium={isPremium} onRequirePremium={onRequirePremium} />
    <div className="watch-actions items-stretch"><div className="watch-switchers">
      <button type="button" className="switcher-button" disabled={!seasons.length} aria-label={`Choose season, current ${activeSeason?.title ?? 'unavailable'}`} onClick={() => setSeasonSheetOpen(true)}><span><small>SEASON</small><strong>{activeSeason?.title ?? 'No season'}</strong></span><ChevronDown size={17} /></button>
      <button type="button" className="switcher-button" disabled={!activeSeason?.episodes.length} aria-label={`Choose episode, current ${activeEpisode ? cleanEpisodeTitle(activeEpisode) : 'unavailable'}`} onClick={() => setEpisodeSheetOpen(true)}><span><small>EPISODE</small><strong>{activeEpisode ? cleanEpisodeTitle(activeEpisode) : 'No episode'}</strong></span><ChevronDown size={17} /></button>
    </div></div>
    <BottomSheet open={seasonSheetOpen} onOpenChange={setSeasonSheetOpen} title="Choose a season" description="Select a season to update the episode list."><div className="sheet-options">{seasons.map((season) => <button type="button" className={`sheet-option ${season.id === activeSeason?.id ? 'active' : ''}`} key={season.id} onClick={() => chooseSeason(season.id)}><span>{season.title}</span>{season.id === activeSeason?.id && <Check size={17} />}</button>)}</div></BottomSheet>
    <BottomSheet open={episodeSheetOpen} onOpenChange={setEpisodeSheetOpen} title="Choose an episode" description={activeSeason?.title ?? 'No season selected'}><div className="sheet-options">{activeSeason?.episodes.map((episode) => <button type="button" className={`sheet-option ${episode.id === activeEpisode?.id ? 'active' : ''}`} key={episode.id} onClick={() => chooseEpisode(episode)}><span><strong>{cleanEpisodeTitle(episode)}</strong></span>{episode.id === activeEpisode?.id && <Check size={17} />}</button>)}</div></BottomSheet>
    <BottomSheet open={downloadSheetOpen} onOpenChange={setDownloadSheetOpen} title="Download episodes" description={`${item?.title ?? 'Anime'} · ${activeSeason?.title ?? 'No season selected'}`}>
      <div className="download-season-tabs" role="group" aria-label="Choose download season">{seasons.map((season) => <button type="button" key={season.id} className={season.id === activeSeason?.id ? 'active' : ''} onClick={() => { setSeasonId(season.id); setSelectedEpisodes([]) }}>{season.title}</button>)}</div>
      <div className="download-quality-row"><span>Quality</span><div role="group" aria-label="Download quality">{([480, 720] as const).map((option) => <button type="button" key={option} className={quality === option ? 'active' : ''} onClick={() => { setQuality(option); setSelectedEpisodes([]) }}>{option}p</button>)}</div></div>
      <button type="button" className="download-select-all" aria-pressed={seasonDownloadable.length > 0 && selectedEpisodes.length === seasonDownloadable.length} disabled={!seasonDownloadable.length} onClick={selectAll}><span>{seasonDownloadable.length > 0 && selectedEpisodes.length === seasonDownloadable.length ? <CircleCheck size={19} /> : <Circle size={19} />}Select All</span><small>{seasonDownloadable.length} available</small></button>
      <div className="download-episode-list">{activeSeason?.episodes.map((episode) => {
        const available = !!(quality === 480 ? episode.download480p : episode.download720p)
        const selected = selectedEpisodes.includes(episode.id)
        return <button type="button" className={`download-episode-option ${selected ? 'selected' : ''}`} key={episode.id} disabled={!available} aria-pressed={selected} onClick={() => toggleEpisode(episode)}><span className="download-selection-icon">{selected ? <CircleCheck size={20} /> : <Circle size={20} />}</span><span className="download-episode-copy"><strong>{cleanEpisodeTitle(episode)}</strong><small>{available ? `${quality}p download available` : `No ${quality}p link`}</small></span><Download size={16} className="download-row-icon" /></button>
      })}</div>
      <button type="button" className="download-start-button" disabled={!selectedEpisodes.length || queueing} onClick={beginDownloads}>{queueing ? 'Adding to queue…' : `Download ${selectedEpisodes.length || ''} ${selectedEpisodes.length === 1 ? 'episode' : 'episodes'}`}</button>
    </BottomSheet>
    <BottomSheet open={promptOpen} onOpenChange={setPromptOpen} title="Downloads added" description="Your episodes are being saved one at a time in order."><div className="download-prompt-actions"><button type="button" className="download-watch-now" onClick={() => setPromptOpen(false)}>Watch Now</button><button type="button" className="download-view-now" onClick={() => { setPromptOpen(false); onViewDownloads() }}>View Downloads</button></div></BottomSheet>
    <div className="watch-details"><span className="eyebrow">NOW PLAYING</span><h1>{item?.title ?? 'Anime'}</h1><p>{activeSeason && activeEpisode ? `${activeSeason.title} · ${cleanEpisodeTitle(activeEpisode)}` : 'Enjoy the story.'}</p></div>
    <section className="related-section"><div className="section-heading"><div><span className="eyebrow">KEEP WATCHING</span><h2>More Like This</h2></div></div>{related.length ? <div className="horizontal-cards related-cards">{related.map((anime) => <button className="anime-card" key={anime.id} onClick={() => onSelectAnime(anime)}><span className="poster-wrap">{anime.posterUrl ? <StableImage src={anime.posterUrl} alt={`${anime.title} poster`} loading="lazy" /> : <span className="poster-empty"><Play size={18} /></span>}<span className="language-badge">{anime.language || 'Hindi'}</span></span><span className="anime-title">{anime.title}</span></button>)}</div> : <p className="row-empty">More anime will appear here as the library grows.</p>}</section>
  </section>
}
