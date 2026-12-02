import { useCallback, useEffect, useRef, useState } from 'react';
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

  const [coverUri, setCoverUri] = useCachedImage(
    currentSong ? `cover_${currentSong.id}` : null,
    currentSong?.cover_url,
  );

  // ---- Seek slider + panning background ----
  const [sliding, setSliding] = useState(false);
  const [slideValue, setSlideValue] = useState(0);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevTime = useRef(currentTime);
  const [animatePan, setAnimatePan] = useState(false);

  const shownTime = sliding ? slideValue : currentTime;
  const panX = duration > 0 ? -(shownTime / duration) * maxPan : 0;

  useEffect(() => {
    const jump = Math.abs(currentTime - prevTime.current);
    prevTime.current = currentTime;
    setAnimatePan(!sliding && jump <= 2);
  }, [currentTime, sliding]);

  useEffect(() => () => { if (settleTimer.current) clearTimeout(settleTimer.current); }, []);

  const startSlide = () => {
    if (settleTimer.current) { clearTimeout(settleTimer.current); settleTimer.current = null; }
    setSlideValue(currentTime);
    setSliding(true);
  };
  const endSlide = () => {
    if (!sliding) return;
    prevTime.current = slideValue;
    seek(slideValue);
    // Keep the dragged value briefly so the image doesn't jump while the player catches up.
    settleTimer.current = setTimeout(() => { setSliding(false); settleTimer.current = null; }, 500);
  };

  // ---- Swipe down to dismiss, swipe left/right for previous/next ----
  const canPrev = sourceIndex > 0;
  const canNext = manualQueue.length > 0 || (sourceIndex >= 0 && sourceIndex < sourceList.length - 1);

  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const dragAxis = useRef<'x' | 'y' | null>(null);
  const [dragY, setDragY] = useState(0);
  const [dragX, setDragX] = useState(0);

  const onPointerDown = (e: React.PointerEvent) => {
    if (menuOpen || playlistSong || editSong) return;
    if ((e.target as HTMLElement).closest('input, button')) return;
    dragStart.current = { x: e.clientX, y: e.clientY };
    dragAxis.current = null;
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (menuOpen || playlistSong || editSong || !dragStart.current) return;
    const dx = e.clientX - dragStart.current.x;
    const dy = e.clientY - dragStart.current.y;
    if (!dragAxis.current) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      dragAxis.current = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    }
    if (dragAxis.current === 'y') {
      setDragY(Math.max(0, dy));
    } else {
      if (dx < 0 && !canPrev) { setDragX(0); return; }
      if (dx > 0 && !canNext) { setDragX(0); return; }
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
    } else if (axis === 'x') {
      if (dragX < -HORIZ_SWIPE_THRESHOLD && canPrev) playPrevious();
      else if (dragX > HORIZ_SWIPE_THRESHOLD && canNext) playNext();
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

  const dragTransform = dragY
    ? `translateY(${dragY}px)`
    : dragX
      ? `translateX(${dragX}px)`
      : undefined;

  return (
    <div
      className="player"
      style={{
        transform: dragTransform,
        transition: dragY || dragX ? 'none' : 'transform 0.2s',
        touchAction: 'none',
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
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
          <div className="player-cover" style={{ opacity: showPanning ? 0 : 1 }}>
            {coverUri ? (
              <img src={coverUri} alt="" onError={() => setCoverUri(null)} />
            ) : (
              <div className="player-cover-blank">{'\u266A'}</div>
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
          <input
            type="range"
            className="range"
            min={0}
            max={duration || 1}
            step={0.1}
            value={shownTime}
            style={{ ['--pct' as any]: `${pct}%` }}
            onPointerDown={startSlide}
            onTouchStart={startSlide}
            onChange={e => { if (!sliding) startSlide(); setSlideValue(Number(e.target.value)); }}
            onPointerUp={endSlide}
            onTouchEnd={endSlide}
            onKeyUp={endSlide}
          />
          <div className="times">
            <span>{fmtClock(shownTime)}</span>
            <span>{fmtClock(duration)}</span>
          </div>
        </div>

        <div className="controls">
          <button className="ctrl-btn" onClick={playPrevious} aria-label="Previous">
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
