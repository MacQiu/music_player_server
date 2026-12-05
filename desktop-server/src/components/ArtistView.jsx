import { useEffect, useMemo, useRef, useState } from 'react';
import {
  uploadArtistImage, uploadCover, addSongToPlaylist,
  updateArtistAlbumOrder, renameArtist, renameArtistAlbum,
} from '../api/client';
import SongView from './SongView';
import GridCard, { SectionHeader } from './GridCard';
import SongContextMenu from './SongContextMenu';
import { useAttachAudio } from './useAttachAudio';

export default function ArtistView({
  artistName, onBack, songs, artists, playlists = [], playSong, addToQueue,
  manualQueue, removeFromQueue,
  currentSong, refreshArtists, refreshSongs, onOpenPlaylist, onOpenAlbum,
  imgVersion, bumpImgVersion, devMode = false, onEditSong, onArtistRenamed,
}) {
  const artist = artists.find(a => a.name === artistName);
  const artistSongs = useMemo(() => songs.filter(s => s.artist === artistName), [songs, artistName]);
  const imageInputRef = useRef(null);
  const coverInputRef = useRef(null);
  const coverSongIdRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [contextMenu, setContextMenu] = useState(null);
  const [albumMenu, setAlbumMenu] = useState(null);
  const albumMenuRef = useRef(null);
  const [localAlbumOrder, setLocalAlbumOrder] = useState(null);
  const [dragAlbumIdx, setDragAlbumIdx] = useState(null);
  const [editingArtist, setEditingArtist] = useState(false);
  const [artistInput, setArtistInput] = useState(artistName);
  const [renamingAlbum, setRenamingAlbum] = useState(null); // oldAlbum string or null
  const [albumInput, setAlbumInput] = useState('');
  const [renamingSaving, setRenamingSaving] = useState(false);
  const [renameError, setRenameError] = useState(null);
  const { openPicker, removeAudio, input: audioInput } = useAttachAudio(() => refreshSongs?.());

  useEffect(() => {
    if (!albumMenu) return;
    const onDown = (e) => {
      if (albumMenuRef.current && !albumMenuRef.current.contains(e.target)) setAlbumMenu(null);
    };
    const onKey = (e) => { if (e.key === 'Escape') setAlbumMenu(null); };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [albumMenu]);

  useEffect(() => {
    setLocalAlbumOrder(null);
    setEditingArtist(false);
    setArtistInput(artistName);
  }, [artistName, artist?.album_order]);

  const iv = imgVersion ? `?v=${imgVersion}` : '';

  const albumGroups = useMemo(() => {
    const map = {};
    artistSongs.forEach(s => {
      const album = s.album || 'Unknown Album';
      if (!map[album]) map[album] = { name: album, songs: [], cover: null };
      map[album].songs.push(s);
      if (!map[album].cover && s.cover_url) map[album].cover = s.cover_url;
    });
    const list = Object.values(map);
    list.forEach(a => {
      a.songs.sort((x, y) => {
        const ox = x.album_track_order ?? Number.MAX_SAFE_INTEGER;
        const oy = y.album_track_order ?? Number.MAX_SAFE_INTEGER;
        return ox - oy;
      });
    });
    const savedOrder = localAlbumOrder ?? artist?.album_order;
    if (Array.isArray(savedOrder) && savedOrder.length > 0) {
      const rank = new Map(savedOrder.map((name, i) => [name, i]));
      list.sort((a, b) => {
        const ra = rank.has(a.name) ? rank.get(a.name) : Number.MAX_SAFE_INTEGER;
        const rb = rank.has(b.name) ? rank.get(b.name) : Number.MAX_SAFE_INTEGER;
        return ra - rb;
      });
    }
    return list;
  }, [artistSongs, artist?.album_order, localAlbumOrder]);

  const saveAlbumOrder = async (nextNames) => {
    setLocalAlbumOrder(nextNames);
    try {
      await updateArtistAlbumOrder(artistName, nextNames);
      refreshArtists?.();
    } catch { /* ignore */ }
  };

  const moveAlbum = (fromIdx, toIdx) => {
    if (fromIdx === toIdx || toIdx < 0 || toIdx >= albumGroups.length) return;
    const names = albumGroups.map(a => a.name);
    const [moved] = names.splice(fromIdx, 1);
    names.splice(toIdx, 0, moved);
    saveAlbumOrder(names);
  };

  const handleRenameArtist = async () => {
    const trimmed = artistInput.trim();
    setEditingArtist(false);
    if (!trimmed || trimmed === artistName) {
      setArtistInput(artistName);
      return;
    }
    try {
      await renameArtist(artistName, trimmed);
      await Promise.all([refreshSongs?.(), refreshArtists?.()]);
      onArtistRenamed?.(trimmed);
    } catch {
      setArtistInput(artistName);
    }
  };

  const openRenameAlbum = (oldAlbum) => {
    setRenamingAlbum(oldAlbum);
    setAlbumInput(oldAlbum === 'Unknown Album' ? '' : oldAlbum);
    setRenameError(null);
  };

  const handleRenameAlbumSubmit = async (e) => {
    e.preventDefault();
    if (!renamingAlbum) return;
    const trimmed = albumInput.trim();
    if (trimmed === renamingAlbum || (!trimmed && renamingAlbum === 'Unknown Album')) {
      setRenamingAlbum(null);
      return;
    }
    setRenamingSaving(true);
    setRenameError(null);
    try {
      await renameArtistAlbum(artistName, renamingAlbum, trimmed);
      await Promise.all([refreshSongs?.(), refreshArtists?.()]);
      setRenamingAlbum(null);
    } catch (err) {
      setRenameError(err.message || 'Could not rename album');
    } finally {
      setRenamingSaving(false);
    }
  };

  const handleImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      await uploadArtistImage(artistName, file);
      refreshArtists?.();
      bumpImgVersion?.();
    } catch { /* ignore */ }
    finally { setUploading(false); }
    e.target.value = '';
  };

  const popularSongs = useMemo(
    () => [...artistSongs].sort((a, b) => (b.play_count || 0) - (a.play_count || 0)),
    [artistSongs],
  );

  const handlePlayAll = () => {
    if (popularSongs.length === 0) return;
    playSong(popularSongs[0], popularSongs);
  };

  const imgUrl = artist?.image_url
    ? `/api${artist.image_url}${iv}`
    : null;

  const displaySongs = showAll ? popularSongs : popularSongs.slice(0, 5);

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
    try { await addSongToPlaylist(playlistId, songId); } catch { /* ignore */ }
    setContextMenu(null);
  };

  const handleRemoveFromQueue = (songId) => {
    const idx = manualQueue?.findIndex(s => s.id === songId);
    if (idx >= 0) removeFromQueue(idx);
    setContextMenu(null);
  };

  return (
    <div className="av" onClick={() => setContextMenu(null)}>
      <input type="file" ref={imageInputRef} accept="image/*" style={{ display: 'none' }} onChange={handleImageUpload} />
      <input type="file" ref={coverInputRef} accept="image/*" style={{ display: 'none' }} onChange={handleCoverFile} />
      {audioInput}

      <div className="av__hero" style={imgUrl ? { backgroundImage: `url(${imgUrl})` } : {}}>
        <div className="av__hero-overlay" />
        <button className="av__back" onClick={onBack}>
          <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M15.41 16.59L10.83 12l4.58-4.59L14 6l-6 6 6 6z"/></svg>
        </button>
        <div className="av__hero-bottom">
          {editingArtist ? (
            <input
              className="pv__name-input"
              value={artistInput}
              autoFocus
              onChange={e => setArtistInput(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') handleRenameArtist();
                if (e.key === 'Escape') { setArtistInput(artistName); setEditingArtist(false); }
              }}
              onBlur={handleRenameArtist}
            />
          ) : (
            <h1
              className="av__artist-name"
              onClick={() => setEditingArtist(true)}
              title="Click to rename artist"
              style={{ cursor: 'pointer' }}
            >
              {artistName}
            </h1>
          )}
          <div className="av__artist-stats">{artistSongs.length} song{artistSongs.length !== 1 ? 's' : ''}</div>
        </div>

        <div className="av__hero-actions">
          <button className="av__hero-edit" onClick={() => imageInputRef.current?.click()} title="Change artist image">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1.001 1.001 0 000-1.41l-2.34-2.34a1.001 1.001 0 00-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>
            {uploading && <span className="av__uploading">...</span>}
          </button>
        </div>
      </div>

      <div className="av__content">
        <div className="av__controls">
          <button className="pv__play-circle pv__play-circle--large" onClick={handlePlayAll} disabled={artistSongs.length === 0}>
            <svg viewBox="0 0 24 24" width="24" height="24" fill="#000"><path d="M8 5v14l11-7z"/></svg>
          </button>
        </div>

        <section className="av__section">
          <SectionHeader title="Popular" />
          <div className="av__tracks">
            {displaySongs.map((song, idx) => (
              <SongView
                key={song.id}
                song={song}
                index={idx}
                isActive={currentSong?.id === song.id}
                onPlay={() => playSong(song, popularSongs)}
                onClick={() => playSong(song, popularSongs)}
                onContextMenu={(e) => handleContext(e, song)}
                showArtist={false}
                showAlbum
                showDuration
                weights={[1, 10, 0, 5, 1, 2, 1]}
                imgVersion={imgVersion}
                actions={
                  <button className="sv-action-btn" onClick={(e) => { e.stopPropagation(); addToQueue(song); }} title="Add to Queue">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M15 6H3v2h12V6zm0 4H3v2h12v-2zM3 16h8v-2H3v2zM17 6v8.18c-.31-.11-.65-.18-1-.18a3 3 0 103 3V8h3V6h-5z"/></svg>
                  </button>
                }
              />
            ))}
          </div>
          {artistSongs.length > 5 && (
            <button className="av__show-more" onClick={() => setShowAll(v => !v)}>
              {showAll ? 'Show less' : 'See more'}
            </button>
          )}
        </section>

        {albumGroups.length > 0 && (
          <section className="av__section">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
              <SectionHeader title="Discography" />
              {devMode && albumGroups.length > 1 && (
                <span style={{ fontSize: '0.78rem', color: '#f5a623', opacity: 0.9 }}>
                  Dev Mode: Drag cards or use ← / → to reorder
                </span>
              )}
            </div>
            <div className="home-page__grid">
              {albumGroups.map((album, idx) => (
                <div
                  key={album.name}
                  draggable={devMode && albumGroups.length > 1}
                  onDragStart={devMode ? () => setDragAlbumIdx(idx) : undefined}
                  onDragOver={devMode ? (e) => e.preventDefault() : undefined}
                  onDrop={devMode ? (e) => {
                    e.preventDefault();
                    if (dragAlbumIdx !== null) moveAlbum(dragAlbumIdx, idx);
                    setDragAlbumIdx(null);
                  } : undefined}
                  onDragEnd={devMode ? () => setDragAlbumIdx(null) : undefined}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setContextMenu(null);
                    setAlbumMenu({ x: e.clientX, y: e.clientY, album });
                  }}
                  style={{
                    position: 'relative',
                    cursor: devMode && albumGroups.length > 1 ? 'grab' : undefined,
                    opacity: dragAlbumIdx === idx ? 0.5 : 1,
                  }}
                >
                  <GridCard
                    imgSrc={album.cover ? `/api${album.cover}${iv}` : null}
                    title={album.name}
                    subtitle={`${album.songs.length} song${album.songs.length !== 1 ? 's' : ''}`}
                    onClick={() => onOpenAlbum?.(artistName, album.name)}
                    onPlay={() => {
                      if (album.songs.length) playSong(album.songs[0], album.songs);
                    }}
                  />
                  {devMode && albumGroups.length > 1 && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        display: 'flex',
                        justifyContent: 'center',
                        gap: '0.35rem',
                        marginTop: '0.35rem',
                      }}
                    >
                      <button
                        className="sv-action-btn"
                        disabled={idx === 0}
                        onClick={() => moveAlbum(idx, idx - 1)}
                        title="Move earlier"
                        style={{ padding: '0.15rem 0.45rem', opacity: idx === 0 ? 0.35 : 1 }}
                      >
                        ←
                      </button>
                      <button
                        className="sv-action-btn"
                        disabled={idx === albumGroups.length - 1}
                        onClick={() => moveAlbum(idx, idx + 1)}
                        title="Move later"
                        style={{ padding: '0.15rem 0.45rem', opacity: idx === albumGroups.length - 1 ? 0.35 : 1 }}
                      >
                        →
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {albumMenu && (
        <div
          ref={albumMenuRef}
          className="context-menu"
          style={{ top: albumMenu.y, left: albumMenu.x }}
          onClick={(e) => e.stopPropagation()}
        >
          <button onClick={() => { const a = albumMenu.album; setAlbumMenu(null); onOpenAlbum?.(artistName, a.name); }}>
            Open Album
          </button>
          <button onClick={() => { const a = albumMenu.album; setAlbumMenu(null); if (a.songs.length) playSong(a.songs[0], a.songs); }}>
            Play Album
          </button>
          {devMode && (
            <button onClick={() => { const a = albumMenu.album; setAlbumMenu(null); openRenameAlbum(a.name); }}>
              Rename Album
            </button>
          )}
        </div>
      )}

      {renamingAlbum && (
        <div className="modal-backdrop" onClick={() => !renamingSaving && setRenamingAlbum(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal__header">
              <h3>Rename Album</h3>
              <button className="modal__close" onClick={() => setRenamingAlbum(null)} disabled={renamingSaving}>&times;</button>
            </div>
            <form onSubmit={handleRenameAlbumSubmit} className="modal__body">
              <p className="attach-modal__subtitle">Updates all songs in &ldquo;{renamingAlbum}&rdquo;</p>
              <div className="upload-modal__fields">
                <input
                  placeholder="Album name (leave blank for Unknown Album)"
                  value={albumInput}
                  onChange={(e) => setAlbumInput(e.target.value)}
                  disabled={renamingSaving}
                  autoFocus
                />
              </div>
              <div className="modal__footer">
                <button type="submit" className="btn btn--primary" disabled={renamingSaving}>
                  {renamingSaving ? 'Saving...' : 'Save'}
                </button>
              </div>
              {renameError && <p className="msg msg--err">{renameError}</p>}
            </form>
          </div>
        </div>
      )}

      <SongContextMenu
        menu={contextMenu}
        onClose={() => setContextMenu(null)}
        onPlay={(song) => playSong(song, artistSongs)}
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
