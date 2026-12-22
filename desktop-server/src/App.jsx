import { useState, useEffect, useCallback, useRef } from 'react';
import { getSongs, getAnalytics, getPlaylists, getArtists, ping, getDownloadUrl, postPlaylog } from './api/client';

import DesktopLayout from './components/DesktopLayout';

const STORAGE_KEY = 'mp_resume';

export default function App() {
  const [songs, setSongs] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const recommendationsRef = useRef(null);
  const [playlists, setPlaylists] = useState([]);
  const [artists, setArtists] = useState([]);
  const [online, setOnline] = useState(false);
  const [error, setError] = useState(null);

  // Shared audio
  const audioRef = useRef(null);
  const currentSongRef = useRef(null);
  const lastTickRef = useRef(null);
  const listenedRef = useRef(0);
  const shouldPlayRef = useRef(false);
  const resumePositionRef = useRef(null);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [audioSrc, setAudioSrc] = useState(null);

  // Queue state (sourceList model)
  const [currentSong, setCurrentSong] = useState(null);
  const [sourceList, setSourceList] = useState([]);
  const [sourceIndex, setSourceIndex] = useState(-1);
  const [manualQueue, setManualQueue] = useState([]);
  const [repeatMode, setRepeatMode] = useState('none');
  const [shuffleEnabled, setShuffleEnabled] = useState(false);
  const originalSourceRef = useRef(null);

  // Overlay states
  const [openPlaylistId, setOpenPlaylistId] = useState(null);
  const [openArtistName, setOpenArtistName] = useState(null);
  const [imgVersion, setImgVersion] = useState(0);
  const bumpImgVersion = useCallback(() => setImgVersion(v => v + 1), []);

  // ---- Data fetching ----

  const refreshSongs = useCallback(async () => {
    try { const data = await getSongs(); setSongs(data); setError(null); }
    catch (err) { setError(`Failed to load songs: ${err.message}`); }
  }, []);

  const refreshAnalytics = useCallback(async (forceRecs = false) => {
    setAnalyticsLoading(true);
    try {
      const data = await getAnalytics();
      if (forceRecs || !recommendationsRef.current || recommendationsRef.current.length === 0) {
        const nextRecs = data?.recommendations || [];
        // Preload & decode cover images before swapping DOM so cards never flash blank.
        await Promise.all(
          nextRecs
            .filter(r => r?.cover_url)
            .map(r => new Promise((resolve) => {
              const img = new Image();
              img.onload = () => (img.decode ? img.decode().catch(() => {}).finally(resolve) : resolve());
              img.onerror = resolve;
              img.src = `/api${r.cover_url}`;
            }))
        );
        recommendationsRef.current = nextRecs;
      }
      setAnalytics(data ? { ...data, recommendations: recommendationsRef.current } : data);
    }
    catch { /* not fatal */ }
    finally { setAnalyticsLoading(false); }
  }, []);

  const refreshPlaylists = useCallback(async () => {
    try { const data = await getPlaylists(); setPlaylists(data); } catch { }
  }, []);

  const refreshArtists = useCallback(async () => {
    try { const data = await getArtists(); setArtists(data); } catch { }
  }, []);

  const lastVersionRef = useRef(null);
  const lastRefreshRef = useRef(0);

  const refreshAll = useCallback(() => {
    lastRefreshRef.current = Date.now();
    refreshSongs();
    refreshAnalytics();
    refreshPlaylists();
    refreshArtists();
    window.dispatchEvent(new Event('spectrum:server-updated'));
  }, [refreshSongs, refreshAnalytics, refreshPlaylists, refreshArtists]);

  const checkOnline = useCallback(async () => {
    try {
      const res = await ping();
      setOnline(true);
      const ver = typeof res?.version === 'number' ? res.version : null;
      if (ver !== null && lastVersionRef.current !== null && ver !== lastVersionRef.current) {
        lastVersionRef.current = ver;
        refreshAll();
      } else if (ver !== null && lastVersionRef.current === null) {
        lastVersionRef.current = ver;
      } else if (ver === null && Date.now() - lastRefreshRef.current >= 5000) {
        refreshAll();
      }
    } catch {
      setOnline(false);
    }
  }, [refreshAll]);

  useEffect(() => {
    checkOnline();
    refreshAll();
    const pingId = setInterval(() => {
      if (document.visibilityState === 'visible') checkOnline();
    }, 3000);
    const onFocus = () => {
      checkOnline();
      refreshAll();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') onFocus();
    };
    const onReopenFromTray = () => {
      refreshAnalytics(true);
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('spectrum:reopen-from-tray', onReopenFromTray);
    return () => {
      clearInterval(pingId);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('spectrum:reopen-from-tray', onReopenFromTray);
    };
  }, [checkOnline, refreshAll, refreshAnalytics]);

  // ---- Audio controller ----

  useEffect(() => {
    currentSongRef.current = currentSong;
  }, [currentSong]);

  useEffect(() => {
    if (!currentSong) { setAudioSrc(null); return; }
    let cancelled = false;
    getDownloadUrl(currentSong.id).then(url => {
      if (!cancelled) {
        setAudioSrc(url);
        listenedRef.current = 0;
        lastTickRef.current = null;
      }
    });
    return () => { cancelled = true; };
  }, [currentSong?.id]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !audioSrc) return;
    el.load();
    if (shouldPlayRef.current) el.play().catch(() => {});
  }, [audioSrc]);

  useEffect(() => {
    const el = audioRef.current;
    if (el) el.loop = repeatMode === 'song';
  }, [repeatMode]);

  useEffect(() => {
    const el = audioRef.current;
    if (el) el.volume = volume;
  }, [volume]);

  const flushListened = useCallback(() => {
    const song = currentSongRef.current;
    const secs = listenedRef.current;
    listenedRef.current = 0;
    lastTickRef.current = null;
    if (!song || secs <= 0) return;
    const el = audioRef.current;
    const dur = (el && isFinite(el.duration) && el.duration > 0 ? el.duration : song.duration) || 0;
    const minSecs = dur > 0 ? Math.min(30, dur * 0.5) : 30;
    if (secs >= minSecs) {
      postPlaylog(song.id, secs).catch(() => {});
    }
  }, []);

  useEffect(() => {
    window.addEventListener('beforeunload', flushListened);
    return () => window.removeEventListener('beforeunload', flushListened);
  }, [flushListened]);

  const handleTimeUpdate = useCallback(() => {
    const el = audioRef.current;
    if (!el) return;
    const t = el.currentTime ?? 0;
    setCurrentTime(t);
    if (!el.paused) {
      const prev = lastTickRef.current;
      if (prev !== null) {
        if (el.loop && prev - t > 5) {
          flushListened();
        } else {
          const delta = t - prev;
          if (delta > 0 && delta < 2) listenedRef.current += delta;
        }
      }
      lastTickRef.current = t;
    }
  }, [flushListened]);

  // Persist resume state
  useEffect(() => {
    if (!currentSong) return;
    const save = () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        songId: currentSong.id,
        position: audioRef.current?.currentTime ?? 0,
      }));
    };
    save();
    const iv = setInterval(save, 2000);
    return () => clearInterval(iv);
  }, [currentSong, currentTime]);

  // Restore on first load (paused)
  const resumedRef = useRef(false);
  useEffect(() => {
    if (resumedRef.current || songs.length === 0) return;
    resumedRef.current = true;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const { songId, position } = JSON.parse(raw);
      const song = songs.find(s => s.id === songId);
      if (!song) return;
      setCurrentSong(song);
      setSourceList(songs);
      setSourceIndex(songs.findIndex(s => s.id === songId));
      shouldPlayRef.current = false;
      resumePositionRef.current = position || 0;
    } catch { /* ignore corrupt data */ }
  }, [songs]);

  const handleLoadedMetadata = useCallback(() => {
    setDuration(audioRef.current?.duration ?? 0);
    if (resumePositionRef.current !== null) {
      audioRef.current.currentTime = resumePositionRef.current;
      resumePositionRef.current = null;
    }
  }, []);

  const audioToggle = useCallback(() => {
    const el = audioRef.current;
    if (!el || !audioSrc) return;
    if (playing) el.pause(); else el.play().catch(() => {});
  }, [playing, audioSrc]);

  const audioSeek = useCallback((time) => {
    lastTickRef.current = null;
    const el = audioRef.current;
    if (el) el.currentTime = time;
  }, []);

  // ---- Queue operations ----

  const playSong = useCallback((song, contextSongs = null) => {
    if (song?.is_blank) return;
    flushListened();
    const list = contextSongs || songs;
    const idx = list.findIndex(s => s.id === song.id);
    setSourceList(list);
    setSourceIndex(idx >= 0 ? idx : 0);
    setCurrentSong(song);
    setManualQueue([]);
    if (contextSongs) {
      setShuffleEnabled(false);
      originalSourceRef.current = null;
    }
    shouldPlayRef.current = true;
  }, [songs, flushListened]);

  const playNext = useCallback((forceAutoPlay = false) => {
    const wantPlay = forceAutoPlay === true || !(audioRef.current?.paused ?? true);
    flushListened();
    const queuedIdx = manualQueue.findIndex(s => !s.is_blank);
    if (queuedIdx >= 0) {
      const next = manualQueue[queuedIdx];
      setManualQueue(prev => prev.filter((_, i) => i !== queuedIdx));
      setCurrentSong(next);
      shouldPlayRef.current = wantPlay;
      return;
    }
    const advance = (from) => {
      for (let i = from; i < sourceList.length; i++) {
        if (!sourceList[i].is_blank) return i;
      }
      return -1;
    };
    let nextIdx = advance(sourceIndex + 1);
    if (nextIdx < 0 && repeatMode === 'playlist') nextIdx = advance(0);
    if (nextIdx >= 0 && !(repeatMode === 'playlist' && nextIdx === sourceIndex && sourceList[nextIdx]?.is_blank)) {
      if (nextIdx >= 0 && sourceList[nextIdx] && !sourceList[nextIdx].is_blank && (nextIdx !== sourceIndex || repeatMode === 'playlist')) {
        setSourceIndex(nextIdx);
        setCurrentSong(sourceList[nextIdx]);
        shouldPlayRef.current = wantPlay;
        return;
      }
    }
    setPlaying(false);
  }, [manualQueue, sourceIndex, sourceList, repeatMode, flushListened]);

  const playPrevious = useCallback(() => {
    const el = audioRef.current;
    if (el && el.currentTime > 3) { lastTickRef.current = null; el.currentTime = 0; return; }
    const wantPlay = !(el?.paused ?? true);
    for (let i = sourceIndex - 1; i >= 0; i--) {
      if (!sourceList[i].is_blank) {
        flushListened();
        setSourceIndex(i);
        setCurrentSong(sourceList[i]);
        shouldPlayRef.current = wantPlay;
        return;
      }
    }
  }, [sourceIndex, sourceList, flushListened]);

  const handleSongEnd = useCallback(() => {
    flushListened();
    if (repeatMode === 'song') return;
    playNext(true);
  }, [flushListened, repeatMode, playNext]);

  const addToQueue = useCallback((song) => {
    if (song?.is_blank) return;
    setManualQueue(prev => [...prev, song]);
  }, []);

  const removeFromQueue = useCallback((index) => {
    setManualQueue(prev => prev.filter((_, i) => i !== index));
  }, []);

  const reorderQueue = useCallback((fromIdx, toIdx) => {
    setManualQueue(prev => {
      const next = [...prev];
      const [item] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, item);
      return next;
    });
  }, []);

  const toggleRepeat = useCallback(() => {
    setRepeatMode(prev => prev === 'none' ? 'playlist' : prev === 'playlist' ? 'song' : 'none');
  }, []);

  const toggleShuffle = useCallback(() => {
    setShuffleEnabled(prev => {
      if (!prev) {
        originalSourceRef.current = sourceList;
        const before = sourceList.slice(0, sourceIndex + 1);
        const after = [...sourceList.slice(sourceIndex + 1)];
        for (let i = after.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [after[i], after[j]] = [after[j], after[i]];
        }
        setSourceList([...before, ...after]);
      } else {
        if (originalSourceRef.current) {
          const orig = originalSourceRef.current;
          const idx = orig.findIndex(s => s.id === currentSong?.id);
          setSourceList(orig);
          setSourceIndex(idx >= 0 ? idx : 0);
          originalSourceRef.current = null;
        }
      }
      return !prev;
    });
  }, [sourceList, sourceIndex, currentSong]);

  const jumpToQueueIndex = useCallback((index, section) => {
    flushListened();
    if (section === 'above') {
      setSourceIndex(index);
      setCurrentSong(sourceList[index]);
    } else if (section === 'manual') {
      const song = manualQueue[index];
      setManualQueue(prev => prev.filter((_, i) => i !== index));
      setCurrentSong(song);
    } else if (section === 'below') {
      const actualIdx = sourceIndex + 1 + index;
      setSourceIndex(actualIdx);
      setCurrentSong(sourceList[actualIdx]);
    }
    shouldPlayRef.current = true;
  }, [sourceList, sourceIndex, manualQueue, flushListened]);

  // ---- Prop bundles ----

  const audioProps = { playing, currentTime, duration, volume, toggle: audioToggle, seek: audioSeek, setVolume };
  const queueProps = {
    currentSong, sourceList, sourceIndex, manualQueue,
    repeatMode, shuffleEnabled,
    playSong, playNext, playPrevious, addToQueue, removeFromQueue,
    reorderQueue, toggleRepeat, toggleShuffle, handleSongEnd, jumpToQueueIndex,
  };

  // ---- Render ----

  return (
    <div className="app">
      <audio
        ref={audioRef}
        src={audioSrc}
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onEnded={handleSongEnd}
        onPlay={() => setPlaying(true)}
        onPause={() => { setPlaying(false); lastTickRef.current = null; }}
      />

      {error && <div className="error-banner">{error}</div>}

      <DesktopLayout
        songs={songs} analytics={analytics} playlists={playlists} artists={artists} online={online}
        onRefreshSongs={d => setSongs(d)} onRefreshAnalytics={refreshAnalytics}
        onRefreshPlaylists={refreshPlaylists} onRefreshArtists={refreshArtists}
        refreshSongs={refreshSongs} refreshArtists={refreshArtists}
        openPlaylistId={openPlaylistId} setOpenPlaylistId={setOpenPlaylistId}
        openArtistName={openArtistName} setOpenArtistName={setOpenArtistName}
        imgVersion={imgVersion} bumpImgVersion={bumpImgVersion}
        audioRef={audioRef}
        {...audioProps} {...queueProps}
      />
    </div>
  );
}
