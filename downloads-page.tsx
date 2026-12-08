'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, BookmarkCheck, Check, Circle, Download, Pause, Play, RotateCcw, Trash2 } from 'lucide-react'
import { getOfflineCoverBlob, type DownloadRecord } from '@/lib/downloads'
import { StableImage } from '@/components/hyperol/stable-image'

type DownloadsPageProps = {
  records: DownloadRecord[]
  offlineCoverUrlsByAnimeId: Map<string, string | undefined>
  onBack: () => void
  onRetry: (record: DownloadRecord) => void
  onPause: (id: string) => void
  onResume: (id: string) => void
  onDelete: (ids: string[]) => void
  onPlay: (record: DownloadRecord) => void
  onSaveSeries: (records: DownloadRecord[], saved: boolean) => void
}

function formatBytes(bytes = 0) {
  if (!bytes) return '0 KB'
  const megabytes = bytes / 1024 / 1024
  return megabytes >= 1 ? `${megabytes.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function episodeLabel(record: DownloadRecord) {
  return `S${String(record.seasonNumber).padStart(2, '0')} E${String(record.episodeNumber).padStart(2, '0')}`
}

function SeriesPoster({ record, coverUrl, progress, showPlay = false }: { record: DownloadRecord; coverUrl?: string; progress?: number; showPlay?: boolean }) {
  const [cachedUrl, setCachedUrl] = useState<string>()
  const [broken, setBroken] = useState(false)
  const cachedUrlRef = useRef<string | undefined>(undefined)
  const posterUrl = cachedUrl || coverUrl || record.posterUrl

  useEffect(() => {
    let active = true
    setBroken(false)
    setCachedUrl(undefined)
    cachedUrlRef.current = undefined
    try {
      void getOfflineCoverBlob(record.animeId).then((blob) => {
        if (!active || !blob) return
        const objectUrl = URL.createObjectURL(blob)
        cachedUrlRef.current = objectUrl
        setCachedUrl(objectUrl)
      }).catch(() => undefined)
    } catch { /* Keep the network URL and branded fallback available if storage throws synchronously. */ }
    return () => {
      active = false
      if (cachedUrlRef.current) {
        try { URL.revokeObjectURL(cachedUrlRef.current) } catch { /* Ignore unavailable object URL cleanup. */ }
      }
      cachedUrlRef.current = undefined
    }
  }, [record.animeId, coverUrl])

  const handleImageError = async () => {
    if (!cachedUrl) {
      try {
        const blob = await getOfflineCoverBlob(record.animeId)
        if (blob) {
          const objectUrl = URL.createObjectURL(blob)
          cachedUrlRef.current = objectUrl
          setCachedUrl(objectUrl)
          return
        }
      } catch { /* Fall through to the branded placeholder when device storage is unavailable. */ }
    }
    setBroken(true)
  }

  return <span className="download-landscape-poster">
    {posterUrl && !broken ? <StableImage src={posterUrl} alt="" loading="lazy" onError={handleImageError} /> : <span className="download-poster-fallback" role="img" aria-label={`${record.animeTitle} offline cover unavailable`}><StableImage src="/hyperol-logo.png" alt="" width={36} height={36} loading="eager" /></span>}
    {showPlay && <span className="download-poster-play" aria-hidden="true"><Play size={18} fill="currentColor" /></span>}
    {progress !== undefined && <span className="download-poster-progress" aria-label={`${Math.round(progress)}% watched`}><i style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} /></span>}
  </span>
}

export function DownloadsPage({ records, offlineCoverUrlsByAnimeId, onBack, onRetry, onPause, onResume, onDelete, onPlay, onSaveSeries }: DownloadsPageProps) {
  const [openAnime, setOpenAnime] = useState<string | null>(null)
  const [manage, setManage] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const active = records.filter((record) => record.status === 'queued' || record.status === 'downloading' || record.status === 'paused')
  const downloaded = records.filter((record) => record.status === 'downloaded' && record.media)
  const failed = records.filter((record) => record.status === 'failed')
  const groups = useMemo(() => Array.from(downloaded.reduce((map, record) => {
    const list = map.get(record.animeId) ?? []
    list.push(record)
    map.set(record.animeId, list)
    return map
  }, new Map<string, DownloadRecord[]>()).entries()).map(([id, episodes]) => [id, episodes.sort((a, b) => a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber)] as const), [downloaded])
  const currentGroup = groups.find(([id]) => id === openAnime)
  const visibleRecords = openAnime ? currentGroup?.[1] ?? [] : [...active, ...downloaded, ...failed]
  const allSelected = visibleRecords.length > 0 && visibleRecords.every((record) => selectedIds.includes(record.id))
  const toggleSelected = (id: string) => setSelectedIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])
  const toggleAll = () => setSelectedIds((current) => allSelected ? current.filter((id) => !visibleRecords.some((record) => record.id === id)) : Array.from(new Set([...current, ...visibleRecords.map((record) => record.id)])))
  const deleteSelected = () => {
    onDelete(selectedIds)
    setSelectedIds([])
    setManage(false)
  }
  const selectControl = (record: DownloadRecord) => <button type="button" className={`download-select-control ${selectedIds.includes(record.id) ? 'selected' : ''}`} aria-label={`${selectedIds.includes(record.id) ? 'Deselect' : 'Select'} ${record.animeTitle} ${episodeLabel(record)}`} aria-pressed={selectedIds.includes(record.id)} onClick={(event) => { event.stopPropagation(); toggleSelected(record.id) }}>{selectedIds.includes(record.id) ? <Check size={15} /> : <Circle size={17} />}</button>

  return <section className="downloads-page">
    <header className="downloads-toolbar">
      <button type="button" className="downloads-back" aria-label={openAnime ? 'Back to downloads' : 'Back to home'} onClick={() => { if (openAnime) setOpenAnime(null); else onBack() }}><ArrowLeft size={19} /></button>
      <h1>{currentGroup ? currentGroup[1][0]?.animeTitle : 'Downloads'}</h1>
      <div className="downloads-toolbar-actions">
        {manage && selectedIds.length > 0 && <button type="button" className="downloads-delete-selected" onClick={deleteSelected}><Trash2 size={15} /> Delete {selectedIds.length}</button>}
        {!currentGroup && <button type="button" className="downloads-manage" aria-pressed={manage} onClick={() => { setManage((value) => !value); setSelectedIds([]) }}>{manage ? 'Done' : 'Manage'}</button>}
        {currentGroup && <button type="button" className="downloads-manage" aria-pressed={manage} onClick={() => { setManage((value) => !value); setSelectedIds([]) }}>{manage ? 'Done' : 'Manage'}</button>}
      </div>
    </header>

    {manage && <div className="downloads-manage-bar"><span>{selectedIds.length ? `${selectedIds.length} selected` : 'Choose episodes to remove'}</span><button type="button" onClick={toggleAll}>{allSelected ? 'Deselect all' : 'Select all'}</button></div>}

    {currentGroup ? <section className="downloads-section episode-detail-section" aria-label={`${currentGroup[1][0]?.animeTitle} downloaded episodes`}>
      <p className="downloads-detail-caption">SAVED EPISODES · PLAY WITHOUT A CONNECTION</p>
      <div className="download-episode-cards">{currentGroup[1].map((record) => <article className="download-episode-card" key={record.id}>
        {manage && selectControl(record)}
        <button type="button" className="download-episode-play" aria-label={`Play ${record.animeTitle} ${episodeLabel(record)}`} onClick={() => manage ? toggleSelected(record.id) : onPlay(record)}><SeriesPoster record={record} coverUrl={offlineCoverUrlsByAnimeId.get(record.animeId)} progress={record.watchProgress} showPlay /><span className="download-episode-info"><strong>{record.animeTitle} · Episode {record.episodeNumber}</strong><small>{formatBytes(record.media?.size)} · {record.quality}p</small></span></button>
        {!manage && <button type="button" className="download-icon-action" aria-label={`Delete ${record.animeTitle} ${episodeLabel(record)}`} onClick={() => onDelete([record.id])}><Trash2 size={16} /></button>}
      </article>)}</div>
    </section> : <>
      <section className="downloads-section" aria-labelledby="downloading-heading">
        <div className="section-heading"><div><h2 id="downloading-heading">Downloading <span className="downloads-number">({active.length})</span></h2></div></div>
        {active.length ? <div className="download-queue-list">{active.map((record) => {
          const progress = record.totalBytes && record.totalBytes > 0 ? (record.bytesDownloaded ?? 0) / record.totalBytes * 100 : 0
          const state = record.status === 'downloading' ? `${formatBytes(record.transferSpeed)}/s` : record.status === 'paused' ? 'Paused' : 'Waiting'
          return <article className="download-queue-row" key={record.id}>
            {manage && selectControl(record)}
            <SeriesPoster record={record} coverUrl={offlineCoverUrlsByAnimeId.get(record.animeId)} />
            <div className="download-row-copy"><strong>{record.animeTitle}</strong><span>{episodeLabel(record)} · {record.seasonTitle}</span><div className="download-progress-track" role="progressbar" aria-label={`Download progress for ${record.animeTitle} ${episodeLabel(record)}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}><i style={{ width: `${progress}%` }} /></div><div className="download-transfer-info"><small>{formatBytes(record.bytesDownloaded)}</small><small>{state}</small></div></div>
            <div className="download-item-actions">{record.status === 'downloading' || record.status === 'paused' ? <button type="button" className="download-icon-action download-pause-action" aria-label={record.status === 'paused' ? `Resume ${record.animeTitle} ${episodeLabel(record)}` : `Pause ${record.animeTitle} ${episodeLabel(record)}`} onClick={() => record.status === 'paused' ? onResume(record.id) : onPause(record.id)}>{record.status === 'paused' ? <Download size={17} /> : <Pause size={17} />}</button> : <span className="download-waiting-icon"><Download size={16} /></span>}{!manage && <button type="button" className="download-icon-action" aria-label={`Remove ${record.animeTitle} ${episodeLabel(record)}`} onClick={() => onDelete([record.id])}><Trash2 size={15} /></button>}</div>
          </article>
        })}</div> : <p className="downloads-empty">Nothing is downloading right now.</p>}
      </section>

      {failed.length > 0 && <section className="downloads-section"><div className="section-heading"><div><h2>Couldn&apos;t download</h2></div></div><div className="download-queue-list">{failed.map((record) => <article className="download-queue-row failed" key={record.id}>{manage && selectControl(record)}<SeriesPoster record={record} coverUrl={offlineCoverUrlsByAnimeId.get(record.animeId)} /><div className="download-row-copy"><strong>{record.animeTitle}</strong><span>{episodeLabel(record)} · {record.seasonTitle}</span><small>{record.error || 'The file could not be saved. Retry when connected.'}</small></div><div className="download-item-actions"><button type="button" className="download-icon-action" aria-label={`Retry ${record.animeTitle} ${episodeLabel(record)}`} onClick={() => onRetry(record)}><RotateCcw size={16} /></button>{!manage && <button type="button" className="download-icon-action" aria-label={`Remove ${record.animeTitle} ${episodeLabel(record)}`} onClick={() => onDelete([record.id])}><Trash2 size={15} /></button>}</div></article>)}</div></section>}

      <section className="downloads-section downloaded-section" aria-labelledby="downloaded-heading">
        <div className="section-heading"><div><h2 id="downloaded-heading">Downloaded</h2></div><span className="count-label">{groups.length} {groups.length === 1 ? 'series' : 'series'}</span></div>
        {groups.length ? <div className="downloaded-grid">{groups.map(([animeId, episodes]) => {
          const totalBytes = episodes.reduce((total, record) => total + (record.media?.size ?? 0), 0)
          const saved = episodes.every((record) => !!record.savedAt)
          const averageProgress = episodes.reduce((total, record) => total + (record.watchProgress ?? 0), 0) / episodes.length
          return <article className="downloaded-anime" key={animeId}>
            <div className="downloaded-anime-card">
              {manage && <button type="button" className={`download-select-control series-select ${episodes.every((record) => selectedIds.includes(record.id)) ? 'selected' : ''}`} aria-label={`Select ${episodes[0].animeTitle}`} aria-pressed={episodes.every((record) => selectedIds.includes(record.id))} onClick={() => { const ids = episodes.map((record) => record.id); setSelectedIds((current) => ids.every((id) => current.includes(id)) ? current.filter((id) => !ids.includes(id)) : Array.from(new Set([...current, ...ids]))) }}>{episodes.every((record) => selectedIds.includes(record.id)) ? <Check size={15} /> : <Circle size={17} />}</button>}
              <button type="button" className="downloaded-anime-open" aria-label={`Open ${episodes[0].animeTitle}, ${episodes.length} episodes`} onClick={() => { if (manage) { const ids = episodes.map((record) => record.id); setSelectedIds((current) => ids.every((id) => current.includes(id)) ? current.filter((id) => !ids.includes(id)) : Array.from(new Set([...current, ...ids]))) } else setOpenAnime(animeId) }}><SeriesPoster record={episodes[0]} coverUrl={offlineCoverUrlsByAnimeId.get(episodes[0].animeId)} progress={averageProgress} /><span className="downloaded-anime-copy"><strong>{episodes[0].animeTitle}</strong><small>{episodes.length} {episodes.length === 1 ? 'episode' : 'episodes'} · {formatBytes(totalBytes)}</small></span></button>
              <button type="button" className={`download-series-save ${saved ? 'saved' : ''}`} aria-pressed={saved} onClick={() => onSaveSeries(episodes, !saved)}>{saved ? <BookmarkCheck size={15} /> : null}{saved ? 'Saved' : 'Save'}</button>
            </div>
          </article>
        })}</div> : <p className="downloads-empty">Episodes you save will be grouped here by series.</p>}
      </section>
    </>}
  </section>
}
