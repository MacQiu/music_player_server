import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  IoChevronDown, IoPlaySkipBack, IoPlaySkipForward, IoPlay, IoPause,
  IoShuffle, IoMusicalNote, IoList, IoRepeat, IoEllipsisHorizontal,
  IoMusicalNotes, IoDownload, IoTrashOutline, IoCreateOutline,
} from 'react-icons/io5';
import { usePlayer } from '../contexts/PlayerContext';
import { useData } from '../contexts/DataContext';
import { useNav } from '../navigation/Navigator';
import { useCachedImage } from '../hooks/useCachedImage';
import Sheet, { SheetDivider, SheetItem } from '../components/Sheet';
import AddToPlaylistOverlay from '../components/AddToPlaylistOverlay';
import EditSongSheet from '../components/EditSongSheet';
import MarqueeText from '../components/MarqueeText';
import { fmtClock } from '../utils/format';
import { Colors } from '../constants/theme';
import type { Song } from '../types';

const SWIPE_THRESHOLD = 100;
const HORIZ_SWIPE_THRESHOLD = 70;

function useViewport() {
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const on = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return vp;
}

function AdjacentSlide({ song, coverUri, h, side }: {
  song: Song;
  coverUri: string | null;
  h: number;
  side: 'prev' | 'next';
}) {
  return (
    <div className={`player-slide player-slide-${side}`} aria-hidden="true">
      {coverUri && (
        <div className="player-pan">
          <img src={coverUri} alt="" style={{ width: h, height: h, transform: 'translateX(0px)' }} />
        </div>
      )}

      <div className="player-content">
        <div className="player-close" style={{ visibility: 'hidden' }}>
          <div className="close-circle" />
        </div>
        <div className="player-cover-area">
          <div className="player-cover" style={{ opacity: coverUri ? 0 : 1 }}>
            <div className="player-cover-blank">{'\u266A'}</div>
          </div>
        </div>
        <div className="spacer" />
        <div className="player-info">
          <div className={`player-pill ${coverUri ? 'bg' : ''}`}>
            <div className="player-title ellipsis">{song.title}</div>
          </div>
          <div className={`player-pill ${coverUri ? 'bg' : ''}`}>
            <div className="player-artist ellipsis">
              {song.artist || 'Unknown Artist'}{song.album ? ` \u00B7 ${song.album}` : ''}
            </div>
          </div>
        </div>
        <div className="seek-area" style={{ opacity: 0.4 }}>
          <input type="range" className="range" min={0} max={1} value={0} readOnly style={{ ['--pct' as any]: '0%' }} />
          <div className="times">
            <span>0:00</span>
            <span>{fmtClock(song.duration || 0)}</span>
          </div>
        </div>
        <div className="controls" style={{ opacity: 0.6 }}>
          <div className="ctrl-btn"><div className={`btn-circle ${coverUri ? 'bg' : ''}`}><IoPlaySkipBack size={30} /></div></div>
          <div className="ctrl-btn">
            <div className={`play-inner ${coverUri ? 'panning' : ''}`}>
              <IoPause size={32} />
            </div>
          </div>
          <div className="ctrl-btn"><div className={`btn-circle ${coverUri ? 'bg' : ''}`}><IoPlaySkipForward size={30} /></div></div>
        </div>
        <div className="bottom-row" style={{ opacity: 0.5 }}>
          <div className="ctrl-btn"><div className={`btn-circle ${coverUri ? 'bg' : ''}`}><IoShuffle size={22} /></div></div>
          <div className="ctrl-btn"><div className={`btn-circle ${coverUri ? 'bg' : ''}`}><IoMusicalNote size={22} /></div></div>
          <div className="ctrl-btn"><div className={`btn-circle ${coverUri ? 'bg' : ''}`}><IoList size={22} /></div></div>
          <div className="ctrl-btn"><div className={`btn-circle ${coverUri ? 'bg' : ''}`}><IoRepeat size={22} /></div></div>
          <div className="ctrl-btn"><div className={`btn-circle ${coverUri ? 'bg' : ''}`}><IoEllipsisHorizontal size={22} /></div></div>
        </div>
      </div>
    </div>
  );
}

export default function PlayerScreen() {
  const { back, push } = useNav();
  const {
    currentSong, playing, currentTime, duration, playbackError,
    sourceList, sourceIndex, manualQueue,
    toggle, seek, playNext, playPrevious, addToQueue,
    repeatMode, shuffleEnabled, toggleRepeat, toggleShuffle,
  } = usePlayer();
  const { songs, online, downloadSongs, removeDownloads } = useData();
  const [menuOpen, setMenuOpen] = useState(false);
  const [playlistSong, setPlaylistSong] = useState<Song | null>(null);
  const [editSong, setEditSong] = useState<Song | null>(null);
  const { w, h } = useViewport();
  const maxPan = Math.max(h - w, 0);

  // ---- Adjacent songs for horizontal swipe pager ----
  const prevSong = useMemo<Song | null>(() => {
    for (let i = sourceIndex - 1; i >= 0; i--) {
      if (sourceList[i] && !sourceList[i].is_blank) return sourceList[i];
    }
    return null;
  }, [sourceList, sourceIndex]);

  const nextSong = useMemo<Song | null>(() => {
    const queued = manualQueue.find(s => !s.is_blank);
    if (queued) return queued;
    for (let i = sourceIndex + 1; i < sourceList.length; i++) {
      if (sourceList[i] && !sourceList[i].is_blank) return sourceList[i];
    }
    if (repeatMode === 'playlist') {
      for (let i = 0; i < sourceList.length; i++) {
        if (sourceList[i] && !sourceList[i].is_blank) return sourceList[i];
      }
    }
    return null;
  }, [manualQueue, sourceList, sourceIndex, repeatMode]);

  const [coverUri, setCoverUri] = useCachedImage(
    currentSong ? `cover_${currentSong.id}` : null,
    currentSong?.cover_url,
  );
  const [prevCoverUri] = useCachedImage(
    prevSong ? `cover_${prevSong.id}` : null,
    prevSong?.cover_url,
  );
  const [nextCoverUri] = useCachedImage(
    nextSong ? `cover_${nextSong.id}` : null,
    nextSong?.cover_url,
  );

  // ---- Seek scrubber + panning background ----
  const [sliding, setSliding] = useState(false);
  const slidingRef = useRef(false);
  const [slideValue, setSlideValue] = useState(0);
  const slideValueRef = useRef(0);
  const scrubberRef = useRef<HTMLDivElement | null>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevTime = useRef(currentTime);
  const [animatePan, setAnimatePan] = useState(false);

  const shownTime = sliding ? slideValue : currentTime;
  const panX = duration > 0 ? -(shownTime / duration) * maxPan : 0;

  useEffect(() => {
    const jump = Math.abs(currentTime - prevTime.current);
    prevTime.current = currentTime;
    setAnimatePan(!sliding && jump <= 1.5);
  }, [currentTime, sliding]);

  useEffect(() => {
    const onVis = () => {
      // Disable transition when backgrounding or returning so the cover snaps
      // straight to the live playback position without visibly "catching up".
      setAnimatePan(false);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  useEffect(() => () => { if (settleTimer.current) clearTimeout(settleTimer.current); }, []);

  const calcSeekTime = (clientX: number) => {
    const el = scrubberRef.current;
    if (!el || !duration || duration <= 0) return 0;
    const rect = el.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    return frac * duration;
  };

  const onScrubDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (settleTimer.current) { clearTimeout(settleTimer.current); settleTimer.current = null; }
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { }
    const val = calcSeekTime(e.clientX);
    slidingRef.current = true;
    slideValueRef.current = val;
    setSliding(true);
    setSlideValue(val);
  };

  const onScrubMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!slidingRef.current) return;
    e.stopPropagation();
    const val = calcSeekTime(e.clientX);
    slideValueRef.current = val;
    setSlideValue(val);
  };

  const onScrubEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!slidingRef.current) return;
    e.stopPropagation();
    slidingRef.current = false;
    const finalVal = slideValueRef.current;
    prevTime.current = finalVal;
    seek(finalVal);
    // Keep the dragged value briefly so the bar doesn't jump while audio seeks.
    settleTimer.current = setTimeout(() => { setSliding(false); settleTimer.current = null; }, 250);
  };

  // ---- Swipe down to dismiss, swipe left/right for next/previous ----
  const playerRef = useRef<HTMLDivElement | null>(null);
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const dragAxis = useRef<'x' | 'y' | null>(null);
  const snapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [dragY, setDragY] = useState(0);
  const [dragX, setDragX] = useState(0);
  const [snapping, setSnapping] = useState(false);

  useEffect(() => () => { if (snapTimer.current) clearTimeout(snapTimer.current); }, []);

  // Prevent iOS/browser native left-edge swipe-right from closing the Player overlay;
  // horizontal swipes on Player are strictly for switching songs.
  useEffect(() => {
    const el = playerRef.current;
    if (!el) return;
    let startX = 0;
    let startY = 0;
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      startX = t.clientX;
      startY = t.clientY;
      const target = e.target as HTMLElement | null;
      if (startX < 40 && !target?.closest('button, input, .scrubber')) {
        if (e.cancelable) e.preventDefault();
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const dx = Math.abs(e.touches[0].clientX - startX);
      const dy = Math.abs(e.touches[0].clientY - startY);
      if (dx > dy && e.cancelable) {
        e.preventDefault();
      }
    };
    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
    };
  }, []);

  const onPointerDown = (e: React.PointerEvent) => {
    if (menuOpen || playlistSong || editSong || snapping) return;
    if ((e.target as HTMLElement).closest('input, button, .scrubber')) return;
    dragStart.current = { x: e.clientX, y: e.clientY };
    dragAxis.current = null;
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (menuOpen || playlistSong || editSong || snapping || !dragStart.current) return;
    const dx = e.clientX - dragStart.current.x;
    const dy = e.clientY - dragStart.current.y;
    if (!dragAxis.current) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      dragAxis.current = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    }
    if (dragAxis.current === 'y') {
      setDragY(Math.max(0, dy));
    } else {
      if (dx < 0 && !nextSong) { setDragX(0); return; }
      if (dx > 0 && !prevSong) { setDragX(0); return; }
      setDragX(dx);
    }
  };
  const onPointerUp = () => {
    if (!dragStart.current) return;
    const axis = dragAxis.current;
    dragStart.current = null;
    dragAxis.current = null;
    if (axis === 'y') {
      if (dragY > SWIPE_THRESHOLD) back();
      setDragY(0);
      return;
    }
    if (axis === 'x') {
      if (dragX < -HORIZ_SWIPE_THRESHOLD && nextSong) {
        setSnapping(true);
        setDragX(-w);
        snapTimer.current = setTimeout(() => {
          playNext();
          setSnapping(false);
          setDragX(0);
          snapTimer.current = null;
        }, 220);
        return;
      }
      if (dragX > HORIZ_SWIPE_THRESHOLD && prevSong) {
        setSnapping(true);
        setDragX(w);
        snapTimer.current = setTimeout(() => {
          playPrevious(true);
          setSnapping(false);
          setDragX(0);
          snapTimer.current = null;
        }, 220);
        return;
      }
      if (dragX !== 0) {
        setSnapping(true);
        setDragX(0);
        snapTimer.current = setTimeout(() => {
          setSnapping(false);
          snapTimer.current = null;
        }, 200);
        return;
      }
    }
    setDragY(0);
    setDragX(0);
  };

  const dismiss = useCallback(() => back(), [back]);

  useEffect(() => {
    if (!currentSong) dismiss();
  }, [currentSong, dismiss]);

  if (!currentSong) return null;

  const liveSong = songs.find(s => s.id === currentSong.id) || currentSong;
  const showPanning = playing && !!coverUri;
  const pct = duration > 0 ? (shownTime / duration) * 100 : 0;

  return (
    <div
      ref={playerRef}
      className="player"
      style={{
        transform: dragY ? `translateY(${dragY}px)` : undefined,
        transition: dragY ? 'none' : 'transform 0.2s',
        touchAction: 'none',
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <div
        className="player-track"
        style={{
          transform: showPanning && dragX ? `translateX(${dragX}px)` : undefined,
          transition: showPanning && snapping ? 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
        }}
      >
        {showPanning && prevSong && dragX > 0 && (
          <AdjacentSlide song={prevSong} coverUri={prevCoverUri} h={h} side="prev" />
        )}
        {showPanning && nextSong && dragX < 0 && (
          <AdjacentSlide song={nextSong} coverUri={nextCoverUri} h={h} side="next" />
        )}

        <div className="player-slide player-slide-current">
          {showPanning ? (
            <div className="player-pan">
              <img
                src={coverUri!}
                alt=""
                style={{
                  width: h,
                  height: h,
                  transform: `translateX(${panX}px)`,
                  transition: animatePan ? 'transform 1s linear' : 'none',
                }}
              />
            </div>
          ) : coverUri ? (
            <>
              <div className="player-bg-blur" style={{ backgroundImage: `url(${coverUri})` }} />
              <div className="player-bg-dim" />
            </>
          ) : null}

          <div className="player-content">
        <button className="player-close" onClick={dismiss} aria-label="Close player">
          <div className="close-circle"><IoChevronDown size={22} color={Colors.white} /></div>
        </button>

        <div className="player-cover-area">
          <div
            className="player-cover-track"
            style={{
              transform: !showPanning && dragX ? `translateX(${dragX}px)` : undefined,
              transition: !showPanning && snapping ? 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
            }}
          >
            {!showPanning && prevSong && dragX > 0 && (
              <div className="player-cover player-cover-adj player-cover-prev" aria-hidden="true">
                {prevCoverUri ? <img src={prevCoverUri} alt="" /> : <div className="player-cover-blank">{'\u266A'}</div>}
              </div>
            )}
            <div className="player-cover" style={{ opacity: showPanning ? 0 : 1 }}>
              {coverUri ? (
                <img src={coverUri} alt="" onError={() => setCoverUri(null)} />
              ) : (
                <div className="player-cover-blank">{'\u266A'}</div>
              )}
            </div>
            {!showPanning && nextSong && dragX < 0 && (
              <div className="player-cover player-cover-adj player-cover-next" aria-hidden="true">
                {nextCoverUri ? <img src={nextCoverUri} alt="" /> : <div className="player-cover-blank">{'\u266A'}</div>}
              </div>
            )}
          </div>
        </div>

        <div className="spacer" />

        <div className="player-info">
          <div className={`player-pill ${showPanning ? 'bg' : ''}`}>
            <MarqueeText text={currentSong.title} className="player-title" />
          </div>
          <div className={`player-pill ${showPanning ? 'bg' : ''}`}>
            <MarqueeText
              text={`${currentSong.artist || 'Unknown Artist'}${currentSong.album ? ` \u00B7 ${currentSong.album}` : ''}`}
              className="player-artist"
            />
          </div>
        </div>
        {playbackError && <div className="player-error">{playbackError}</div>}

        <div className="seek-area">
          <div
            ref={scrubberRef}
            className={`scrubber ${sliding ? 'dragging' : ''}`}
            role="slider"
            aria-label="Seek"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration || 0)}
            aria-valuenow={Math.round(shownTime)}
            onPointerDown={onScrubDown}
            onPointerMove={onScrubMove}
            onPointerUp={onScrubEnd}
            onPointerCancel={onScrubEnd}
          >
            <div className="scrubber-track">
              <div className="scrubber-fill" style={{ width: `${pct}%` }} />
              <div className="scrubber-thumb" style={{ left: `${pct}%` }} />
            </div>
          </div>
          <div className="times">
            <span>{fmtClock(shownTime)}</span>
            <span>{fmtClock(duration)}</span>
          </div>
        </div>

        <div className="controls">
          <button className="ctrl-btn" onClick={() => playPrevious()} aria-label="Previous">
            <div className={`btn-circle ${showPanning ? 'bg' : ''}`}><IoPlaySkipBack size={30} /></div>
          </button>
          <button className="ctrl-btn" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>
            <div className={`play-inner ${showPanning ? 'panning' : ''}`}>
              {playing ? <IoPause size={32} /> : <IoPlay size={32} style={{ marginLeft: 3 }} />}
            </div>
          </button>
          <button className="ctrl-btn" onClick={playNext} aria-label="Next">
            <div className={`btn-circle ${showPanning ? 'bg' : ''}`}><IoPlaySkipForward size={30} /></div>
          </button>
        </div>

        <div className="bottom-row">
          <button className="ctrl-btn" onClick={toggleShuffle} aria-label="Shuffle">
            <div className={`btn-circle ${showPanning ? 'bg' : ''}`}>
              <IoShuffle size={22} color={shuffleEnabled ? Colors.orange : 'rgba(255,255,255,0.5)'} />
            </div>
          </button>
          <button className="ctrl-btn" onClick={() => push({ name: 'lyrics' })} aria-label="Lyrics">
            <div className={`btn-circle ${showPanning ? 'bg' : ''}`}><IoMusicalNote size={22} /></div>
          </button>
          <button className="ctrl-btn" onClick={() => push({ name: 'queue' })} aria-label="Queue">
            <div className={`btn-circle ${showPanning ? 'bg' : ''}`}><IoList size={22} /></div>
          </button>
          <button className="ctrl-btn" onClick={toggleRepeat} aria-label="Repeat">
            <div className={`btn-circle ${showPanning ? 'bg' : ''}`}>
              <IoRepeat size={22} color={repeatMode !== 'none' ? Colors.orange : 'rgba(255,255,255,0.5)'} />
              {repeatMode === 'song' && <span className="repeat-one">1</span>}
            </div>
          </button>
          <button className="ctrl-btn" onClick={() => setMenuOpen(true)} aria-label="More">
            <div className={`btn-circle ${showPanning ? 'bg' : ''}`}>
              <IoEllipsisHorizontal size={22} />
            </div>
          </button>
        </div>
      </div>
        </div>
      </div>

      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title={liveSong.title}>
        <SheetItem icon={<IoList size={20} />} label="Add to Queue" onClick={() => {
          addToQueue(liveSong);
          setMenuOpen(false);
        }} />
        <SheetItem icon={<IoMusicalNotes size={20} />} label="Add to Playlist" onClick={() => {
          setMenuOpen(false);
          setPlaylistSong(liveSong);
        }} />
        {online && (
          <SheetItem icon={<IoCreateOutline size={20} />} label="Edit Song Info" onClick={() => {
            setMenuOpen(false);
            setEditSong(liveSong);
          }} />
        )}
        {!liveSong.is_blank && (
          liveSong.downloaded ? (
            <SheetItem icon={<IoTrashOutline size={20} />} label="Delete Local Download" color={Colors.danger} onClick={() => {
              setMenuOpen(false);
              removeDownloads([liveSong]);
            }} />
          ) : (
            <SheetItem icon={<IoDownload size={20} />} label="Download" onClick={() => {
              setMenuOpen(false);
              downloadSongs([liveSong]);
            }} />
          )
        )}
        <SheetDivider />
        <SheetItem label="Cancel" color={Colors.textMuted} onClick={() => setMenuOpen(false)} />
      </Sheet>

      <AddToPlaylistOverlay song={playlistSong} onClose={() => setPlaylistSong(null)} />
      <EditSongSheet song={editSong} onClose={() => setEditSong(null)} />
    </div>
  );
}
