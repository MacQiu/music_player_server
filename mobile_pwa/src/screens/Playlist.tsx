import { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef, type CSSProperties } from 'react';
import {
  IoChevronBack, IoAddCircleOutline, IoPencilOutline, IoCheckmarkCircle, IoCheckmarkCircleOutline, IoTrashOutline, IoPlay,
  IoSearch, IoAdd, IoReorderThree, IoEllipsisHorizontal, IoCheckmark, IoList, IoDownload,
  IoMusicalNotes, IoCreateOutline, IoCloseCircle,
} from 'react-icons/io5';
import {
  DndContext, closestCenter, PointerSensor, TouchSensor, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy, arrayMove } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import CoverImage from '../components/CoverImage';
import PlaylistCover from '../components/PlaylistCover';
import { extractWrappedYear, getWrappedPalette } from '../components/WrappedCover';
import type { PlayingIndicatorState } from '../components/PlayingOverlay';
import SelectionBar, { type SelectionAction } from '../components/SelectionBar';
import Sheet, { SheetItem, SheetDivider } from '../components/Sheet';
import AddToPlaylistOverlay from '../components/AddToPlaylistOverlay';
import EditSongSheet from '../components/EditSongSheet';
import { useData } from '../contexts/DataContext';
import { usePlayer } from '../contexts/PlayerContext';
import { useNav } from '../navigation/Navigator';
import {
  removeSongFromPlaylist, addSongToPlaylist, reorderPlaylistSongs, deletePlaylist,
} from '../api/client';
import { useMultiSelect } from '../hooks/useMultiSelect';
import { usePress } from '../hooks/usePress';
import { useCachedImage } from '../hooks/useCachedImage';
import { imageKeyFor } from '../storage/songStorage';
import { fmtClock, fmtDuration, isPlaybackPlaylist } from '../utils/format';
import { Colors } from '../constants/theme';
import type { PlaylistDetail, Song } from '../types';

function PlaylistSongRow({ song, imgVersion, selectMode, selected, isWrapped, playingState, onPress, onLongPress, onMenu }: {
  song: Song;
  imgVersion: number;
  selectMode: boolean;
  selected: boolean;
  isWrapped: boolean;
  playingState?: PlayingIndicatorState;
  onPress: () => void;
  onLongPress?: () => void;
  onMenu: () => void;
}) {
  const press = usePress(onPress, onLongPress);
  return (
    <div className={`pl-song-row ${selectMode && selected ? 'selected' : ''}`} {...press}>
      {selectMode && (
        <span className={`check-circle ${selected ? 'checked' : ''}`}>
          {selected && <IoCheckmark size={14} color="#000" />}
        </span>
      )}
      <CoverImage coverUrl={song.cover_url} songId={song.id} size={44} imgVersion={imgVersion} playingState={playingState} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="pl-song-title ellipsis">{song.title}</div>
        <div className="pl-song-artist ellipsis">{song.is_blank ? 'No audio' : (song.artist || 'Unknown')}</div>
      </div>
      {!selectMode && isWrapped && (
        <div className="song-stats">
          <div>{song.play_count || 0} plays</div>
          {!!song.is_blank && <div>No audio</div>}
        </div>
      )}
      {!selectMode && !isWrapped && !song.is_blank && !!song.duration && (
        <span className="song-duration">{fmtClock(song.duration)}</span>
      )}
      {!selectMode && !isWrapped && (
        <button className="more-btn" aria-label="More"
          onPointerDown={e => e.stopPropagation()}
          onClick={e => { e.stopPropagation(); onMenu(); }}>
          <IoEllipsisHorizontal size={18} />
        </button>
      )}
    </div>
  );
}

function SortableSongRow({ song, imgVersion }: { song: Song; imgVersion: number }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: song.id });
  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    position: 'relative',
    zIndex: isDragging ? 2 : undefined,
  };
  return (
    <div ref={setNodeRef} style={style} className={`pl-song-row ${isDragging ? 'dragging' : ''}`}>
      <span className="drag-handle" {...attributes} {...listeners}>
        <IoReorderThree size={22} />
      </span>
      <CoverImage coverUrl={song.cover_url} songId={song.id} size={44} imgVersion={imgVersion} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="pl-song-title ellipsis">{song.title}</div>
        <div className="pl-song-artist ellipsis">{song.is_blank ? 'No audio' : (song.artist || 'Unknown')}</div>
      </div>
    </div>
  );
}

export default function PlaylistScreen({ id }: { id: string }) {
  const { back } = useNav();
  const {
    songs, playlists, online, imgVersion, refreshPlaylists, loadPlaylist, renamePlaylist, downloadSongs, removeDownloads,
  } = useData();
  const { playSong, addToQueue, currentSong, playing } = usePlayer();
  const activeState: PlayingIndicatorState = playing ? 'playing' : 'paused';
  const [playlist, setPlaylist] = useState<PlaylistDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [showAddSongs, setShowAddSongs] = useState(false);
  const [addSearch, setAddSearch] = useState('');
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [scrolledHeader, setScrolledHeader] = useState(false);
  const modalBodyRef = useRef<HTMLDivElement | null>(null);
  const findWrapRef = useRef<HTMLDivElement | null>(null);
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const initializedScrollRef = useRef(false);
  const FIND_BAR_H = 52;
  const [editingName, setEditingName] = useState(false);
  const [nameValue, setNameValue] = useState('');
  const [menuSong, setMenuSong] = useState<Song | null>(null);
  const [playlistSong, setPlaylistSong] = useState<Song | null>(null);
  const [editSong, setEditSong] = useState<Song | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);
  const [showPlaylistPicker, setShowPlaylistPicker] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const multiSelect = useMultiSelect();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 0, tolerance: 4 } }),
  );

  const isWrapped = !!playlist?.is_wrapped;
  const plSongs: Song[] = playlist?.songs || [];
  const topCoverSong = plSongs.find(s => s.cover_url) || plSongs[0];
  const topCoverKey = imageKeyFor(topCoverSong?.cover_url, topCoverSong?.id);
  const [heroBgUri] = useCachedImage(topCoverKey, topCoverSong?.cover_url, imgVersion, true);
  const otherPlaylists = useMemo(
    () => playlists.filter(p => p.id !== id && !isPlaybackPlaylist(p.name)),
    [playlists, id],
  );
  const playlistSongIdList = useMemo(() => plSongs.map(s => s.id), [plSongs]);

  const fetchPlaylist = useCallback(async () => {
    const data = await loadPlaylist(id);
    if (data) {
      setPlaylist(data);
      setNameValue(data.name);
      if (online) refreshPlaylists();
    }
    setLoading(false);
  }, [id, loadPlaylist, online, refreshPlaylists]);

  useEffect(() => {
    initializedScrollRef.current = false;
    fetchPlaylist();
  }, [fetchPlaylist]);

  // Live-refresh the open playlist whenever a background sync picks up server changes.
  useEffect(() => {
    const onSynced = () => {
      if (editingName || editMode) return;
      fetchPlaylist();
    };
    window.addEventListener('spectrum-synced', onSynced);
    return () => window.removeEventListener('spectrum-synced', onSynced);
  }, [fetchPlaylist, editingName, editMode]);

  // Start scrolled just past the 52px search bar so it sits hidden behind the pinned
  // top bar with zero gap above the cover, and reveals/hides smoothly with native scroll.
  useLayoutEffect(() => {
    if (loading || !playlist || initializedScrollRef.current) return;
    const el = modalBodyRef.current;
    if (!el) return;
    const hideFindBar = () => {
      el.scrollTop = FIND_BAR_H;
      if (findWrapRef.current) {
        findWrapRef.current.style.opacity = '0';
        findWrapRef.current.style.pointerEvents = 'none';
      }
    };
    hideFindBar();
    const raf = requestAnimationFrame(hideFindBar);
    initializedScrollRef.current = true;
    return () => cancelAnimationFrame(raf);
  }, [loading, playlist]);

  useEffect(() => {
    const el = modalBodyRef.current;
    if (!el) return;
    const onScroll = () => {
      const st = el.scrollTop;
      setScrolledHeader(st > 260);
      const wrap = findWrapRef.current;
      if (!wrap) return;
      const ratio = Math.max(0, Math.min(1, 1 - st / FIND_BAR_H));
      wrap.style.opacity = String(ratio);
      wrap.style.pointerEvents = ratio > 0.25 ? 'auto' : 'none';
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [loading]);

  const requireOnline = () => {
    if (online) return true;
    alert('Connect to the server to edit playlists.');
    return false;
  };

  const handleRemoveSong = async (songId: string) => {
    if (!requireOnline()) return;
    await removeSongFromPlaylist(id, songId).catch(() => {});
    fetchPlaylist();
    refreshPlaylists();
  };

  const handleAddSong = async (songId: string) => {
    if (!requireOnline()) return;
    await addSongToPlaylist(id, songId).catch(() => {});
    fetchPlaylist();
    refreshPlaylists();
  };

  const handleMoveSong = async (fromIdx: number, toIdx: number) => {
    if (!playlist || toIdx < 0 || toIdx >= plSongs.length) return;
    setMenuSong(null);
    if (!requireOnline()) return;
    const newOrder = arrayMove(plSongs, fromIdx, toIdx);
    setPlaylist({ ...playlist, songs: newOrder });
    await reorderPlaylistSongs(id, newOrder.map(s => s.id)).catch(() => {});
    fetchPlaylist();
  };

  const onDragEnd = (e: DragEndEvent) => {
    if (!playlist || !e.over || e.active.id === e.over.id) return;
    const from = playlistSongIdList.indexOf(String(e.active.id));
    const to = playlistSongIdList.indexOf(String(e.over.id));
    if (from < 0 || to < 0) return;
    const newOrder = arrayMove(plSongs, from, to);
    setPlaylist({ ...playlist, songs: newOrder });
    reorderPlaylistSongs(id, newOrder.map(s => s.id)).catch(() => {});
  };

  /** Library entries carry the local `downloaded` flag; playlist payloads may not. */
  const resolveSongs = (ids: string[]) => ids
    .map(sid => songs.find(s => s.id === sid) || plSongs.find(s => s.id === sid))
    .filter((s): s is Song => !!s);

  const handleBatchAction = async (action: SelectionAction) => {
    const ids = Array.from(multiSelect.selectedIds);
    if (ids.length === 0) return;

    if (action === 'addToPlaylist') {
      if (requireOnline()) setShowPlaylistPicker(true);
      return;
    }

    setBatchBusy(true);
    try {
      if (action === 'removeFromPlaylist') {
        if (!requireOnline()) return;
        for (const songId of ids) {
          await removeSongFromPlaylist(id, songId).catch(() => {});
        }
        fetchPlaylist();
        refreshPlaylists();
      } else if (action === 'download') {
        if (!requireOnline()) return;
        const { failed } = await downloadSongs(resolveSongs(ids).filter(s => !s.downloaded));
        if (failed) alert(`${failed} download${failed !== 1 ? 's' : ''} failed.`);
      } else if (action === 'deleteLocal') {
        await removeDownloads(resolveSongs(ids).filter(s => s.downloaded));
      }
      multiSelect.exitSelectionMode();
    } catch {
      alert('Some operations failed.');
    } finally {
      setBatchBusy(false);
    }
  };

  const handleBatchAddToOtherPlaylist = async (targetPlaylistId: string) => {
    const ids = Array.from(multiSelect.selectedIds);
    setBatchBusy(true);
    try {
      for (const songId of ids) {
        await addSongToPlaylist(targetPlaylistId, songId).catch(() => {});
      }
      multiSelect.exitSelectionMode();
      refreshPlaylists();
    } finally {
      setBatchBusy(false);
      setShowPlaylistPicker(false);
    }
  };

  const handleRename = async () => {
    const name = nameValue.trim();
    setEditingName(false);
    if (!name || !playlist || name === playlist.name) {
      if (playlist) setNameValue(playlist.name);
      return;
    }
    setPlaylist({ ...playlist, name });
    const finalName = await renamePlaylist(id, name);
    if (finalName && finalName !== name) {
      setPlaylist(prev => (prev ? { ...prev, name: finalName } : prev));
      setNameValue(finalName);
    }
    if (online) refreshPlaylists();
  };

  const handleDelete = () => {
    if (!requireOnline()) return;
    setConfirmDelete(true);
  };

  const confirmDeletePlaylist = async () => {
    setDeleting(true);
    try {
      await deletePlaylist(id).catch(() => {});
      refreshPlaylists();
      setConfirmDelete(false);
      back();
    } finally {
      setDeleting(false);
    }
  };

  const handlePlayAll = () => {
    const playable = plSongs.filter(s => !s.is_blank);
    if (playable.length === 0) return;
    playSong(playable[0], playable, { type: 'playlist', id });
  };

  const totalDuration = plSongs.reduce((acc, s) => acc + (s.duration || 0), 0);
  const uniqueCovers = useMemo(() => {
    const seen = new Set<string>();
    const out: { coverUrl: string; songId: string }[] = [];
    for (const s of plSongs) {
      if (!s.cover_url) continue;
      const key = s.cover_path || s.cover_url;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ coverUrl: s.cover_url, songId: s.id });
      if (out.length === 4) break;
    }
    return out;
  }, [plSongs]);
  const filteredSongs = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    if (!q) return plSongs;
    return plSongs.filter(s =>
      s.title.toLowerCase().includes(q) ||
      (s.artist || '').toLowerCase().includes(q) ||
      (s.album || '').toLowerCase().includes(q),
    );
  }, [plSongs, findQuery]);

  const availableSongs = useMemo(() => {
    const inPlaylist = new Set(playlistSongIdList);
    const q = addSearch.toLowerCase();
    return songs.filter(s =>
      !inPlaylist.has(s.id) &&
      (s.title.toLowerCase().includes(q) || (s.artist || '').toLowerCase().includes(q)),
    );
  }, [songs, playlistSongIdList, addSearch]);

  const backBtn = (
    <div className="header-bar">
      <button className="icon-btn" onClick={back} aria-label="Back"><IoChevronBack size={24} /></button>
    </div>
  );

  if (loading || !playlist) {
    return (
      <div className="modal-body" style={{ paddingTop: 'var(--safe-top)' }}>
        {backBtn}
        <div className="muted center" style={{ marginTop: 40 }}>
          {loading ? 'Loading...' : 'Playlist not available offline'}
        </div>
      </div>
    );
  }

  return (
    <>
      <div className={`pl-top-bar ${scrolledHeader ? 'scrolled' : ''}`}>
        <button className="icon-btn" onClick={back} aria-label="Back"><IoChevronBack size={24} /></button>
        <div className="pl-top-bar__title ellipsis">{playlist.name}</div>
      </div>
      <div className="modal-body" ref={modalBodyRef}>
        <div className="pl-scroll-inner">
        <div className="pl-hero-gradient">
          {isWrapped ? (
            <>
              <div className="pl-hero-bg" style={{ backgroundImage: getWrappedPalette(extractWrappedYear(playlist.name)).bg }} />
              <div className="pl-hero-scrim" />
            </>
          ) : heroBgUri && (
            <>
              <div className="pl-hero-bg" style={{ backgroundImage: `url(${heroBgUri})` }} />
              <div className="pl-hero-scrim" />
            </>
          )}
          <div className="pl-find-wrap" ref={findWrapRef}>
            <button
              type="button"
              className="pl-find-bar"
              onClick={() => {
                setFindOpen(true);
                setTimeout(() => findInputRef.current?.focus(), 0);
              }}
            >
              <IoSearch size={19} color="#ffffff" />
              <span className="pl-find-placeholder">Find in playlist</span>
            </button>
          </div>
          <div className="pl-hero">
            <div className="pl-cover-wrap">
              <PlaylistCover
                covers={uniqueCovers}
                fallbackCoverUrl={plSongs[0]?.cover_url}
                size={200}
                imgVersion={imgVersion}
                playlistName={playlist.name}
              />
            </div>
            {!isWrapped && editingName ? (
              <input className="pl-name-input" value={nameValue} autoFocus
                onChange={e => setNameValue(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                onBlur={handleRename} />
            ) : (
              <div className="pl-name" onClick={isWrapped ? undefined : () => setEditingName(true)}>{playlist.name}</div>
            )}
            <div className="pl-stats">{plSongs.length} songs {'\u00B7'} {fmtDuration(totalDuration)}</div>
          </div>
        </div>

        <div className="controls-row">
          <div className="controls-left">
            {!isWrapped && (
              <>
                <button className={`pl-action-pill ${showAddSongs ? 'active' : ''}`} onClick={() => setShowAddSongs(!showAddSongs)}>
                  <IoAdd size={18} />
                  <span>Add</span>
                </button>
                <button className={`pl-action-pill ${editMode ? 'active' : ''}`} onClick={() => setEditMode(!editMode)}>
                  {editMode ? <IoCheckmarkCircle size={16} /> : <IoPencilOutline size={16} />}
                  <span>{editMode ? 'Done' : 'Edit'}</span>
                </button>
                <button className={`pl-action-pill ${editingName ? 'active' : ''}`} onClick={() => setEditingName(true)}>
                  <IoCreateOutline size={16} />
                  <span>Name</span>
                </button>
                <button
                  className={`pl-action-pill ${multiSelect.selectionMode ? 'active' : ''}`}
                  onClick={() => {
                    if (multiSelect.selectionMode) {
                      multiSelect.exitSelectionMode();
                    } else {
                      setEditMode(false);
                      multiSelect.enterSelectionMode();
                    }
                  }}
                >
                  <IoCheckmarkCircleOutline size={16} />
                  <span>Select</span>
                </button>
                <button className="pl-action-pill danger" onClick={handleDelete}>
                  <IoTrashOutline size={16} />
                  <span>Delete</span>
                </button>
              </>
            )}
          </div>
          <button className="fab-play" onClick={handlePlayAll} disabled={!plSongs.length} aria-label="Play">
            <IoPlay size={28} />
          </button>
        </div>

        {!isWrapped && showAddSongs && (
          <div className="add-section">
            <div className="search-bar" style={{ margin: '0 0 var(--sp-md)' }}>
              <IoSearch size={16} color={Colors.textMuted} />
              <input placeholder="Search songs to add..." value={addSearch} onChange={e => setAddSearch(e.target.value)} />
            </div>
            {availableSongs.slice(0, 15).map(song => (
              <div key={song.id} className="add-item">
                <CoverImage coverUrl={song.cover_url} songId={song.id} size={36} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="ellipsis" style={{ fontSize: 'var(--fs-sm)', fontWeight: 600 }}>{song.title}</div>
                  <div className="ellipsis" style={{ fontSize: 11, color: Colors.textMuted }}>{song.artist || 'Unknown'}</div>
                </div>
                <button className="add-btn" onClick={() => handleAddSong(song.id)} aria-label="Add"><IoAdd size={20} /></button>
              </div>
            ))}
            {availableSongs.length === 0 && <div className="muted" style={{ padding: 'var(--sp-md)' }}>No songs to add</div>}
          </div>
        )}

        {editMode && !isWrapped && (
          <div className="edit-banner">
            <IoReorderThree size={20} />
            <span>Drag to reorder songs</span>
            <button className="edit-done" onClick={() => setEditMode(false)}>Done</button>
          </div>
        )}

        <div className="song-list">
          {editMode && !isWrapped ? (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext items={playlistSongIdList} strategy={verticalListSortingStrategy}>
                {plSongs.map(song => <SortableSongRow key={song.id} song={song} imgVersion={imgVersion} />)}
              </SortableContext>
            </DndContext>
          ) : (
            plSongs.map((song) => (
              <PlaylistSongRow key={song.id} song={song} imgVersion={imgVersion}
                selectMode={multiSelect.selectionMode}
                selected={multiSelect.isSelected(song.id)}
                isWrapped={isWrapped}
                playingState={currentSong?.id === song.id ? activeState : null}
                onPress={multiSelect.selectionMode
                  ? () => multiSelect.toggleSelection(song.id)
                  : () => playSong(song, plSongs, { type: 'playlist', id })}
                onLongPress={!isWrapped && !multiSelect.selectionMode ? () => multiSelect.enterSelectionMode(song.id) : undefined}
                onMenu={() => setMenuSong(song)} />
            ))
          )}
          {plSongs.length === 0 && <div className="muted center" style={{ marginTop: 20 }}>No songs in this playlist</div>}
        </div>
        </div>
      </div>

      {findOpen && (
        <div className="pl-search-overlay">
          <div className="pl-search-header">
            <div className="pl-search-input-wrap">
              <IoSearch size={18} color="rgba(255,255,255,0.85)" />
              <input
                ref={findInputRef}
                autoFocus
                placeholder="Find in playlist"
                value={findQuery}
                onChange={e => setFindQuery(e.target.value)}
              />
              {findQuery && (
                <button
                  type="button"
                  className="pl-find-clear"
                  onClick={() => { setFindQuery(''); findInputRef.current?.focus(); }}
                  aria-label="Clear search"
                >
                  <IoCloseCircle size={18} />
                </button>
              )}
            </div>
            <button
              type="button"
              className="pl-search-cancel"
              onClick={() => { setFindOpen(false); setFindQuery(''); }}
            >
              Cancel
            </button>
          </div>
          <div className="pl-search-results">
            {filteredSongs.map(song => (
              <PlaylistSongRow
                key={song.id}
                song={song}
                imgVersion={imgVersion}
                selectMode={false}
                selected={false}
                isWrapped={isWrapped}
                playingState={currentSong?.id === song.id ? activeState : null}
                onPress={() => playSong(song, plSongs, { type: 'playlist', id })}
                onMenu={() => setMenuSong(song)}
              />
            ))}
            {plSongs.length === 0 && <div className="muted center" style={{ marginTop: 24 }}>No songs in this playlist</div>}
            {plSongs.length > 0 && filteredSongs.length === 0 && (
              <div className="muted center" style={{ marginTop: 24 }}>No matching songs</div>
            )}
          </div>
        </div>
      )}

      {multiSelect.selectionMode && !isWrapped && (
        <SelectionBar
          selectedCount={multiSelect.selectedCount}
          totalCount={playlistSongIdList.length}
          actions={['removeFromPlaylist', 'addToPlaylist', 'download', 'deleteLocal']}
          onAction={handleBatchAction}
          onSelectAll={() => multiSelect.selectAll(playlistSongIdList)}
          onDeselectAll={() => multiSelect.clearSelection()}
          onClose={() => multiSelect.exitSelectionMode()}
          busy={batchBusy}
        />
      )}

      <Sheet open={showPlaylistPicker} onClose={() => setShowPlaylistPicker(false)}
        title={`Add ${multiSelect.selectedCount} song${multiSelect.selectedCount !== 1 ? 's' : ''} to...`}>
        {otherPlaylists.map(p => (
          <SheetItem key={p.id} icon={<IoMusicalNotes size={20} color={Colors.accent} />} label={p.name}
            onClick={() => handleBatchAddToOtherPlaylist(p.id)} disabled={batchBusy} />
        ))}
        {otherPlaylists.length === 0 && <div className="muted" style={{ padding: 'var(--sp-md)' }}>No other playlists</div>}
        <SheetDivider />
        <SheetItem label="Cancel" color={Colors.textMuted} onClick={() => setShowPlaylistPicker(false)} />
      </Sheet>

      <Sheet open={!!menuSong && !multiSelect.selectionMode} onClose={() => setMenuSong(null)} title={menuSong?.title}>
        <SheetItem icon={<IoPlay size={20} />} label="Play Now" onClick={() => {
          if (menuSong) { playSong(menuSong, plSongs, { type: 'playlist', id }); setMenuSong(null); }
        }} />
        <SheetItem icon={<IoList size={20} />} label="Add to Queue" onClick={() => {
          if (menuSong) { addToQueue(menuSong); setMenuSong(null); }
        }} />
        <SheetItem icon={<IoMusicalNotes size={20} />} label="Add to Playlist" onClick={() => {
          const s = menuSong;
          setMenuSong(null);
          if (s) setPlaylistSong(s);
        }} />
        {online && (
          <SheetItem icon={<IoCreateOutline size={20} />} label="Edit Song Info" onClick={() => {
            const s = menuSong;
            setMenuSong(null);
            if (s) setEditSong(s);
          }} />
        )}
        {menuSong && !menuSong.is_blank && (
          menuSong.downloaded ? (
            <SheetItem icon={<IoTrashOutline size={20} />} label="Delete Local Download" color={Colors.danger} onClick={() => {
              const s = menuSong;
              setMenuSong(null);
              removeDownloads([s]);
            }} />
          ) : (
            <SheetItem icon={<IoDownload size={20} />} label="Download" onClick={() => {
              const s = menuSong;
              setMenuSong(null);
              downloadSongs([s]);
            }} />
          )
        )}
        <SheetDivider />
        <SheetItem icon={<IoTrashOutline size={20} />} label="Remove from Playlist" color={Colors.danger} onClick={() => {
          const s = menuSong;
          setMenuSong(null);
          if (s) handleRemoveSong(s.id);
        }} />
        <SheetDivider />
        <SheetItem label="Cancel" color={Colors.textMuted} onClick={() => setMenuSong(null)} />
      </Sheet>

      <AddToPlaylistOverlay
        song={playlistSong}
        onClose={() => setPlaylistSong(null)}
        onChanged={fetchPlaylist}
      />
      <EditSongSheet
        song={editSong}
        onClose={() => setEditSong(null)}
        onSaved={fetchPlaylist}
      />

      <Sheet open={confirmDelete} onClose={() => !deleting && setConfirmDelete(false)} title={`Delete "${playlist?.name}"?`}>
        <div style={{ color: Colors.textMuted, fontSize: 14, textAlign: 'center', marginBottom: 18 }}>
          This playlist will be permanently deleted. Your songs will stay in your library.
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            type="button"
            className="btn-soft"
            style={{ flex: 1, justifyContent: 'center', padding: '12px 16px', borderRadius: 999 }}
            disabled={deleting}
            onClick={() => setConfirmDelete(false)}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={confirmDeletePlaylist}
            style={{
              flex: 1,
              background: Colors.danger,
              color: '#fff',
              border: 'none',
              borderRadius: 999,
              padding: '12px 16px',
              fontSize: 15,
              fontWeight: 700,
              cursor: 'pointer',
              opacity: deleting ? 0.6 : 1,
            }}
          >
            {deleting ? 'Deleting...' : 'Delete'}
          </button>
        </div>
      </Sheet>
    </>
  );
}
