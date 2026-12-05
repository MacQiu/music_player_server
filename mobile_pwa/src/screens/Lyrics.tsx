import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { IoChevronDown, IoClose, IoInformationCircle } from 'react-icons/io5';
import Header from '../components/Header';
import { usePlayer } from '../contexts/PlayerContext';
import { useData } from '../contexts/DataContext';
import { useNav } from '../navigation/Navigator';
import { getLyricSets, getLyricSetText, getLegend, getSetColors } from '../api/client';
import {
  cacheLyricSets, getCachedLyricSets,
  cacheLyricText, getCachedLyricText,
  cacheColors, getCachedColors,
  cacheLegend as cacheLegendLocal, getCachedLegend,
  subscribeLyricsUpdates,
} from '../storage/lyricsCache';
import { SINGER_COLORS } from '../constants/colors';

// Module-level memory cache keyed by songId so lyrics persist across overlay opens
const lyricsMemCache = new Map<string, {
  sets: any[];
  legend: any;
  texts: Map<string, string | null>;
  colors: Map<string, any>;
}>();

function getOrCreateSongCache(songId: string) {
  if (!lyricsMemCache.has(songId)) {
    lyricsMemCache.set(songId, { sets: [], legend: {}, texts: new Map(), colors: new Map() });
  }
  return lyricsMemCache.get(songId)!;
}

function parseLrc(text: string) {
  const lines = text.split('\n');
  const result: { time: number | null; text: string }[] = [];
  let hasTimes = false;
  for (const line of lines) {
    const m = line.match(/^\[(\d{2}):(\d{2})\.(\d{2,3})\]\s?(.*)/);
    if (m) {
      const mins = parseInt(m[1], 10);
      const secs = parseInt(m[2], 10);
      const ms = parseInt(m[3].padEnd(3, '0'), 10);
      const raw = m[4].replace(/<[a-z ]+>(.*?)<\/[a-z ]+>/g, '$1');
      result.push({ time: mins * 60 + secs + ms / 1000, text: raw });
      hasTimes = true;
    } else if (line.trim()) {
      const raw = line.trim().replace(/<[a-z ]+>(.*?)<\/[a-z ]+>/g, '$1');
      result.push({ time: null, text: raw });
    }
  }
  return { lines: result, hasTimes };
}

function buildColoredSegments(text: string, colorEntry: any) {
  if (!colorEntry) return [{ text, color: null }];
  if (typeof colorEntry === 'string') return [{ text, color: colorEntry }];
  if (!Array.isArray(colorEntry) || colorEntry.length === 0) return [{ text, color: null }];
  const segments: { text: string; color: string | null }[] = [];
  let lastEnd = 0;
  const sorted = [...colorEntry].sort((a: any, b: any) => a.s - b.s);
  for (const { s, e, c } of sorted) {
    if (s > lastEnd) segments.push({ text: text.slice(lastEnd, s), color: null });
    segments.push({ text: text.slice(s, Math.min(e, text.length)), color: c });
    lastEnd = Math.min(e, text.length);
  }
  if (lastEnd < text.length) segments.push({ text: text.slice(lastEnd), color: null });
  return segments;
}

function getSegmentColor(colorName: string | null, state: string) {
  if (!colorName) {
    if (state === 'active') return '#ffffff';
    if (state === 'past') return 'rgba(255,255,255,0.7)';
    return '#666';
  }
  const hex = SINGER_COLORS[colorName] || '#ffffff';
  if (state === 'active') return hex;
  if (state === 'past') return hex + 'aa';
  return '#666';
}

export default function LyricsScreen() {
  const { back } = useNav();
  const { currentSong, currentTime, seek } = usePlayer();
  const { online } = useData();
  const [sets, setSets] = useState<any[]>([]);
  const [activeSetId, setActiveSetId] = useState<string | null>(null);
  const [rawLyrics, setRawLyrics] = useState<string | null>(null);
  const [colorMap, setColorMap] = useState<any>({});
  const [legend, setLegendState] = useState<any>({});
  const [showLegend, setShowLegend] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoFollow, setAutoFollow] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const prevActiveIdxRef = useRef(-1);
  const programmaticScrollRef = useRef(false);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => subscribeLyricsUpdates(() => {
    lyricsMemCache.clear();
    setRefreshTick(t => t + 1);
  }), []);

  const song = currentSong;

  const fetchSets = useCallback(async () => {
    if (!song) return;
    setError(null);

    const memCached = lyricsMemCache.get(song.id);
    if (memCached && memCached.sets.length > 0) {
      setSets(memCached.sets);
      setLegendState(memCached.legend);
      setActiveSetId(prev => (prev && memCached.sets.find((x: any) => x.id === prev)) ? prev : memCached.sets[0].id);
      if (!online) return;
    }

    if (!online) {
      const cached = await getCachedLyricSets(song.id);
      const cache = getOrCreateSongCache(song.id);
      if (cached && cached.length > 0) {
        setSets(cached);
        cache.sets = cached;
        setActiveSetId(prev => (prev && cached.find((x: any) => x.id === prev)) ? prev : cached[0].id);
      } else {
        setError('No lyrics available');
      }
      const leg = (await getCachedLegend(song.id)) || {};
      setLegendState(leg);
      cache.legend = leg;
      return;
    }

    try {
      const data = await getLyricSets(song.id);
      const s = data.sets || [];
      setSets(s);
      getOrCreateSongCache(song.id).sets = s;
      cacheLyricSets(song.id, s).catch(() => {});
      if (s.length > 0) {
        setActiveSetId(prev => (prev && s.find((x: any) => x.id === prev)) ? prev : s[0].id);
      } else {
        setActiveSetId(null);
        setRawLyrics(null);
        setError('No lyrics available');
      }
    } catch {
      const cached = await getCachedLyricSets(song.id);
      if (cached && cached.length > 0) {
        setSets(cached);
        getOrCreateSongCache(song.id).sets = cached;
        setActiveSetId(prev => (prev && cached.find((x: any) => x.id === prev)) ? prev : cached[0].id);
      } else {
        setError('No lyrics available');
      }
    }
    try {
      const leg = await getLegend(song.id);
      setLegendState(leg);
      getOrCreateSongCache(song.id).legend = leg;
      cacheLegendLocal(song.id, leg).catch(() => {});
    } catch {
      const leg = (await getCachedLegend(song.id)) || {};
      setLegendState(leg);
      getOrCreateSongCache(song.id).legend = leg;
    }
  }, [song?.id, online]);

  useEffect(() => { fetchSets(); }, [fetchSets, refreshTick]);

  useEffect(() => {
    if (!activeSetId || !song) return;

    const memCached = lyricsMemCache.get(song.id);
    const hasMem = memCached && memCached.texts.get(activeSetId) !== undefined;
    if (hasMem) {
      setRawLyrics(memCached!.texts.get(activeSetId) ?? null);
      setColorMap(memCached!.colors.get(activeSetId) || {});
      if (!online) return;
    } else {
      setRawLyrics(null);
      setColorMap({});
    }
    setError(null);
    const cache = getOrCreateSongCache(song.id);

    if (!online) {
      (async () => {
        const cachedText = await getCachedLyricText(song.id, activeSetId);
        setRawLyrics(cachedText);
        if (cachedText === null) setError('Lyrics not available offline');
        else cache.texts.set(activeSetId, cachedText);
        const c = (await getCachedColors(song.id, activeSetId)) || {};
        setColorMap(c);
        cache.colors.set(activeSetId, c);
      })();
      return;
    }

    (async () => {
      try {
        const data = await getLyricSetText(song.id, activeSetId);
        setRawLyrics(data.lyrics);
        cache.texts.set(activeSetId, data.lyrics);
        if (data.lyrics) cacheLyricText(song.id, activeSetId, data.lyrics).catch(() => {});
      } catch {
        const cached = await getCachedLyricText(song.id, activeSetId);
        setRawLyrics(cached);
        cache.texts.set(activeSetId, cached);
      }
    })();

    (async () => {
      try {
        const colors = await getSetColors(song.id, activeSetId);
        setColorMap(colors);
        cache.colors.set(activeSetId, colors);
        cacheColors(song.id, activeSetId, colors).catch(() => {});
      } catch {
        const c = (await getCachedColors(song.id, activeSetId)) || {};
        setColorMap(c);
        cache.colors.set(activeSetId, c);
      }
    })();
  }, [activeSetId, song?.id, online, refreshTick]);

  const parsed = useMemo(() => rawLyrics ? parseLrc(rawLyrics) : null, [rawLyrics]);

  const activeIdx = useMemo(() => {
    if (!parsed || !parsed.hasTimes || currentTime == null) return -1;
    let idx = -1;
    for (let i = 0; i < parsed.lines.length; i++) {
      const t = parsed.lines[i].time;
      if (t !== null && t <= currentTime) idx = i;
    }
    return idx;
  }, [parsed, currentTime]);

  useEffect(() => {
    setAutoFollow(true);
    prevActiveIdxRef.current = -1;
  }, [song?.id, activeSetId]);

  useEffect(() => () => {
    if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
  }, []);

  const beginProgrammaticScroll = useCallback(() => {
    programmaticScrollRef.current = true;
    if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    settleTimerRef.current = setTimeout(() => {
      programmaticScrollRef.current = false;
      settleTimerRef.current = null;
    }, 350);
  }, []);

  const scrollToActive = useCallback((idx: number) => {
    if (idx < 0 || !lineRefs.current[idx]) return;
    beginProgrammaticScroll();
    lineRefs.current[idx]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [beginProgrammaticScroll]);

  const scrollToTop = useCallback(() => {
    if (!bodyRef.current) return;
    beginProgrammaticScroll();
    bodyRef.current.scrollTo({ top: 0, behavior: 'smooth' });
  }, [beginProgrammaticScroll]);

  useEffect(() => {
    const prev = prevActiveIdxRef.current;
    prevActiveIdxRef.current = activeIdx;
    if (!autoFollow) return;
    if (activeIdx === -1 && prev >= 0) {
      scrollToTop();
    } else if (activeIdx >= 0) {
      scrollToActive(activeIdx);
    }
  }, [activeIdx, autoFollow, scrollToActive, scrollToTop]);

  const handleUserScrollIntent = () => {
    if (!parsed?.hasTimes) return;
    programmaticScrollRef.current = false;
    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    if (autoFollow) setAutoFollow(false);
  };

  const handleBodyScroll = () => {
    if (!parsed?.hasTimes) return;
    if (programmaticScrollRef.current) {
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
      settleTimerRef.current = setTimeout(() => {
        programmaticScrollRef.current = false;
        settleTimerRef.current = null;
      }, 200);
      return;
    }
    if (autoFollow) setAutoFollow(false);
  };

  const returnToCurrentLyric = () => {
    setAutoFollow(true);
    if (activeIdx >= 0) scrollToActive(activeIdx);
    else scrollToTop();
  };

  if (!song) {
    return (
      <>
        <Header title="Lyrics" right={<button className="icon-btn" onClick={back}><IoClose size={24} /></button>} />
        <div className="muted center" style={{ marginTop: 40 }}>No song playing</div>
      </>
    );
  }

  const hasLegend = Object.keys(legend || {}).length > 0;

  return (
    <>
      <Header
        left={<button className="icon-btn" onClick={back} aria-label="Close"><IoChevronDown size={24} color="#fff" /></button>}
        title={<span style={{ fontSize: 14, fontWeight: 600 }}>{song.title} — Lyrics</span>}
        right={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {!autoFollow && parsed?.hasTimes && (
              <button
                type="button"
                onClick={returnToCurrentLyric}
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  padding: '5px 10px',
                  borderRadius: 999,
                  background: 'var(--accent)',
                  color: '#000',
                  whiteSpace: 'nowrap',
                }}
              >
                Current Lyric
              </button>
            )}
            {hasLegend && (
              <button className="icon-btn" onClick={() => setShowLegend(!showLegend)} aria-label="Legend">
                <IoInformationCircle size={22} />
              </button>
            )}
          </div>
        }
      />

      {sets.length > 1 && (
        <div className="set-tabs">
          {sets.map((s: any) => (
            <button key={s.id} className={`set-tab ${s.id === activeSetId ? 'active' : ''}`} onClick={() => setActiveSetId(s.id)}>
              {s.label}
            </button>
          ))}
        </div>
      )}

      {showLegend && hasLegend && (
        <div className="legend-panel">
          <div className="legend-title">Singers</div>
          {Object.entries(legend).map(([color, name]) => (
            <div key={color} className="legend-entry">
              <div className="legend-swatch" style={{ backgroundColor: SINGER_COLORS[color] || color }} />
              <span>{name as string}</span>
            </div>
          ))}
        </div>
      )}

      <div
        ref={bodyRef}
        className="modal-body"
        onWheel={handleUserScrollIntent}
        onTouchMove={handleUserScrollIntent}
        onScroll={handleBodyScroll}
      >
        <div className="lyrics-content">
          {parsed && parsed.hasTimes ? (
            parsed.lines.map((line, i) => {
              const segments = buildColoredSegments(line.text, colorMap?.[String(i)]);
              const state = i === activeIdx ? 'active' : (i < activeIdx && line.time !== null ? 'past' : 'upcoming');
              return (
                <div key={i} ref={el => { lineRefs.current[i] = el; }}
                  className={`lyric-line ${state === 'active' ? 'active' : ''}`}
                  onClick={() => { if (line.time !== null) seek(line.time); }}>
                  {segments.map((seg, j) => (
                    <span key={j} style={{ color: getSegmentColor(seg.color, state) }}>{seg.text}</span>
                  ))}
                </div>
              );
            })
          ) : parsed && !parsed.hasTimes ? (
            <div className="plain-lyrics">{rawLyrics}</div>
          ) : error ? (
            <div className="muted" style={{ marginTop: 40 }}>{error}</div>
          ) : (
            <div className="muted">Loading...</div>
          )}
        </div>
      </div>
    </>
  );
}
