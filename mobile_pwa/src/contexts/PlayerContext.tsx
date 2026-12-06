import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { getBaseUrl, getCoverUrl, isServerOnline } from '../api/client';
import { kvGet, kvSet } from '../storage/db';
import { getPlayableUri, getLocalImageUrl, isSongDownloaded } from '../storage/songStorage';
import { enqueueLog } from '../storage/playlogQueue';
import type { Song } from '../types';

export type { Song };
type RepeatMode = 'none' | 'playlist' | 'song';

export type PlaybackSource =
  | { type: 'library' }
  | { type: 'playlist'; id: string }
  | { type: 'artist'; artist: string }
  | { type: 'album'; artist: string; album: string }
  | { type: 'home' }
  | null;

interface PlayerState {
  playing: boolean;
  currentTime: number;
  duration: number;
  currentSong: Song | null;
  playbackSource: PlaybackSource;
  sourceList: Song[];
  sourceIndex: number;
  manualQueue: Song[];
  repeatMode: RepeatMode;
  shuffleEnabled: boolean;
  playbackError: string | null;
}

interface PlayerActions {
  playSong: (song: Song, contextSongs?: Song[], source?: PlaybackSource) => void;
  toggle: () => void;
  seek: (time: number) => void;
  playNext: () => void;
  playPrevious: (force?: boolean) => void;
  addToQueue: (song: Song) => void;
  removeFromQueue: (index: number) => void;
  reorderQueue: (fromIdx: number, toIdx: number) => void;
  toggleRepeat: () => void;
  toggleShuffle: () => void;
  jumpToQueueIndex: (index: number, section: 'above' | 'manual' | 'below') => void;
}

type PlayerContextType = PlayerState & PlayerActions;

const PlayerContext = createContext<PlayerContextType | null>(null);

const STORAGE_KEY = 'mp_resume';

// A single element for the whole app session. iOS only lets a media element start
// playback programmatically (e.g. on track change from the lock screen) once that
// same element has been played from a user gesture.
const audio = new Audio();
audio.preload = 'auto';
audio.setAttribute('playsinline', '');

// 0.1s of silence, used to unlock the element on the first tap.
const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';

interface ResumeState {
  song: Song;
  position: number;
  playbackSource?: PlaybackSource;
  sourceList: Song[];
  sourceIndex: number;
  manualQueue: Song[];
  repeatMode: RepeatMode;
  shuffleEnabled: boolean;
  originalSource: Song[] | null;
}

export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const shouldPlayRef = useRef(false);
  const resumeSeekRef = useRef<number | null>(null);
  const pendingSeekRef = useRef<number | null>(null);
  const originalSourceRef = useRef<Song[] | null>(null);
  const currentSongRef = useRef<Song | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const loadTokenRef = useRef(0);
  const unlockedRef = useRef(false);
  const unlockingRef = useRef(false);
  const loadingAutoPlayRef = useRef(false);
  const failStreakRef = useRef(0);
  const restoredRef = useRef(false);

  // Play log accumulation (seconds actually listened, measured from timeupdate deltas)
  const lastTickRef = useRef<number | null>(null);
  const listenedRef = useRef(0);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackError, setPlaybackError] = useState<string | null>(null);

  const [currentSong, setCurrentSong] = useState<Song | null>(null);
  const [playbackSource, setPlaybackSource] = useState<PlaybackSource>(null);
  const [sourceList, setSourceList] = useState<Song[]>([]);
  const [sourceIndex, setSourceIndex] = useState(-1);
  const [manualQueue, setManualQueue] = useState<Song[]>([]);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('none');
  const [shuffleEnabled, setShuffleEnabled] = useState(false);

  useEffect(() => { currentSongRef.current = currentSong; }, [currentSong]);

  const resolveDuration = useCallback((song: Song | null) => {
    const metaDur = song?.duration && isFinite(song.duration) && song.duration > 0 ? song.duration : 0;
    const elDur = isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    if (metaDur > 0 && elDur > 0) {
      if (elDur > metaDur * 1.25 || elDur < metaDur * 0.75) return metaDur;
      return elDur;
    }
    return elDur || metaDur;
  }, []);

  const flushListened = useCallback(() => {
    const song = currentSongRef.current;
    const secs = listenedRef.current;
    listenedRef.current = 0;
    lastTickRef.current = null;
    if (!song || secs <= 0) return;
    const dur = resolveDuration(song);
    const minSecs = dur > 0 ? Math.min(30, dur * 0.5) : 30;
    if (secs >= minSecs) {
      enqueueLog(song.id, secs).catch(() => {});
    }
  }, [resolveDuration]);

  // ---- Persisted state ----

  const stateRef = useRef({ sourceList, sourceIndex, manualQueue, repeatMode, shuffleEnabled, playbackSource });
  useEffect(() => {
    stateRef.current = { sourceList, sourceIndex, manualQueue, repeatMode, shuffleEnabled, playbackSource };
  }, [sourceList, sourceIndex, manualQueue, repeatMode, shuffleEnabled, playbackSource]);

  const saveResume = useCallback(() => {
    const song = currentSongRef.current;
    if (!song || !restoredRef.current) return;
    const s = stateRef.current;
    const data: ResumeState = {
      song,
      position: audio.currentTime || resumeSeekRef.current || 0,
      playbackSource: s.playbackSource,
      sourceList: s.sourceList,
      sourceIndex: s.sourceIndex,
      manualQueue: s.manualQueue,
      repeatMode: s.repeatMode,
      shuffleEnabled: s.shuffleEnabled,
      originalSource: originalSourceRef.current,
    };
    kvSet(STORAGE_KEY, data);
  }, []);

  useEffect(() => {
    saveResume();
  }, [currentSong, playbackSource, sourceList, sourceIndex, manualQueue, repeatMode, shuffleEnabled, saveResume]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        saveResume();
      } else if (document.visibilityState === 'visible') {
        if (audio.getAttribute('src') && audio.src !== SILENT_WAV) {
          setCurrentTime(audio.currentTime);
        }
      }
    };
    const onPageHide = () => {
      flushListened();
      saveResume();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [saveResume, flushListened]);

  // Restore the last session (paused, at the saved position)
  useEffect(() => {
    (async () => {
      const data = await kvGet<ResumeState>(STORAGE_KEY);
      if (data?.song && !currentSongRef.current) {
        setPlaybackSource(data.playbackSource ?? null);
        setSourceList(data.sourceList || [data.song]);
        setSourceIndex(data.sourceIndex ?? 0);
        setManualQueue(data.manualQueue || []);
        setRepeatMode(data.repeatMode || 'none');
        setShuffleEnabled(!!data.shuffleEnabled);
        originalSourceRef.current = data.originalSource || null;
        shouldPlayRef.current = false;
        resumeSeekRef.current = data.position || 0;
        setCurrentTime(data.position || 0);
        setDuration(data.song.duration || 0);
        setCurrentSong(data.song);
      }
      restoredRef.current = true;
    })();
  }, []);

  // ---- Media Session (lock screen / Control Center) ----

  const updateMediaSession = useCallback(async (song: Song) => {
    if (!('mediaSession' in navigator)) return;
    let artwork: MediaImage[] = [];
    if (song.cover_url) {
      const local = await getLocalImageUrl(`cover_${song.id}`);
      const src = local || (getBaseUrl() ? getCoverUrl(song.id) : null);
      if (src) artwork = [{ src, sizes: '512x512' }];
    }
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: song.title,
        artist: song.artist || 'Unknown',
        album: song.album || '',
        artwork,
      });
    } catch { }
  }, []);

  const updatePositionState = useCallback(() => {
    if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
    const d = resolveDuration(currentSongRef.current);
    if (!d || !isFinite(d)) return;
    try {
      navigator.mediaSession.setPositionState({
        duration: d,
        position: Math.min(audio.currentTime, d),
        playbackRate: audio.playbackRate || 1,
      });
    } catch { }
  }, [resolveDuration]);

  // ---- Loading ----

  const loadSong = useCallback(async (song: Song, autoPlay: boolean, seekTo?: number | null) => {
    const token = ++loadTokenRef.current;
    setPlaybackError(null);
    const playable = await getPlayableUri(song.id);
    if (token !== loadTokenRef.current) {
      if (playable?.local) URL.revokeObjectURL(playable.uri);
      return;
    }

    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }

    if (!playable || (!isSongDownloaded(song.id) && !isServerOnline())) {
      audio.removeAttribute('src');
      audio.load();
      setPlaying(false);
      setPlaybackError('This song is not downloaded and the server is unreachable.');
      if (autoPlay) skipUnavailableRef.current();
      return;
    }

    if (playable.local) objectUrlRef.current = playable.uri;
    pendingSeekRef.current = seekTo && seekTo > 0 ? seekTo : null;
    lastTickRef.current = null;
    listenedRef.current = 0;
    loadingAutoPlayRef.current = autoPlay;
    unlockingRef.current = false;
    audio.muted = false;
    if (!audio.paused) audio.pause();
    audio.src = playable.uri;
    audio.loop = stateRef.current.repeatMode === 'song';
    audio.load();
    setDuration(song.duration || 0);
    if (!pendingSeekRef.current) setCurrentTime(0);

    if (autoPlay) {
      audio.play().then(() => {
        loadingAutoPlayRef.current = false;
        unlockedRef.current = true;
        failStreakRef.current = 0;
        if (pendingSeekRef.current !== null && audio.readyState >= 1) {
          const target = pendingSeekRef.current;
          const dur = resolveDuration(song);
          const maxSeek = dur > 0 ? Math.max(0, dur - 0.5) : target;
          const clamped = Math.min(target, maxSeek);
          try {
            audio.currentTime = clamped;
            if (Math.abs(audio.currentTime - clamped) < 2) {
              pendingSeekRef.current = null;
            }
          } catch { }
        }
        setCurrentTime(audio.currentTime);
        const dur = resolveDuration(song);
        if (dur > 0) setDuration(dur);
        updatePositionState();
      }).catch(() => {
        loadingAutoPlayRef.current = false;
        setPlaying(false);
      });
    }
    updateMediaSession(song);
  }, [updateMediaSession, updatePositionState, resolveDuration]);

  // ---- Audio element events ----

  const handleSongEndRef = useRef<() => void>(() => {});
  const skipUnavailableRef = useRef<() => void>(() => {});

  useEffect(() => {
    let lastPosUpdate = 0;
    let lastSave = 0;
    const isSilent = () => unlockingRef.current || audio.src === SILENT_WAV;
    const applyPendingSeek = () => {
      const target = pendingSeekRef.current;
      if (target === null || isSilent() || audio.readyState < 1) return;
      try {
        const dur = resolveDuration(currentSongRef.current);
        const maxSeek = dur > 0 ? Math.max(0, dur - 0.5) : target;
        const clamped = Math.min(target, maxSeek);
        audio.currentTime = clamped;
        if (Math.abs(audio.currentTime - clamped) < 2) {
          pendingSeekRef.current = null;
          setCurrentTime(audio.currentTime);
          updatePositionState();
        }
      } catch { }
    };
    const onPlay = () => {
      if (isSilent()) return;
      loadingAutoPlayRef.current = false;
      setPlaying(true);
      if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
    };
    const onPlaying = () => {
      if (isSilent()) return;
      applyPendingSeek();
      const dur = resolveDuration(currentSongRef.current);
      if (dur > 0) setDuration(dur);
      setCurrentTime(audio.currentTime);
      updatePositionState();
    };
    const onPause = () => {
      if (isSilent() || loadingAutoPlayRef.current) return;
      setPlaying(false);
      if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused';
      lastTickRef.current = null;
      saveResume();
    };
    const onTime = () => {
      if (isSilent()) return;
      const t = audio.currentTime;
      setCurrentTime(t);
      if (!audio.paused) {
        const prev = lastTickRef.current;
        if (prev !== null) {
          if (audio.loop && prev - t > 5) {
            flushListened();
          } else {
            const delta = t - prev;
            if (delta > 0 && delta < 2) listenedRef.current += delta;
          }
        }
        lastTickRef.current = t;
      }
      const now = Date.now();
      if (now - lastPosUpdate > 5000) { lastPosUpdate = now; updatePositionState(); }
      if (now - lastSave > 2000) { lastSave = now; saveResume(); }
    };
    const onMeta = () => {
      if (isSilent()) return;
      const dur = resolveDuration(currentSongRef.current);
      if (dur > 0) setDuration(dur);
      applyPendingSeek();
      updatePositionState();
    };
    const onEnded = () => {
      if (isSilent()) return;
      flushListened();
      handleSongEndRef.current();
    };
    const onError = () => {
      if (!audio.getAttribute('src') || audio.src === SILENT_WAV) return;
      setPlaying(false);
      setPlaybackError('Could not play this song.');
      if (shouldPlayRef.current) skipUnavailableRef.current();
    };

    audio.addEventListener('play', onPlay);
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('loadedmetadata', onMeta);
    audio.addEventListener('canplay', onMeta);
    audio.addEventListener('durationchange', onMeta);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);
    return () => {
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('loadedmetadata', onMeta);
      audio.removeEventListener('canplay', onMeta);
      audio.removeEventListener('durationchange', onMeta);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
    };
  }, [flushListened, saveResume, updatePositionState, resolveDuration]);

  // Unlock the shared audio element synchronously inside an explicit playback gesture
  // (playSong / toggle / jumpToQueueIndex) so subsequent async audio.play() calls are
  // allowed on iOS Safari, without ever triggering playback on unrelated taps at startup.
  const unlockAudioForPlay = useCallback(() => {
    if (unlockedRef.current || !audio.paused) return;
    unlockedRef.current = true;
    unlockingRef.current = true;
    audio.src = SILENT_WAV;
    audio.muted = true;
    audio.play().then(() => {
      if (audio.src === SILENT_WAV || !shouldPlayRef.current) {
        audio.pause();
      }
      audio.muted = false;
      unlockingRef.current = false;
    }).catch(() => {
      audio.muted = false;
      unlockingRef.current = false;
      unlockedRef.current = false;
    });
  }, []);

  useEffect(() => {
    audio.loop = repeatMode === 'song';
  }, [repeatMode]);

  // --- Queue operations ---

  const isSongPlayable = useCallback((s: Song | undefined | null) => {
    if (!s || s.is_blank) return false;
    if (!isServerOnline() && !isSongDownloaded(s.id)) return false;
    return true;
  }, []);

  const playNextInner = useCallback((forceAutoPlay?: boolean) => {
    const wantPlay = forceAutoPlay ?? (!audio.paused || loadingAutoPlayRef.current);
    const queuedIdx = manualQueue.findIndex(s => isSongPlayable(s));
    if (queuedIdx >= 0) {
      const next = manualQueue[queuedIdx];
      setManualQueue(prev => prev.filter((_, i) => i !== queuedIdx));
      shouldPlayRef.current = wantPlay;
      setCurrentSong(next);
      return;
    }
    const advance = (from: number) => {
      for (let i = from; i < sourceList.length; i++) {
        if (isSongPlayable(sourceList[i])) return i;
      }
      return -1;
    };
    let nextIdx = advance(sourceIndex + 1);
    if (nextIdx < 0 && repeatMode === 'playlist') nextIdx = advance(0);
    if (nextIdx >= 0 && isSongPlayable(sourceList[nextIdx])) {
      setSourceIndex(nextIdx);
      shouldPlayRef.current = wantPlay;
      setCurrentSong(sourceList[nextIdx]);
      return;
    }
    shouldPlayRef.current = false;
    setPlaying(false);
  }, [manualQueue, sourceIndex, sourceList, repeatMode, isSongPlayable]);

  useEffect(() => {
    handleSongEndRef.current = () => {
      if (repeatMode === 'song') return;
      playNextInner(true);
    };
    // Offline and not downloaded: move on, but give up after one full pass.
    skipUnavailableRef.current = () => {
      failStreakRef.current += 1;
      if (failStreakRef.current > Math.max(sourceList.length, 1) + manualQueue.length) {
        failStreakRef.current = 0;
        shouldPlayRef.current = false;
        return;
      }
      setTimeout(() => playNextInner(shouldPlayRef.current), 0);
    };
  }, [repeatMode, playNextInner, sourceList.length, manualQueue.length]);

  // Load song when currentSong changes
  useEffect(() => {
    if (!currentSong) return;
    const seekTo = resumeSeekRef.current;
    resumeSeekRef.current = null;
    loadSong(currentSong, shouldPlayRef.current, seekTo);
  }, [currentSong?.id]);

  const playSong = useCallback((song: Song, contextSongs?: Song[], source?: PlaybackSource) => {
    if (song?.is_blank) return;
    if (!isServerOnline() && !isSongDownloaded(song.id)) return;
    const list = contextSongs || sourceList;
    const idx = list.findIndex(s => s.id === song.id);
    flushListened();
    failStreakRef.current = 0;
    if (source !== undefined) setPlaybackSource(source);
    setSourceList(list.length ? list : [song]);
    setSourceIndex(idx >= 0 ? idx : 0);
    setManualQueue([]);
    if (contextSongs) {
      setShuffleEnabled(false);
      originalSourceRef.current = null;
    }
    shouldPlayRef.current = true;
    resumeSeekRef.current = null;
    pendingSeekRef.current = null;
    if (currentSongRef.current?.id === song.id && audio.getAttribute('src') && audio.src !== SILENT_WAV) {
      unlockedRef.current = true;
      audio.currentTime = 0;
      setCurrentTime(0);
      audio.play().catch(() => {});
    } else {
      unlockAudioForPlay();
      setCurrentSong(song);
    }
  }, [sourceList, flushListened, unlockAudioForPlay]);

  const toggle = useCallback(() => {
    const song = currentSongRef.current;
    if (!song) return;
    if (!audio.paused) {
      shouldPlayRef.current = false;
      audio.pause();
      return;
    }
    shouldPlayRef.current = true;
    if (!audio.getAttribute('src') || audio.src === SILENT_WAV) {
      unlockAudioForPlay();
      loadSong(song, true, currentTime);
      return;
    }
    unlockedRef.current = true;
    audio.play().catch(() => {});
  }, [loadSong, currentTime, unlockAudioForPlay]);

  const seek = useCallback((time: number) => {
    lastTickRef.current = null;
    if (audio.readyState >= 1) {
      pendingSeekRef.current = null;
      audio.currentTime = time;
    } else {
      pendingSeekRef.current = time;
    }
    setCurrentTime(time);
    updatePositionState();
  }, [updatePositionState]);

  const playPrevious = useCallback((force = false) => {
    if (!force && audio.currentTime > 3) {
      seek(0);
      return;
    }
    let prevIdx = -1;
    for (let i = sourceIndex - 1; i >= 0; i--) {
      if (isSongPlayable(sourceList[i])) { prevIdx = i; break; }
    }
    if (prevIdx >= 0) {
      flushListened();
      setSourceIndex(prevIdx);
      shouldPlayRef.current = !audio.paused || loadingAutoPlayRef.current;
      setCurrentSong(sourceList[prevIdx]);
    } else {
      seek(0);
    }
  }, [sourceIndex, sourceList, seek, flushListened]);

  const playNext = useCallback(() => {
    flushListened();
    failStreakRef.current = 0;
    playNextInner();
  }, [playNextInner, flushListened]);

  const addToQueue = useCallback((song: Song) => {
    if (song?.is_blank) return;
    setManualQueue(prev => [...prev, song]);
  }, []);

  const removeFromQueue = useCallback((index: number) => {
    setManualQueue(prev => prev.filter((_, i) => i !== index));
  }, []);

  const reorderQueue = useCallback((fromIdx: number, toIdx: number) => {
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

  const jumpToQueueIndex = useCallback((index: number, section: 'above' | 'manual' | 'below') => {
    flushListened();
    failStreakRef.current = 0;
    shouldPlayRef.current = true;
    unlockAudioForPlay();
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
  }, [sourceList, sourceIndex, manualQueue, flushListened, unlockAudioForPlay]);

  // Lock screen controls always call the latest handlers
  const actionsRef = useRef({ toggle, playNext, playPrevious, seek });
  useEffect(() => { actionsRef.current = { toggle, playNext, playPrevious, seek }; }, [toggle, playNext, playPrevious, seek]);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const set = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try { ms.setActionHandler(action, handler); } catch { }
    };
    set('play', () => {
      const song = currentSongRef.current;
      if (!song) return;
      shouldPlayRef.current = true;
      unlockedRef.current = true;
      if (audio.getAttribute('src') && audio.src !== SILENT_WAV) {
        audio.play().catch(() => {});
      } else {
        actionsRef.current.toggle();
      }
    });
    set('pause', () => {
      shouldPlayRef.current = false;
      audio.pause();
    });
    set('stop', () => {
      shouldPlayRef.current = false;
      audio.pause();
    });
    set('previoustrack', () => actionsRef.current.playPrevious());
    set('nexttrack', () => actionsRef.current.playNext());
    set('seekto', (d) => { if (d.seekTime != null) actionsRef.current.seek(d.seekTime); });
    set('seekbackward', null);
    set('seekforward', null);
  }, []);

  useEffect(() => {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
    }
  }, [playing]);

  const value: PlayerContextType = {
    playing, currentTime, duration, playbackError,
    currentSong, playbackSource, sourceList, sourceIndex, manualQueue,
    repeatMode, shuffleEnabled,
    playSong, toggle, seek,
    playNext, playPrevious,
    addToQueue, removeFromQueue, reorderQueue,
    toggleRepeat, toggleShuffle, jumpToQueueIndex,
  };

  return (
    <PlayerContext.Provider value={value}>
      {children}
    </PlayerContext.Provider>
  );
}

export function usePlayer() {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used within PlayerProvider');
  return ctx;
}

export { PlayerContext };
