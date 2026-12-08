'use client'

import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react'
import { ChevronDown, ChevronUp, GripVertical, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { categories, getAnimeCategories, getLegacyVideoStream, type Anime, type Episode, type RegisteredUser, type Season } from '@/lib/hyperol-types'
import { StableImage } from '@/components/hyperol/stable-image'

type AdminPanelProps = {
  animes: Anime[]
  users: RegisteredUser[]
  premiumByUid: Record<string, { isPremium?: boolean; activatedAt?: RegisteredUser['createdAt']; expiresAt?: RegisteredUser['createdAt'] }>
  onSetUserPremium: (uid: string, enabled: boolean) => Promise<void>
  animeLoading: boolean
  animeLoadError: boolean
  searchTags: string[]
  mostSearchedAnimeIds: string[]
  onSaveSearchLists: (searchTags: string[], mostSearchedAnimeIds: string[]) => Promise<void>
  onSaveAnime: (form: FormData, id?: string) => Promise<void>
  onDeleteAnime: (id: string) => Promise<void>
  onReorderHeroes: (ordered: Anime[]) => Promise<void>
  onReorderCategory: (category: string, ordered: Anime[]) => Promise<void>
  onSaveOfflineDownloadCover: (id: string, url: string) => Promise<void>
}

type EditorProps = { anime: Anime | null; onSave: (form: FormData, id?: string) => Promise<void>; onCancel: () => void }
type AdminTab = 'add' | 'all' | 'genres' | 'covers' | 'tags' | 'top-search' | 'heroes' | 'users'

function createEpisode(number: number, id = `episode-${number}`): Episode {
  return { id, number, title: `Episode ${number}`, stream480p: '', stream720p: '', download480p: '', download720p: '' }
}
function createSeason(number: number): Season {
  const id = `season-${number}`
  return { id, number, title: `Season ${number}`, episodes: [createEpisode(1, `${id}-episode-1`)] }
}

function AnimeEditor({ anime, onSave, onCancel }: EditorProps) {
  const [title, setTitle] = useState(anime?.title ?? '')
  const [posterUrl, setPosterUrl] = useState(anime?.posterUrl ?? '')
  const [stream480p, setStream480p] = useState(anime?.stream480p || (anime ? getLegacyVideoStream(anime) : ''))
  const [stream720p, setStream720p] = useState(anime?.stream720p ?? '')
  const [selectedCategories, setSelectedCategories] = useState<string[]>(anime ? getAnimeCategories(anime) : ['Trending'])
  const [categoryRanks, setCategoryRanks] = useState<Record<string, number>>(anime?.categoryRanks ?? {})
  const [showInTop20, setShowInTop20] = useState(anime?.showInTop20 ?? false)
  const [heroImageUrl, setHeroImageUrl] = useState(anime?.heroImageUrl ?? '')
  const [heroRank, setHeroRank] = useState(String(anime?.heroRank || 1))
  const [collapsedSeasons, setCollapsedSeasons] = useState<Set<string>>(new Set())
  const [openEpisodes, setOpenEpisodes] = useState<Set<string>>(new Set())
  const [seasons, setSeasons] = useState<Season[]>(() => (anime?.seasons ?? []).map((season, index) => ({
    id: season.id || `season-${season.number || index + 1}`,
    number: Number(season.number) || index + 1,
    title: season.title || `Season ${index + 1}`,
    episodes: (season.episodes ?? []).map((episode, episodeIndex) => ({
      id: episode.id || `season-${index + 1}-episode-${episode.number || episodeIndex + 1}`,
      number: Number(episode.number) || episodeIndex + 1,
      title: episode.title || `Episode ${episodeIndex + 1}`,
      stream480p: episode.stream480p ?? '', stream720p: episode.stream720p ?? '',
      download480p: episode.download480p ?? '', download720p: episode.download720p ?? '',
    })),
  })))
  const [error, setError] = useState('')
  const toggleCategory = (category: string) => setSelectedCategories((current) => current.includes(category) ? current.filter((value) => value !== category) : [...current, category])
  const updateSeason = (seasonId: string, updater: (season: Season) => Season) => setSeasons((current) => current.map((season) => season.id === seasonId ? updater(season) : season))
  const updateEpisode = (seasonId: string, episodeId: string, field: keyof Episode, value: string) => updateSeason(seasonId, (season) => ({ ...season, episodes: season.episodes.map((episode) => episode.id === episodeId ? { ...episode, [field]: field === 'number' ? Number(value) : value } : episode) }))
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    if (!selectedCategories.length) { setError('Choose at least one category.'); return }
    const form = new FormData(event.currentTarget)
    form.set('categories', JSON.stringify(selectedCategories))
    form.set('categoryRanks', JSON.stringify(categoryRanks))
    form.set('seasons', JSON.stringify(seasons))
    form.set('showInTop20', String(showInTop20))
    try { await onSave(form, anime?.id) } catch { setError('Could not save. Check Firestore access and rules.') }
  }

  return <form className="admin-form" onSubmit={submit}>
    <div className="form-section-heading"><div><span className="eyebrow">ANIME DETAILS</span><h2>{anime ? 'Edit title' : 'Add a title'}</h2></div></div>
    <label>Title<input name="title" value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={120} /></label>
    <label>Poster image URL<input name="posterUrl" type="url" value={posterUrl} onChange={(event) => setPosterUrl(event.target.value)} required /></label>
    <fieldset className="category-picker"><legend>Categories and genres</legend><div className="category-pills">{categories.map((category) => <button key={category} type="button" aria-pressed={selectedCategories.includes(category)} className={`category-pill ${selectedCategories.includes(category) ? 'selected' : ''}`} onClick={() => toggleCategory(category)}>{category}</button>)}</div></fieldset>
    <div className="form-section-heading"><div><span className="eyebrow">STREAM OPTIONS</span><h2>Anime-level streams</h2></div></div>
    <label>480p Stream URL<input name="stream480p" type="url" value={stream480p} onChange={(event) => setStream480p(event.target.value)} placeholder="Optional fallback stream" /></label>
    <label>720p Stream URL<input name="stream720p" type="url" value={stream720p} onChange={(event) => setStream720p(event.target.value)} placeholder="Optional fallback stream" /></label>
    <div className="form-section-heading season-heading"><div><span className="eyebrow">EPISODE LIBRARY</span><h2>Seasons and episodes</h2></div><button type="button" className="small-action" onClick={() => setSeasons((current) => [...current, createSeason(Math.max(0, ...current.map((season) => season.number)) + 1)])}><Plus size={15} /> Add season</button></div>
    {seasons.length === 0 && <p className="form-hint">Add seasons and episodes when the series is ready to stream.</p>}
    <div className="season-editor-list">{seasons.map((season) => {
      const collapsed = collapsedSeasons.has(season.id)
      return <fieldset className={`season-editor ${collapsed ? 'is-collapsed' : ''}`} key={season.id}>
        <div className="season-editor-heading"><button type="button" className="season-collapse-trigger" aria-expanded={!collapsed} onClick={() => setCollapsedSeasons((current) => { const next = new Set(current); next.has(season.id) ? next.delete(season.id) : next.add(season.id); return next })}><ChevronDown className={collapsed ? 'rotate-closed' : ''} size={16} /><span>{season.title || `Season ${season.number}`}</span><small>{season.episodes.length} episodes</small></button><label className="season-title-edit">Season title<input aria-label={`Season ${season.number} title`} value={season.title} onChange={(event) => updateSeason(season.id, (current) => ({ ...current, title: event.target.value }))} /></label><button type="button" className="icon-action danger-action" aria-label={`Remove ${season.title}`} onClick={() => setSeasons((current) => current.filter((value) => value.id !== season.id))}><X size={16} /></button></div>
        {!collapsed && <>
          {season.episodes.map((episode) => {
            const open = openEpisodes.has(episode.id)
            return <div className={`episode-editor ${open ? 'is-open' : 'is-collapsed'}`} key={episode.id}>
              <div className="episode-editor-heading"><button type="button" className="episode-collapse-trigger" aria-expanded={open} onClick={() => setOpenEpisodes((current) => { const next = new Set(current); next.has(episode.id) ? next.delete(episode.id) : next.add(episode.id); return next })}><ChevronDown className={open ? '' : 'rotate-closed'} size={15} /><strong>Episode {episode.number}</strong><span>{episode.title}</span></button><button type="button" className="icon-action danger-action" aria-label={`Remove ${episode.title}`} onClick={() => updateSeason(season.id, (current) => ({ ...current, episodes: current.episodes.filter((value) => value.id !== episode.id) }))}><Trash2 size={14} /></button></div>
              {open && <div className="episode-editor-fields"><label>Episode number<input type="number" min={1} value={episode.number} onChange={(event) => updateEpisode(season.id, episode.id, 'number', event.target.value)} /></label><label>Episode title<input value={episode.title} onChange={(event) => updateEpisode(season.id, episode.id, 'title', event.target.value)} /></label><label>480p Stream URL<input type="url" value={episode.stream480p} onChange={(event) => updateEpisode(season.id, episode.id, 'stream480p', event.target.value)} /></label><label>720p Stream URL<input type="url" value={episode.stream720p} onChange={(event) => updateEpisode(season.id, episode.id, 'stream720p', event.target.value)} /></label><label>480p Download URL<input type="url" value={episode.download480p ?? ''} onChange={(event) => updateEpisode(season.id, episode.id, 'download480p', event.target.value)} placeholder="Direct .mp4 or .mkv link" /></label><label>720p Download URL<input type="url" value={episode.download720p ?? ''} onChange={(event) => updateEpisode(season.id, episode.id, 'download720p', event.target.value)} placeholder="Direct .mp4 or .mkv link" /></label></div>}
            </div>
          })}
          <button type="button" className="small-action add-episode" onClick={() => updateSeason(season.id, (current) => ({ ...current, episodes: [...current.episodes, createEpisode(Math.max(0, ...current.episodes.map((episode) => episode.number)) + 1, `${season.id}-episode-${Date.now()}`)] }))}><Plus size={14} /> Add episode</button>
        </>}
      </fieldset>
    })}</div>
    <fieldset className="hero-feature-fieldset"><legend>Top 20 Hero Banner</legend><label className="checkbox-line"><input type="checkbox" checked={showInTop20} onChange={(event) => setShowInTop20(event.target.checked)} /><span>Show in Top 20 Hero Banner</span></label>{showInTop20 && <><label>Hero Banner image URL <span className="optional-label">Optional · falls back to poster</span><input name="heroImageUrl" type="url" value={heroImageUrl} onChange={(event) => setHeroImageUrl(event.target.value)} placeholder="https://…" /></label><label>Rank<select name="heroRank" value={heroRank} onChange={(event) => setHeroRank(event.target.value)}>{Array.from({ length: 20 }, (_, index) => <option value={index + 1} key={index + 1}>#{index + 1}</option>)}</select></label></>}</fieldset>
    <input type="hidden" name="language" value={anime?.language ?? 'Hindi'} /><button className="primary-action" type="submit">{anime ? <Pencil size={16} /> : <Plus size={16} />}{anime ? 'Save anime' : 'Add anime'}</button>
    {anime && <button type="button" className="guest-button" onClick={onCancel}>Cancel edit</button>}{error && <p className="form-error" role="alert">{error}</p>}
  </form>
}

function OfflineCoverEditor({ anime, onSave }: { anime: Anime; onSave: (id: string, url: string) => Promise<void> }) {
  const [coverUrl, setCoverUrl] = useState(anime.offlineDownloadCoverUrl ?? '')
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const submit = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); setStatus('saving'); try { await onSave(anime.id, coverUrl.trim()); setStatus('saved') } catch { setStatus('error') } }
  return <form className="offline-cover-row" onSubmit={submit}>{anime.posterUrl ? <StableImage className="offline-cover-poster" src={anime.posterUrl} alt={`${anime.title} current poster`} loading="lazy" /> : <span className="offline-cover-poster" aria-hidden="true" />}<div className="offline-cover-meta"><strong>{anime.title}</strong><small>{anime.offlineDownloadCoverUrl ? 'Custom offline cover saved' : 'Using poster image in Downloads'}</small></div><label className="sr-only" htmlFor={`offline-cover-${anime.id}`}>Offline download cover image URL for {anime.title}</label><div className="offline-cover-controls"><input id={`offline-cover-${anime.id}`} className="offline-cover-input" type="url" value={coverUrl} onChange={(event) => { setCoverUrl(event.target.value); setStatus('idle') }} placeholder="16:9 landscape image URL" /><button className="offline-cover-save" type="submit" aria-label={`Save offline cover for ${anime.title}`} disabled={status === 'saving'}>{status === 'saving' ? 'Saving…' : 'Save cover'}</button></div>{status === 'saved' && <p className="offline-cover-feedback" role="status">Cover saved.</p>}{status === 'error' && <p className="offline-cover-feedback error" role="alert">Could not save this cover. Check Firestore access and rules.</p>}</form>
}
function dateFrom(value: RegisteredUser['createdAt']): Date | null {
  if (!value) return null
  const date = value instanceof Date ? value : typeof value === 'string' ? new Date(value) : typeof value.toDate === 'function' ? value.toDate() : null
  return date && !Number.isNaN(date.getTime()) ? date : null
}
function formatDate(value: RegisteredUser['createdAt']): string {
  const date = dateFrom(value)
  return date ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date) : '—'
}
function moveToRank(items: Anime[], id: string, rank: number): Anime[] {
  const from = items.findIndex((item) => item.id === id)
  if (from < 0) return items
  const next = [...items]; const [item] = next.splice(from, 1); next.splice(Math.max(0, Math.min(next.length, rank - 1)), 0, item); return next
}
function moveByOne<T>(items: T[], index: number, delta: number): T[] {
  const target = Math.max(0, Math.min(items.length - 1, index + delta)); const next = [...items]; const [item] = next.splice(index, 1); next.splice(target, 0, item); return next
}

export function AdminPanel({ animes, users, premiumByUid, onSetUserPremium, animeLoading, animeLoadError, searchTags, mostSearchedAnimeIds, onSaveSearchLists, onSaveAnime, onDeleteAnime, onReorderHeroes, onReorderCategory, onSaveOfflineDownloadCover }: AdminPanelProps) {
  const [tab, setTab] = useState<AdminTab>('add')
  const [editingAnime, setEditingAnime] = useState<Anime | null>(null)
  const [selectedCategory, setSelectedCategory] = useState<string>(categories[0])
  const [catalogSearch, setCatalogSearch] = useState('')
  const [coverSearch, setCoverSearch] = useState('')
  const [error, setError] = useState('')
  const [searchTagsDraft, setSearchTagsDraft] = useState(searchTags)
  const [mostSearchedDraft, setMostSearchedDraft] = useState(mostSearchedAnimeIds)
  const [searchTagInput, setSearchTagInput] = useState('')
  const [selectedSearchAnime, setSelectedSearchAnime] = useState('')
  const [searchListsDirty, setSearchListsDirty] = useState(false)
  const [savingSearchLists, setSavingSearchLists] = useState(false)
  const [searchListsSaved, setSearchListsSaved] = useState(false)
  const [pendingPremiumUsers, setPendingPremiumUsers] = useState<Set<string>>(() => new Set())
  const draggedAnimeId = useRef<string | null>(null)
  const draggedSearchTagIndex = useRef<number | null>(null)
  const draggedSearchAnimeId = useRef<string | null>(null)
  useEffect(() => { if (!searchListsDirty) { setSearchTagsDraft(searchTags); setMostSearchedDraft(mostSearchedAnimeIds) } }, [searchListsDirty, searchTags, mostSearchedAnimeIds])
  const featured = animes.filter((anime) => anime.showInTop20).sort((a, b) => (a.heroRank ?? 99) - (b.heroRank ?? 99)).slice(0, 20)
  const categoryItems = animes.filter((anime) => getAnimeCategories(anime).includes(selectedCategory)).sort((a, b) => (a.categoryRanks?.[selectedCategory] ?? Number.MAX_SAFE_INTEGER) - (b.categoryRanks?.[selectedCategory] ?? Number.MAX_SAFE_INTEGER) || a.title.localeCompare(b.title))
  const catalogItems = [...animes].sort((a, b) => (a.categoryRanks?.['All Anime'] ?? Number.MAX_SAFE_INTEGER) - (b.categoryRanks?.['All Anime'] ?? Number.MAX_SAFE_INTEGER) || a.title.localeCompare(b.title)).filter((anime) => anime.title.toLowerCase().includes(catalogSearch.trim().toLowerCase()))
  const coverItems = animes.filter((anime) => anime.title.toLowerCase().includes(coverSearch.trim().toLowerCase()))
  const setDirty = () => { setSearchListsDirty(true); setSearchListsSaved(false) }
  const reorder = async (mode: 'hero' | 'category', category: string, ordered: Anime[]) => { setError(''); try { if (mode === 'hero') await onReorderHeroes(ordered); else await onReorderCategory(category, ordered) } catch { setError('Could not update ordering. Check Firestore access and rules.') } }
  const handleAnimeSave = async (form: FormData, id?: string) => { setError(''); await onSaveAnime(form, id); setEditingAnime(null); setTab('all') }
  const handleDelete = async (anime: Anime) => { setError(''); try { await onDeleteAnime(anime.id) } catch { setError('Could not delete this anime. Check Firestore access and rules.') } }
  const toggleUserPremium = async (uid: string, enabled: boolean) => {
    setPendingPremiumUsers((current) => new Set(current).add(uid))
    setError('')
    try { await onSetUserPremium(uid, enabled) } catch { setError('Could not update this user’s Premium status. Check Firestore access and rules.') }
    finally { setPendingPremiumUsers((current) => { const next = new Set(current); next.delete(uid); return next }) }
  }
  const addSearchTag = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const term = searchTagInput.trim(); if (!term || searchTagsDraft.some((entry) => entry.toLowerCase() === term.toLowerCase())) return; setSearchTagsDraft((current) => [...current, term]); setSearchTagInput(''); setDirty() }
  const reorderSearchTags = (from: number, to: number) => { if (from === to || from < 0 || from >= searchTagsDraft.length) return; setSearchTagsDraft((current) => moveByOne(current, from, to - from)); setDirty() }
  const reorderMostSearched = (sourceId: string, targetId: string) => { const from = mostSearchedDraft.indexOf(sourceId); const to = mostSearchedDraft.indexOf(targetId); if (from < 0 || to < 0 || from === to) return; setMostSearchedDraft((current) => moveByOne(current, from, to - from)); setDirty() }
  const saveSearchLists = async () => { setError(''); setSavingSearchLists(true); setSearchListsSaved(false); try { await onSaveSearchLists(searchTagsDraft.map((tag) => tag.trim()).filter(Boolean), mostSearchedDraft.slice(0, 10)); setSearchListsDirty(false); setSearchListsSaved(true) } catch { setError('Could not save search lists. Check Firestore access and rules.') } finally { setSavingSearchLists(false) } }
  const dragAnime = (list: Anime[], mode: 'hero' | 'category', category: string, anime: Anime) => ({ draggable: true, onDragStart: (event: DragEvent<HTMLDivElement>) => { draggedAnimeId.current = anime.id; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', anime.id) }, onDragOver: (event: DragEvent<HTMLDivElement>) => event.preventDefault(), onDrop: (event: DragEvent<HTMLDivElement>) => { event.preventDefault(); const source = event.dataTransfer.getData('text/plain') || draggedAnimeId.current; const from = list.findIndex((item) => item.id === source); const to = list.findIndex((item) => item.id === anime.id); if (from < 0 || to < 0 || from === to) return; const ordered = [...list]; const [item] = ordered.splice(from, 1); ordered.splice(to, 0, item); void reorder(mode, category, ordered); draggedAnimeId.current = null }, onDragEnd: () => { draggedAnimeId.current = null } })
  const edit = (anime: Anime) => { setEditingAnime(anime); setTab('add'); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  const statusBlock = animeLoading ? <p className="row-empty" role="status">Loading anime…</p> : animeLoadError ? <p className="row-empty" role="status">Unable to load anime right now.</p> : animes.length === 0 ? <p className="row-empty">No anime added yet.</p> : null

  const tabs: { id: AdminTab; label: string; count?: number }[] = [
    { id: 'add', label: 'Add Anime' }, { id: 'all', label: 'All Anime', count: animes.length }, { id: 'genres', label: 'Genres' }, { id: 'covers', label: 'Offline Covers' }, { id: 'tags', label: 'Search Tags' }, { id: 'top-search', label: 'Top 10 Search' }, { id: 'heroes', label: 'Top 20 Hero' }, { id: 'users', label: 'Users', count: users.length },
  ]

  return <section className="admin-page"><span className="eyebrow">RESTRICTED ACCESS</span><h1>Admin Panel</h1><p className="admin-desc">Manage anime, discovery lists, and registered users.</p>
    <div className="admin-tabs" role="tablist" aria-label="Admin sections">{tabs.map(({ id, label, count }) => <button key={id} id={`admin-tab-${id}`} role="tab" aria-selected={tab === id} aria-controls={`admin-panel-${id}`} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{label}{count !== undefined && <span className="tab-count">{count}</span>}</button>)}</div>
    {error && <p className="admin-error" role="alert">{error}</p>}
    <div id={`admin-panel-${tab}`} role="tabpanel" aria-labelledby={`admin-tab-${tab}`}>
      {tab === 'add' && <AnimeEditor key={editingAnime?.id ?? 'new'} anime={editingAnime} onSave={handleAnimeSave} onCancel={() => setEditingAnime(null)} />}
      {tab === 'all' && <section className="ordering-section"><div className="section-heading"><div><span className="eyebrow">FULL CATALOG</span><h2>All anime</h2></div><span className="count-label">{animes.length} titles</span></div><label className="admin-filter"><Search size={16} /><span className="sr-only">Search catalog by title</span><input value={catalogSearch} onChange={(event) => setCatalogSearch(event.target.value)} placeholder="Search anime titles" /></label>{statusBlock ?? <div className="admin-list">{catalogItems.map((anime, index) => <div className="admin-list-item reorderable-item catalog-admin-row" key={anime.id} {...dragAnime(catalogItems, 'category', 'All Anime', anime)}><GripVertical className="drag-handle" size={16} /><span className="list-rank">#{index + 1}</span>{anime.posterUrl && <img className="list-thumb" src={anime.posterUrl} alt={`${anime.title} poster`} loading="lazy" />}<span className="list-title">{anime.title}<small>{getAnimeCategories(anime).join(' · ') || 'Uncategorized'}</small></span><button type="button" aria-label={`Edit ${anime.title}`} onClick={() => edit(anime)}><Pencil size={15} /></button><button type="button" className="danger-action" aria-label={`Delete ${anime.title}`} onClick={() => void handleDelete(anime)}><Trash2 size={15} /></button></div>)}</div>}</section>}
      {tab === 'genres' && <section className="ordering-section"><div className="section-heading"><div><span className="eyebrow">RANKED LIBRARY</span><h2>{selectedCategory}</h2></div></div><div className="genre-subtabs" role="tablist" aria-label="Genre categories">{categories.map((category) => <button type="button" role="tab" aria-selected={selectedCategory === category} className={selectedCategory === category ? 'active' : ''} key={category} onClick={() => setSelectedCategory(category)}>{category}</button>)}</div>{categoryItems.length === 0 ? <p className="row-empty">No anime in {selectedCategory} yet.</p> : <div className="admin-list">{categoryItems.map((anime, index) => <div className="admin-list-item reorderable-item" key={anime.id} {...dragAnime(categoryItems, 'category', selectedCategory, anime)}><GripVertical className="drag-handle" size={16} /><span className="list-rank">#{index + 1}</span>{anime.posterUrl && <img className="list-thumb" src={anime.posterUrl} alt={`${anime.title} poster`} loading="lazy" />}<span className="list-title">{anime.title}</span><input className="rank-control font-mono" type="number" min={1} max={categoryItems.length} aria-label={`Rank for ${anime.title}`} defaultValue={index + 1} onBlur={(event) => { const rank = Number(event.currentTarget.value); if (rank > 0 && rank <= categoryItems.length && rank !== index + 1) void reorder('category', selectedCategory, moveToRank(categoryItems, anime.id, rank)) }} /><button type="button" aria-label={`Move ${anime.title} up`} disabled={!index} onClick={() => void reorder('category', selectedCategory, moveByOne(categoryItems, index, -1))}><ChevronUp size={15} /></button><button type="button" aria-label={`Move ${anime.title} down`} disabled={index === categoryItems.length - 1} onClick={() => void reorder('category', selectedCategory, moveByOne(categoryItems, index, 1))}><ChevronDown size={15} /></button><button type="button" aria-label={`Edit ${anime.title}`} onClick={() => edit(anime)}><Pencil size={15} /></button><button type="button" className="danger-action" aria-label={`Delete ${anime.title}`} onClick={() => void handleDelete(anime)}><Trash2 size={15} /></button></div>)}</div>}</section>}
      {tab === 'covers' && <section className="ordering-section"><div className="section-heading"><div><span className="eyebrow">DOWNLOAD ARTWORK</span><h2>Offline download covers</h2></div><span className="count-label">{animes.length} titles</span></div><p className="offline-cover-note">Add a 16:9 landscape image URL for Downloads. Leave it blank to use the current poster.</p><label className="admin-filter"><Search size={16} /><span className="sr-only">Search titles for offline covers</span><input value={coverSearch} onChange={(event) => setCoverSearch(event.target.value)} placeholder="Search titles" /></label>{statusBlock ?? <div className="offline-cover-list">{coverItems.map((anime) => <OfflineCoverEditor key={anime.id} anime={anime} onSave={onSaveOfflineDownloadCover} />)}</div>}</section>}
      {tab === 'tags' && <section className="ordering-section"><div className="section-heading"><div><span className="eyebrow">SEARCH DISCOVERY</span><h2>Everyone is searching</h2></div><span className="count-label">{searchTagsDraft.length} tags</span></div><p className="form-hint">Edit, reorder, or remove phrases shown on the Search page.</p><form className="search-tag-add-form" onSubmit={addSearchTag}><label htmlFor="new-search-tag">Add a search tag</label><div className="search-tag-add-controls"><input id="new-search-tag" value={searchTagInput} onChange={(event) => setSearchTagInput(event.target.value)} maxLength={80} placeholder="Enter a phrase" /><button className="small-action" type="submit" disabled={!searchTagInput.trim()}><Plus size={14} /> Add tag</button></div></form><div className="admin-list">{searchTagsDraft.map((term, index) => <div className="admin-list-item search-admin-row" key={`${term}-${index}`} draggable onDragStart={(event) => { draggedSearchTagIndex.current = index; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', String(index)) }} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); const from = Number(event.dataTransfer.getData('text/plain') || draggedSearchTagIndex.current); if (Number.isInteger(from)) reorderSearchTags(from, index); draggedSearchTagIndex.current = null }}><GripVertical className="drag-handle" size={16} aria-hidden="true" /><input aria-label={`Search tag ${index + 1}`} className="search-tag-input" value={term} maxLength={80} onChange={(event) => { setSearchTagsDraft((current) => current.map((value, at) => at === index ? event.target.value : value)); setDirty() }} /><button type="button" aria-label={`Move tag ${index + 1} up`} disabled={!index} onClick={() => reorderSearchTags(index, index - 1)}><ChevronUp size={15} /></button><button type="button" aria-label={`Move tag ${index + 1} down`} disabled={index === searchTagsDraft.length - 1} onClick={() => reorderSearchTags(index, index + 1)}><ChevronDown size={15} /></button><button type="button" className="danger-action" aria-label={`Remove tag ${term}`} onClick={() => { setSearchTagsDraft((current) => current.filter((_, at) => at !== index)); setDirty() }}><Trash2 size={15} /></button></div>)}</div><button className="primary-action save-search-lists" type="button" onClick={() => void saveSearchLists()} disabled={savingSearchLists}>{savingSearchLists ? 'Saving…' : 'Save search tags'}</button>{searchListsSaved && <p className="saved-note" role="status">Search tags saved.</p>}</section>}
      {tab === 'top-search' && <section className="ordering-section"><div className="section-heading"><div><span className="eyebrow">CURATED RANKING</span><h2>Most searched</h2></div><span className="count-label">{mostSearchedDraft.length} / 10</span></div><p className="form-hint">Pick up to 10 titles, then drag or use the arrows to rank them.</p><div className="search-anime-add-controls"><label className="sr-only" htmlFor="search-anime-select">Choose anime to add</label><select id="search-anime-select" value={selectedSearchAnime} onChange={(event) => setSelectedSearchAnime(event.target.value)} disabled={mostSearchedDraft.length >= 10}><option value="">Choose an anime</option>{animes.filter((anime) => !mostSearchedDraft.includes(anime.id)).map((anime) => <option key={anime.id} value={anime.id}>{anime.title}</option>)}</select><button type="button" className="small-action" disabled={!selectedSearchAnime || mostSearchedDraft.length >= 10} onClick={() => { if (selectedSearchAnime) { setMostSearchedDraft((current) => [...current, selectedSearchAnime].slice(0, 10)); setSelectedSearchAnime(''); setDirty() } }}><Plus size={14} /> Add anime</button></div><div className="admin-list">{mostSearchedDraft.map((id, index) => { const anime = animes.find((item) => item.id === id); if (!anime) return null; return <div className="admin-list-item search-admin-row" key={id} draggable onDragStart={(event) => { draggedSearchAnimeId.current = id; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', id) }} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); reorderMostSearched(event.dataTransfer.getData('text/plain') || draggedSearchAnimeId.current || '', id); draggedSearchAnimeId.current = null }}><GripVertical className="drag-handle" size={16} /><span className="list-rank">#{index + 1}</span>{anime.posterUrl && <img className="list-thumb" src={anime.posterUrl} alt="" />}<span className="list-title">{anime.title}</span><button type="button" aria-label={`Move ${anime.title} up`} disabled={!index} onClick={() => { setMostSearchedDraft((current) => moveByOne(current, index, -1)); setDirty() }}><ChevronUp size={15} /></button><button type="button" aria-label={`Move ${anime.title} down`} disabled={index === mostSearchedDraft.length - 1} onClick={() => { setMostSearchedDraft((current) => moveByOne(current, index, 1)); setDirty() }}><ChevronDown size={15} /></button><button type="button" className="danger-action" aria-label={`Remove ${anime.title}`} onClick={() => { setMostSearchedDraft((current) => current.filter((value) => value !== id)); setDirty() }}><Trash2 size={15} /></button></div> })}</div><button className="primary-action save-search-lists" type="button" onClick={() => void saveSearchLists()} disabled={savingSearchLists}>{savingSearchLists ? 'Saving…' : 'Save Most Searched list'}</button>{searchListsSaved && <p className="saved-note" role="status">Search lists saved.</p>}</section>}
      {tab === 'heroes' && <section className="ordering-section"><div className="section-heading"><div><span className="eyebrow">FEATURED CAROUSEL</span><h2>Top 20 Hero Banners</h2></div><span className="count-label">{featured.length} / 20</span></div>{featured.length === 0 ? <p className="row-empty">Enable Top 20 placement in an anime&apos;s form to feature it here.</p> : <div className="admin-list">{featured.map((anime, index) => <div className="admin-list-item reorderable-item" key={anime.id} {...dragAnime(featured, 'hero', '', anime)}><GripVertical className="drag-handle" size={16} /><span className="list-rank">#{index + 1}</span>{anime.posterUrl && <img className="list-thumb" src={anime.heroImageUrl || anime.posterUrl} alt="" />}<span className="list-title">{anime.title}</span><button type="button" aria-label={`Move ${anime.title} up`} disabled={!index} onClick={() => void reorder('hero', '', moveByOne(featured, index, -1))}><ChevronUp size={15} /></button><button type="button" aria-label={`Move ${anime.title} down`} disabled={index === featured.length - 1} onClick={() => void reorder('hero', '', moveByOne(featured, index, 1))}><ChevronDown size={15} /></button><button type="button" aria-label={`Edit ${anime.title}`} onClick={() => edit(anime)}><Pencil size={15} /></button></div>)}</div>}</section>}
      {tab === 'users' && <section className="users-section"><div className="section-heading"><div><span className="eyebrow">FIRESTORE DIRECTORY</span><h2>Registered users</h2></div><span className="count-label">{users.length} total</span></div>{users.length === 0 ? <p className="row-empty">No user profiles have synced yet.</p> : <div className="users-list">{users.map((user) => {
        const membership = premiumByUid[user.uid]
        const premiumActive = membership?.isPremium === true && (dateFrom(membership.expiresAt)?.getTime() ?? 0) > Date.now()
        const pending = pendingPremiumUsers.has(user.uid)
        return <article className="user-list-item" key={user.uid}><div className="user-list-heading"><strong>{user.displayName?.trim() || 'Name unavailable'}</strong><span>{user.email || 'Email unavailable'}</span></div><div className="user-list-dates"><span>Joined {formatDate(user.createdAt)}</span><span>Last login {formatDate(user.lastLoginAt)}</span></div><div className="user-premium-controls"><div className="user-premium-state"><strong className={premiumActive ? 'is-premium' : ''}>{premiumActive ? 'Premium' : 'Free'}</strong>{premiumActive && <span>Activated on: {formatDate(membership?.activatedAt)}</span>}</div><button type="button" className={`user-premium-toggle ${premiumActive ? '' : 'enable'}`} disabled={pending} aria-label={`${premiumActive ? 'Turn Premium off for' : 'Turn Premium on for'} ${user.displayName?.trim() || user.email || 'user'}`} onClick={() => void toggleUserPremium(user.uid, !premiumActive)}>{pending ? 'Updating…' : premiumActive ? 'Turn Premium Off' : 'Turn Premium On'}</button></div></article>
      })}</div>}</section>}
    </div>
  </section>
}
