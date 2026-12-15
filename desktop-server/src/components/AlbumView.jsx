import { useState, useEffect, useMemo, useRef } from 'react';
import { addSongToPlaylist, uploadCover, reorderAlbumSongs } from '../api/client';
import SongView, { TableHeader } from './SongView';
import SongContextMenu from './SongContextMenu';
import { useAttachAudio } from './useAttachAudio';
import { useDragAutoScroll } from '../utils/dragAutoScroll';

function fmtDuration(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return m >= 60 ? `${Math.floor(m / 60)} hr ${m % 60} min` : `${m} min ${s} sec`;
}

export default function AlbumView({
  artistName, albumName, onBack, onOpenArtist,
  songs, playlists = [], playSong, addToQueue,
  manualQueue, removeFromQueue,
  currentSong, refreshSongs, imgVersion, bumpImgVersion,
  devMode = false, onEditSong,
}) {
  const [scrolled, setScrolled] = useState(false);
  const [contextMenu, setContextMenu] = useState(null);
  const [localSongs, setLocalSongs] = useState(null);
  const [dragIdx, setDragIdx] = useState(null);
  const [dragOverIdx, setDragOverIdx] = useState(null);
  useDragAutoScroll(dragIdx !== null);
  const containerRef = useRef(null);
  const coverInputRef = useRef(null);
  const coverSongIdRef = useRef(null);

  const { openPicker, removeAudio, input: audioInput } = useAttachAudio(() => refreshSongs?.());
  const iv = imgVersion ? `?v=${imgVersion}` : '';

  const baseSongs = useMemo(() => {
    const filtered = songs.filter(
      s => s.artist === artistName && (s.album || 'Unknown Album') === albumName
    );
    return filtered.sort((a, b) => {
      const oa = a.album_track_order ?? Number.MAX_SAFE_INTEGER;
      const ob = b.album_track_order ?? Number.MAX_SAFE_INTEGER;
      return oa - ob;
    });
  }, [songs, artistName, albumName]);

  useEffect(() => {
    setLocalSongs(null);
  }, [artistName, albumName, songs]);

  const albumSongs = localSongs || baseSongs;

  const handleDragStart = (e, idx) => {
    setDragIdx(idx);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', idx);
  };
  const handleDragOver = (e, idx) => {
    if (dragIdx === null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDragOverIdx(idx);
  };
  const handleDrop = async (e, toIdx) => {
    e.preventDefault();
    const fromIdx = dragIdx;
    setDragIdx(null);
    setDragOverIdx(null);
    if (fromIdx === null || fromIdx === toIdx) return;
    const next = [...albumSongs];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    setLocalSongs(next);
    try {
      await reorderAlbumSongs(next.map(s => s.id));
      await refreshSongs?.();
    } catch { /* ignore */ }
  };
  const handleDragEnd = () => { setDragIdx(null); setDragOverIdx(null); };

  useEffect(() => {
    const el = containerRef.current?.closest('.desktop__main');
    if (!el) return;
    const onScroll = () => setScrolled(el.scrollTop > 280);
    el.addEventListener('scroll', onScroll);
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  const coverSong = albumSongs.find(s => s.cover_url);
  const coverUrl = coverSong?.cover_url ? `/api${coverSong.cover_url}${iv}` : null;
  const totalDuration = albumSongs.reduce((acc, s) => acc + (s.duration || 0), 0);

  const handlePlayAll = () => {
    const playable = albumSongs.filter(s => !s.is_blank);
    if (playable.length === 0) return;
    playSong(playable[0], albumSongs);
  };

  const handleContext = (e, song) => {
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY, song });
  };

  const handleSetCover = (songId) => {
    coverSongIdRef.current = songId;
    setContextMenu(null);
    setTimeout(() => coverInputRef.current?.click(), 0);
  };

  const handleCoverFile = async (e) => {
    const file = e.target.files?.[0];
    const songId = coverSongIdRef.current;
    e.target.value = '';
    coverSongIdRef.current = null;
    if (!file || !songId) return;
    try {
      await uploadCover(songId, file);
      refreshSongs?.();
      bumpImgVersion?.();
    } catch { /* ignore */ }
  };

  const handleAddToPlaylist = async (playlistId, songId) => {
    try { await addSongToPlaylist(playlistId, songId, devMode); } catch { /* ignore */ }
    setContextMenu(null);
  };

  const handleRemoveFromQueue = (songId) => {
    const idx = manualQueue?.findIndex(s => s.id === songId);
    if (idx >= 0) removeFromQueue(idx);
    setContextMenu(null);
  };

  return (
    <div className="pv" ref={containerRef} onClick={() => setContextMenu(null)}>
      <input type="file" ref={coverInputRef} accept="image/*" style={{ display: 'none' }} onChange={handleCoverFile} />
      {audioInput}

      {scrolled && (
        <div className="pv__sticky-header pv__sticky-header--visible">
          <button className="pv__back" onClick={onBack}>
            <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M15.41 16.59L10.83 12l4.58-4.59L14 6l-6 6 6 6z"/></svg>
          </button>
          <button className="pv__play-circle" onClick={handlePlayAll}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="#000"><path d="M8 5v14l11-7z"/></svg>
          </button>
          <h2 className="pv__sticky-title">{albumName}</h2>
        </div>
      )}

      <div className="pv__hero" style={coverUrl ? { backgroundImage: `linear-gradient(transparent 0, rgba(18,18,18,.6) 100%), url(${coverUrl})` } : {}}>
        <button className="pv__back pv__back--hero" onClick={onBack}>
          <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M15.41 16.59L10.83 12l4.58-4.59L14 6l-6 6 6 6z"/></svg>
        </button>
        <div className="pv__hero-inner">
          <div className="pv__cover">
            {coverUrl ? <img src={coverUrl} alt="" /> : <div className="pv__cover-blank">♪</div>}
          </div>
          <div className="pv__meta">
            <span className="pv__type">Album</span>
            <h1 className="pv__name" style={{ cursor: 'default' }}>{albumName}</h1>
            <div className="pv__stats">
              <span
                onClick={() => onOpenArtist?.(artistName)}
                style={{ cursor: 'pointer', fontWeight: 600, color: '#fff' }}
              >
                {artistName}
              </span>
              {' '}&middot; {albumSongs.length} song{albumSongs.length !== 1 ? 's' : ''} &middot; {fmtDuration(totalDuration)}
            </div>
          </div>
        </div>
      </div>

      <div className="pv__controls">
        <button className="pv__play-circle pv__play-circle--large" onClick={handlePlayAll} disabled={albumSongs.length === 0}>
          <svg viewBox="0 0 24 24" width="24" height="24" fill="#000"><path d="M8 5v14l11-7z"/></svg>
        </button>
      </div>

      <TableHeader
        fields={['#', 'Title', '', '', 'Plays', 'Duration', '']}
        weights={[1, 10, 0, 0, 2, 2, 1]}
      />

      <div className="pv__songs">
        {albumSongs.map((song, idx) => (
          <SongView
            key={song.id}
            song={song}
            index={idx}
            isActive={currentSong?.id === song.id}
            onPlay={() => playSong(song, albumSongs)}
            onClick={() => playSong(song, albumSongs)}
            onContextMenu={(e) => handleContext(e, song)}
            showArtist={false}
            showAlbum={false}
            showDuration
            weights={[1, 10, 0, 0, 2, 2, 1]}
            imgVersion={imgVersion}
            draggable
            onDragStart={(e) => handleDragStart(e, idx)}
            onDragOver={(e) => handleDragOver(e, idx)}
            onDrop={(e) => handleDrop(e, idx)}
            onDragEnd={handleDragEnd}
            isDragging={dragIdx === idx}
            dragOverPosition={dragOverIdx === idx && dragIdx !== null && dragIdx !== idx ? (dragIdx < idx ? 'below' : 'above') : undefined}
            middleExtra={<span className="muted" style={{ fontSize: '.82rem' }}>{song.play_count || 0} plays</span>}
            actions={
              <button className="sv-action-btn" onClick={(e) => { e.stopPropagation(); addToQueue(song); }} title="Add to Queue">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M15 6H3v2h12V6zm0 4H3v2h12v-2zM3 16h8v-2H3v2zM17 6v8.18c-.31-.11-.65-.18-1-.18a3 3 0 103 3V8h3V6h-5z"/></svg>
              </button>
            }
          />
        ))}
        {albumSongs.length === 0 && (
          <p className="muted" style={{ padding: '2rem', textAlign: 'center' }}>No songs in this album</p>
        )}
      </div>

      <SongContextMenu
        menu={contextMenu}
        onClose={() => setContextMenu(null)}
        onPlay={(song) => playSong(song, albumSongs)}
        onAddToQueue={addToQueue}
        onRemoveFromQueue={handleRemoveFromQueue}
        inQueue={!!contextMenu && manualQueue?.some(s => s.id === contextMenu.song.id)}
        onSetCover={handleSetCover}
        onAddAudio={(songId) => { setContextMenu(null); openPicker(songId); }}
        onRemoveAudio={(song) => { setContextMenu(null); removeAudio(song); }}
        onEditSong={onEditSong}
        playlists={playlists}
        onAddToPlaylist={handleAddToPlaylist}
        devMode={devMode}
      />
    </div>
  );
}
