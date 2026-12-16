import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  getSongs, getAnalytics, getPlaylists, getArtists, ping, getPlaylist,
  getWrappedAnalytics, getPeriodAnalytics, toggleDownload, getBaseUrl, syncLogs, setServerOnline,
} from '../api/client';
import { kvGet, kvSet, type PlaylogEntry } from '../storage/db';
import { flushAll, getQueuedLogs, subscribePlaylogs } from '../storage/playlogQueue';
import { notifyLyricsUpdated } from '../storage/lyricsCache';
import {
  initSongStorage, getDownloadedIds, subscribeDownloads,
  downloadSong, deleteSongLocal, syncDownloadedSongs,
} from '../storage/songStorage';
import type { Song, Analytics, Artist, Playlist, PlaylistDetail } from '../types';

interface DataState {
  songs: Song[];
  analytics: Analytics | null;
  analyticsLoading: boolean;
  playlists: Playlist[];
  artists: Artist[];
  online: boolean;
  syncing: boolean;
  syncOk: boolean | null;
  lastSyncedAt: number | null;
  error: string | null;
  imgVersion: number;
  downloadProgress: Record<string, number>;
  queuedLogs: PlaylogEntry[];
}

interface DataActions {
  refreshSongs: () => Promise<void>;
  refreshAnalytics: () => Promise<void>;
  refreshPlaylists: () => Promise<void>;
  refreshArtists: () => Promise<void>;
  refreshAll: () => Promise<void>;
  checkOnline: () => Promise<boolean>;
  syncNow: () => Promise<boolean>;
  setSongs: (songs: Song[]) => void;
  bumpImgVersion: () => void;
  loadPlaylist: (id: string) => Promise<PlaylistDetail | null>;
  loadWrapped: (year: number) => Promise<any | null>;
  loadPeriodAnalytics: (period: 'week' | 'month' | 'year', key?: string) => Promise<{ keys: string[]; key: string; snapshot: any | null }>;
  downloadSongs: (songs: Song[]) => Promise<{ ok: number; failed: number }>;
  removeDownloads: (songs: Song[]) => Promise<void>;
}

type DataContextType = DataState & DataActions;

const DataContext = createContext<DataContextType | null>(null);

const CACHE_SONGS = 'mp_cached_songs';
const CACHE_PLAYLISTS = 'mp_cached_playlists';
const CACHE_ARTISTS = 'mp_cached_artists';
const CACHE_ANALYTICS = 'mp_cached_analytics';
const playlistKey = (id: string) => `mp_cached_playlist_${id}`;
const wrappedKey = (year: number) => `mp_cached_wrapped_${year}`;
const periodKeysCacheKey = (period: string) => `mp_cached_period_keys_${period}`;
const periodSnapshotCacheKey = (period: string, key: string) => `mp_cached_period_${period}_${key}`;

export function DataProvider({ children }: { children: React.ReactNode }) {
  const [rawSongs, setSongsRaw] = useState<Song[]>([]);
  const setSongs = useCallback((val: Song[]) => {
    const list = Array.isArray(val) ? val : [];
    setSongsRaw(list);
    kvSet(CACHE_SONGS, list);
  }, []);
  const [rawAnalytics, setRawAnalytics] = useState<Analytics | null>(null);
  const analyticsRef = useRef<Analytics | null>(null);
  const recommendationsRef = useRef<any[] | null>(null);
  const wasHiddenRef = useRef(false);
  const [queuedLogs, setQueuedLogs] = useState<PlaylogEntry[]>([]);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [playlists, setPlaylistsRaw] = useState<Playlist[]>([]);
  const [artists, setArtistsRaw] = useState<Artist[]>([]);
  const [online, setOnline] = useState(false);
  const onlineRef = useRef(false);
  const [syncing, setSyncing] = useState(false);
  const [syncOk, setSyncOk] = useState<boolean | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const syncPromiseRef = useRef<Promise<boolean> | null>(null);
  const lastAutoSyncRef = useRef<number>(0);
  const [error, setError] = useState<string | null>(null);
  const [imgVersion, setImgVersion] = useState(0);
  const [downloadVersion, setDownloadVersion] = useState(0);
  const [downloadProgress, setDownloadProgress] = useState<Record<string, number>>({});

  const bumpImgVersion = useCallback(() => setImgVersion(v => v + 1), []);

  // The local IndexedDB copy is the source of truth for "downloaded", not the server flag.
  useEffect(() => {
    initSongStorage();
    return subscribeDownloads(() => setDownloadVersion(v => v + 1));
  }, []);

  // Track queued offline playlogs so analytics and play counts update live while offline.
  useEffect(() => {
    const reload = () => { getQueuedLogs().then(setQueuedLogs).catch(() => {}); };
    reload();
    return subscribePlaylogs(reload);
  }, []);

  const songs = useMemo(() => {
    const ids = getDownloadedIds();
    const pendingBySong = new Map<string, { count: number; time: number }>();
    for (const log of queuedLogs) {
      const prev = pendingBySong.get(log.song_id) || { count: 0, time: 0 };
      prev.count += 1;
      prev.time += log.duration || 0;
      pendingBySong.set(log.song_id, prev);
    }
    return rawSongs.map(s => {
      const extra = pendingBySong.get(s.id);
      return {
        ...s,
        downloaded: ids.has(s.id) ? 1 : 0,
        play_count: (s.play_count || 0) + (extra?.count || 0),
        total_time: (s.total_time || 0) + (extra?.time || 0),
      };
    });
  }, [rawSongs, downloadVersion, queuedLogs]);

  const analytics = useMemo<Analytics | null>(() => {
    if (!rawAnalytics && queuedLogs.length === 0) return null;
    const base: Analytics = rawAnalytics || {
      top_songs: [],
      top_artists: [],
      total_listening_time: 0,
      total_plays: 0,
      recommendations: [],
      play_history: [],
    };
    if (queuedLogs.length === 0) return base;

    const songLookup = new Map(rawSongs.map(s => [s.id, s]));
    const songMap = new Map<string, any>();
    for (const s of base.top_songs || []) {
      songMap.set(s.id, { ...s });
    }
    const artistMap = new Map<string, any>();
    for (const a of base.top_artists || []) {
      artistMap.set(a.artist, { ...a });
    }
    const historyMap = new Map<string, any>();
    for (const h of base.play_history || []) {
      const k = h.date || h.day;
      if (k) historyMap.set(k, { ...h, date: k });
    }

    let extraPlays = 0;
    let extraTime = 0;
    for (const log of queuedLogs) {
      const dur = log.duration || 0;
      extraPlays += 1;
      extraTime += dur;
      const meta = songLookup.get(log.song_id);

      const curSong = songMap.get(log.song_id) || {
        id: log.song_id,
        title: meta?.title || 'Unknown',
        artist: meta?.artist || null,
        cover_url: meta?.cover_url || null,
        play_count: 0,
        total_time: 0,
      };
      curSong.play_count = (curSong.play_count || 0) + 1;
      curSong.total_time = (curSong.total_time || 0) + dur;
      songMap.set(log.song_id, curSong);

      const artistName = meta?.artist || curSong.artist;
      if (artistName) {
        const curArtist = artistMap.get(artistName) || {
          artist: artistName,
          play_count: 0,
          total_time: 0,
        };
        curArtist.play_count = (curArtist.play_count || 0) + 1;
        curArtist.total_time = (curArtist.total_time || 0) + dur;
        artistMap.set(artistName, curArtist);
      }

      const dt = log.timestamp ? new Date(log.timestamp) : null;
      const day = dt && !isNaN(dt.getTime())
        ? `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
        : '';
      if (day) {
        const curDay = historyMap.get(day) || { date: day, plays: 0, total_time: 0 };
        curDay.plays = (curDay.plays || 0) + 1;
        curDay.total_time = (curDay.total_time || 0) + dur;
        historyMap.set(day, curDay);
      }
    }

    return {
      ...base,
      total_plays: (base.total_plays || 0) + extraPlays,
      total_listening_time: (base.total_listening_time || 0) + extraTime,
      top_songs: [...songMap.values()].sort((a, b) => (b.play_count || 0) - (a.play_count || 0)),
      top_artists: [...artistMap.values()].sort((a, b) => (b.total_time || 0) - (a.total_time || 0)),
      play_history: [...historyMap.values()].sort((a, b) => String(a.date || a.day).localeCompare(String(b.date || b.day))),
    };
  }, [rawAnalytics, queuedLogs, rawSongs]);

  // Load cached data on launch
  useEffect(() => {
    (async () => {
      const [cs, cp, ca, can] = await Promise.all([
        kvGet<Song[]>(CACHE_SONGS),
        kvGet<Playlist[]>(CACHE_PLAYLISTS),
        kvGet<Artist[]>(CACHE_ARTISTS),
        kvGet<Analytics>(CACHE_ANALYTICS),
      ]);
      setSongsRaw(prev => (prev.length === 0 && cs ? cs : prev));
      setPlaylistsRaw(prev => (prev.length === 0 && cp ? cp : prev));
      setArtistsRaw(prev => (prev.length === 0 && ca ? ca : prev));
      if (can && !analyticsRef.current) { setRawAnalytics(can); analyticsRef.current = can; }
    })();
  }, []);

  const refreshSongs = useCallback(async () => {
    if (!onlineRef.current) return;
    try {
      const data = await getSongs();
      setSongs(data);
      setError(null);
    } catch (err: any) {
      setError(`Failed to load songs: ${err.message}`);
    }
  }, [setSongs]);

  const refreshAnalytics = useCallback(async (forceRecs = false) => {
    if (!onlineRef.current) return;
    if (!analyticsRef.current) setAnalyticsLoading(true);
    try {
      const data = await getAnalytics();
      if (forceRecs || !recommendationsRef.current || recommendationsRef.current.length === 0) {
        recommendationsRef.current = data?.recommendations || [];
      }
      const merged = data ? { ...data, recommendations: recommendationsRef.current } : data;
      setRawAnalytics(merged);
      analyticsRef.current = merged;
      kvSet(CACHE_ANALYTICS, merged);
      // Pre-cache current week, month, and year snapshots for offline analytics
      for (const p of ['week', 'month', 'year'] as const) {
        getPeriodAnalytics(p).then(res => {
          if (res?.keys) kvSet(periodKeysCacheKey(p), res.keys);
          if (res?.key && res?.snapshot) kvSet(periodSnapshotCacheKey(p, res.key), res.snapshot);
        }).catch(() => {});
      }
    } catch { }
    finally { setAnalyticsLoading(false); }
  }, []);

  const refreshPlaylists = useCallback(async () => {
    if (!onlineRef.current) return;
    try {
      const data = await getPlaylists();
      const list: Playlist[] = Array.isArray(data) ? data : [];
      setPlaylistsRaw(list);
      kvSet(CACHE_PLAYLISTS, list);
      // Cache every playlist's tracks so they open offline even if never viewed.
      for (const p of list) {
        getPlaylist(p.id).then(detail => kvSet(playlistKey(p.id), detail)).catch(() => {});
      }
    } catch { }
  }, []);

  const refreshArtists = useCallback(async () => {
    if (!onlineRef.current) return;
    try {
      const data = await getArtists();
      setArtistsRaw(Array.isArray(data) ? data : []);
      kvSet(CACHE_ARTISTS, data);
    } catch { }
  }, []);

  const refreshAll = useCallback(async () => {
    await Promise.all([refreshSongs(), refreshAnalytics(), refreshPlaylists(), refreshArtists()]);
    if (onlineRef.current) {
      notifyLyricsUpdated();
      const latest = (await kvGet<Song[]>(CACHE_SONGS)) || [];
      syncDownloadedSongs(latest).then(() => notifyLyricsUpdated()).catch(() => {});
    }
  }, [refreshSongs, refreshAnalytics, refreshPlaylists, refreshArtists]);

  const runSync = useCallback(async (): Promise<boolean> => {
    if (syncPromiseRef.current) return syncPromiseRef.current;
    const p = (async () => {
      if (!onlineRef.current) return false;
      setSyncing(true);
      try {
        await flushAll();
        await syncLogs([]);
        await refreshAll();
        lastAutoSyncRef.current = Date.now();
        setLastSyncedAt(lastAutoSyncRef.current);
        setSyncOk(true);
        window.dispatchEvent(new Event('spectrum-synced'));
        return true;
      } catch {
        setSyncOk(false);
        return false;
      } finally {
        setSyncing(false);
      }
    })().finally(() => { syncPromiseRef.current = null; });
    syncPromiseRef.current = p;
    return p;
  }, [refreshAll]);

  const checkOnline = useCallback(async () => {
    if (!getBaseUrl()) {
      onlineRef.current = false;
      setServerOnline(false);
      setOnline(false);
      return false;
    }
    try {
      await ping();
      const justCameOnline = !onlineRef.current;
      onlineRef.current = true;
      setServerOnline(true);
      setOnline(true);

      const stale = Date.now() - lastAutoSyncRef.current >= 60_000;
      if (justCameOnline || stale) {
        await runSync();
      } else {
        const queued = await getQueuedLogs().catch(() => []);
        if (queued.length > 0) {
          await runSync();
        }
      }
      return true;
    } catch {
      onlineRef.current = false;
      setServerOnline(false);
      setOnline(false);
      return false;
    }
  }, [runSync]);

  const syncNow = useCallback(async (): Promise<boolean> => {
    if (!getBaseUrl()) {
      setSyncOk(false);
      return false;
    }
    try {
      await ping();
      onlineRef.current = true;
      setServerOnline(true);
      setOnline(true);
    } catch {
      onlineRef.current = false;
      setServerOnline(false);
      setOnline(false);
      setSyncOk(false);
      return false;
    }
    return runSync();
  }, [runSync]);

  useEffect(() => {
    checkOnline();
    const id = setInterval(checkOnline, 15000);
    const onVisible = async () => {
      if (document.visibilityState === 'hidden') {
        wasHiddenRef.current = true;
        return;
      }
      const returnedFromBg = wasHiddenRef.current;
      wasHiddenRef.current = false;
      const wasOnline = onlineRef.current;
      const isUp = await checkOnline();
      if (isUp && returnedFromBg && wasOnline) {
        await runSync();
      }
    };
    window.addEventListener('online', checkOnline as any);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      window.removeEventListener('online', checkOnline as any);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [checkOnline, runSync]);

  const loadPlaylist = useCallback(async (id: string): Promise<PlaylistDetail | null> => {
    if (onlineRef.current) {
      try {
        const data = await getPlaylist(id);
        kvSet(playlistKey(id), data);
        return data;
      } catch { }
    }
    return kvGet<PlaylistDetail>(playlistKey(id));
  }, []);

  const loadWrapped = useCallback(async (year: number) => {
    if (onlineRef.current) {
      try {
        const data = await getWrappedAnalytics(year);
        kvSet(wrappedKey(year), data);
        return data;
      } catch { }
    }
    return kvGet<any>(wrappedKey(year));
  }, []);

  const loadPeriodAnalytics = useCallback(async (period: 'week' | 'month' | 'year', key?: string) => {
    if (onlineRef.current) {
      try {
        const data = await getPeriodAnalytics(period, key || undefined);
        const keys: string[] = Array.isArray(data?.keys) ? data.keys : [];
        const resolvedKey: string = data?.key || key || keys[0] || '';
        kvSet(periodKeysCacheKey(period), keys);
        if (resolvedKey && data?.snapshot) {
          kvSet(periodSnapshotCacheKey(period, resolvedKey), data.snapshot);
        }
        return { keys, key: resolvedKey, snapshot: data?.snapshot ?? null };
      } catch { }
    }
    const keys = (await kvGet<string[]>(periodKeysCacheKey(period))) || [];
    const resolvedKey = key || keys[0] || '';
    const snapshot = resolvedKey ? await kvGet<any>(periodSnapshotCacheKey(period, resolvedKey)) : null;
    return { keys, key: resolvedKey, snapshot };
  }, []);

  const downloadSongs = useCallback(async (list: Song[]) => {
    let ok = 0;
    let failed = 0;
    const ids = getDownloadedIds();
    for (const song of list) {
      if (song.is_blank || ids.has(song.id)) continue;
      setDownloadProgress(p => ({ ...p, [song.id]: 0 }));
      try {
        await downloadSong(song.id, song.cover_url, (f) => {
          setDownloadProgress(p => ({ ...p, [song.id]: f }));
        });
        toggleDownload(song.id, true).catch(() => {});
        ok++;
      } catch {
        failed++;
      } finally {
        setDownloadProgress(p => {
          const next = { ...p };
          delete next[song.id];
          return next;
        });
      }
    }
    return { ok, failed };
  }, []);

  const removeDownloads = useCallback(async (list: Song[]) => {
    for (const song of list) {
      await deleteSongLocal(song.id).catch(() => {});
      if (onlineRef.current) toggleDownload(song.id, false).catch(() => {});
    }
  }, []);

  const value: DataContextType = {
    songs, analytics, analyticsLoading, playlists, artists, online, syncing, syncOk, lastSyncedAt, error, imgVersion, downloadProgress, queuedLogs,
    refreshSongs, refreshAnalytics, refreshPlaylists, refreshArtists, refreshAll, checkOnline, syncNow,
    setSongs, bumpImgVersion, loadPlaylist, loadWrapped, loadPeriodAnalytics, downloadSongs, removeDownloads,
  };

  return (
    <DataContext.Provider value={value}>
      {children}
    </DataContext.Provider>
  );
}

export function useData() {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useData must be used within DataProvider');
  return ctx;
}
