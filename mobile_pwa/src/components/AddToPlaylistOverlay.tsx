import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { IoAddCircleOutline, IoCheckmarkCircle, IoMusicalNotes } from 'react-icons/io5';
import CoverImage from './CoverImage';
import { useData } from '../contexts/DataContext';
import { addSongToPlaylist, createPlaylist, removeSongFromPlaylist } from '../api/client';
import { Colors } from '../constants/theme';
import type { Playlist, Song } from '../types';

const WRAPPED_RE = /^Your \d{4} Playback$/;
const GREEN = '#1ed760';
const CLOSE_MS = 200;

// Module-level cache of playlistId -> Set<songId> so membership is instant even if /playlists hasn't returned song_ids yet.
const membershipCache = new Map<string, Set<string>>();

interface Props {
  song: Song | null;
  onClose: () => void;
  onChanged?: () => void;
}

export default function AddToPlaylistOverlay({ song, onClose, onChanged }: Props) {
  const { playlists, online, imgVersion, refreshPlaylists, loadPlaylist } = useData();
  const [renderedSong, setRenderedSong] = useState<Song | null>(song);
  const [closing, setClosing] = useState(false);
  const dismissedBySwipeRef = useRef(false);

  const [syncedSongId, setSyncedSongId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [initialIds, setInitialIds] = useState<Set<string>>(new Set());
  const touchedRef = useRef<Set<string>>(new Set());
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [saving, setSaving] = useState(false);

  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);

  const editablePlaylists = useMemo(
    () => playlists.filter(p => !WRAPPED_RE.test(p.name)),
    [playlists],
  );

  // Keep mounted briefly during slide-down close animation.
  useEffect(() => {
    if (song) {
      dismissedBySwipeRef.current = false;
      setRenderedSong(song);
      setClosing(false);
      return;
    }
    if (!renderedSong) return;
    if (dismissedBySwipeRef.current) {
      setRenderedSong(null);
      setClosing(false);
      return;
    }
    setClosing(true);
    const t = window.setTimeout(() => {
      setRenderedSong(null);
      setClosing(false);
    }, CLOSE_MS);
    return () => window.clearTimeout(t);
  }, [song, renderedSong]);

  const activeSong = song || renderedSong;

  // Synchronous seed so frame 1 already shows green checkmarks with zero '+' flash.
  const immediateSeed = useMemo(() => {
    const s = new Set<string>();
    if (!activeSong) return s;
    editablePlaylists.forEach(p => {
      if (Array.isArray(p.song_ids)) {
        membershipCache.set(p.id, new Set(p.song_ids));
        if (p.song_ids.includes(activeSong.id)) s.add(p.id);
      } else if (membershipCache.get(p.id)?.has(activeSong.id)) {
        s.add(p.id);
      }
    });
    return s;
  }, [activeSong?.id, editablePlaylists]);

  const effectiveSelected = activeSong && syncedSongId === activeSong.id ? selectedIds : immediateSeed;

  const hasUnknownMembership = useMemo(() => {
    if (!activeSong) return false;
    return editablePlaylists.some(p => !Array.isArray(p.song_ids) && !membershipCache.has(p.id));
  }, [activeSong?.id, editablePlaylists, syncedSongId]);

  // Sync membership from song_ids (and fall back to loadPlaylist for any cached playlist lacking song_ids).
  useEffect(() => {
    if (!song) return;
    let cancelled = false;
    touchedRef.current = new Set();
    setShowCreate(false);
    setNewName('');

    const applyMembership = (memberIds: Set<string>) => {
      if (cancelled) return;
      setSyncedSongId(song.id);
      setInitialIds(new Set(memberIds));
      setSelectedIds(prev => {
        const next = new Set(memberIds);
        touchedRef.current.forEach(pid => {
          if (prev.has(pid)) next.add(pid);
          else next.delete(pid);
        });
        return next;
      });
    };

    const seed = new Set<string>();
    const missingIds: string[] = [];
    editablePlaylists.forEach(p => {
      if (Array.isArray(p.song_ids)) {
        membershipCache.set(p.id, new Set(p.song_ids));
        if (p.song_ids.includes(song.id)) seed.add(p.id);
      } else {
        if (membershipCache.get(p.id)?.has(song.id)) seed.add(p.id);
        missingIds.push(p.id);
      }
    });
    applyMembership(seed);

    (async () => {
      if (online) {
        await refreshPlaylists().catch(() => {});
      }
      if (missingIds.length > 0 && !cancelled) {
        const resolved = new Set(seed);
        await Promise.all(missingIds.map(async pid => {
          const detail = await loadPlaylist(pid);
          if (detail?.songs) {
            const ids = new Set(detail.songs.map(s => s.id));
            membershipCache.set(pid, ids);
            if (ids.has(song.id)) resolved.add(pid);
            else resolved.delete(pid);
          }
        }));
        applyMembership(resolved);
      }
    })();

    return () => { cancelled = true; };
  }, [song?.id]);

  // Also pick up fresh song_ids when playlists finish refreshing while the overlay is open.
  useEffect(() => {
    if (!song) return;
    const hasAllSongIds = editablePlaylists.length > 0 && editablePlaylists.every(p => Array.isArray(p.song_ids));
    if (!hasAllSongIds) return;
    const memberIds = new Set<string>();
    editablePlaylists.forEach(p => {
      if (p.song_ids?.includes(song.id)) memberIds.add(p.id);
    });
    setSyncedSongId(song.id);
    setInitialIds(new Set(memberIds));
    setSelectedIds(prev => {
      const next = new Set(memberIds);
      touchedRef.current.forEach(pid => {
        if (prev.has(pid)) next.add(pid);
        else next.delete(pid);
      });
      return next;
    });
  }, [song?.id, editablePlaylists]);

  // Swipe down to close the overlay when scrolled to the top or dragging from the header.
  useEffect(() => {
    if (!activeSong || closing || showCreate) return;
    const el = sheetRef.current;
    if (!el) return;
    let startY = 0;
    let startX = 0;
    let tracking = false;
    let startedOnHeader = false;
    let pulled = 0;

    const atTop = () => !listRef.current || listRef.current.scrollTop <= 1;

    const onStart = (e: TouchEvent) => {
      const target = e.target as Element;
      if (target.closest('input, textarea')) return;
      startedOnHeader = !listRef.current || !listRef.current.contains(target);
      if (!startedOnHeader && !atTop()) return;
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      tracking = true;
      pulled = 0;
    };

    const onMove = (e: TouchEvent) => {
      if (!tracking) return;
      const dy = e.touches[0].clientY - startY;
      const dx = e.touches[0].clientX - startX;
      if (pulled === 0 && Math.abs(dx) > Math.abs(dy)) {
        tracking = false;
        return;
      }
      if (!startedOnHeader && !atTop()) {
        tracking = false;
        el.style.transform = '';
        return;
      }
      if (dy <= 0) {
        pulled = 0;
        el.style.transform = '';
        return;
      }
      pulled = dy;
      el.style.animation = 'none';
      el.style.transition = 'none';
      el.style.transform = `translateY(${dy}px)`;
      if (e.cancelable) e.preventDefault();
    };

    const onEnd = () => {
      if (!tracking) return;
      tracking = false;
      if (pulled > 90) {
        dismissedBySwipeRef.current = true;
        el.classList.add('dismissing');
        el.style.transition = 'transform .2s ease-in';
        el.style.transform = 'translateY(100%)';
        window.setTimeout(() => onClose(), 180);
      } else if (pulled > 0) {
        el.style.transition = 'transform .2s ease';
        el.style.transform = '';
      }
      pulled = 0;
    };

    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
  }, [activeSong, closing, showCreate, onClose]);

  if (!activeSong) return null;

  const togglePlaylist = (pid: string) => {
    touchedRef.current.add(pid);
    setSyncedSongId(activeSong.id);
    setSelectedIds(() => {
      const next = new Set(effectiveSelected);
      if (next.has(pid)) next.delete(pid);
      else next.add(pid);
      return next;
    });
  };

  const handleDone = async () => {
    if (!online) {
      alert('Connect to the server to update playlists.');
      return;
    }
    setSaving(true);
    try {
      const toAdd = [...effectiveSelected].filter(id => !initialIds.has(id));
      const toRemove = [...initialIds].filter(id => !effectiveSelected.has(id));
      for (const pid of toAdd) {
        await addSongToPlaylist(pid, activeSong.id);
        if (!membershipCache.has(pid)) membershipCache.set(pid, new Set());
        membershipCache.get(pid)!.add(activeSong.id);
      }
      for (const pid of toRemove) {
        await removeSongFromPlaylist(pid, activeSong.id);
        membershipCache.get(pid)?.delete(activeSong.id);
      }
      if (toAdd.length > 0 || toRemove.length > 0) {
        await refreshPlaylists();
        onChanged?.();
      }
      onClose();
    } catch (err: any) {
      alert(err?.message || 'Failed to update playlists');
    } finally {
      setSaving(false);
    }
  };

  const handleCreatePlaylist = async () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    if (!online) {
      alert('Connect to the server to create playlists.');
      return;
    }
    setCreating(true);
    try {
      const created = await createPlaylist(trimmed);
      await refreshPlaylists();
      if (created?.id) {
        touchedRef.current.add(created.id);
        setSelectedIds(prev => {
          const next = new Set(prev);
          next.add(created.id);
          return next;
        });
      }
      setNewName('');
      setShowCreate(false);
    } catch (err: any) {
      alert(err?.message || 'Could not create playlist');
    } finally {
      setCreating(false);
    }
  };

  const inList: Playlist[] = [];
  const notInList: Playlist[] = [];
  editablePlaylists.forEach(p => {
    if (effectiveSelected.has(p.id)) inList.push(p);
    else notInList.push(p);
  });

  const renderRow = (p: Playlist, checked: boolean) => (
    <button
      key={p.id}
      type="button"
      onClick={() => togglePlaylist(p.id)}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        width: '100%',
        padding: '10px 16px',
        background: 'transparent',
        border: 'none',
        color: '#fff',
        textAlign: 'left',
        cursor: 'pointer',
      }}
    >
      <CoverImage
        coverUrl={p.cover_url}
        size={48}
        imgVersion={imgVersion}
        placeholder={<IoMusicalNotes size={22} color={Colors.textMuted} />}
      />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="ellipsis" style={{ fontSize: 15, fontWeight: 600 }}>{p.name}</div>
        <div style={{ fontSize: 12, color: Colors.textMuted }}>
          {p.song_count} song{p.song_count !== 1 ? 's' : ''}
        </div>
      </div>
      {checked ? (
        <IoCheckmarkCircle size={26} color={GREEN} style={{ flexShrink: 0 }} />
      ) : hasUnknownMembership && !Array.isArray(p.song_ids) && !membershipCache.has(p.id) ? (
        <div style={{ width: 26, height: 26, flexShrink: 0 }} />
      ) : (
        <IoAddCircleOutline size={26} color={Colors.textMuted} style={{ flexShrink: 0 }} />
      )}
    </button>
  );

  const stopPointer = (e: React.SyntheticEvent) => e.stopPropagation();

  return createPortal(
    <div
      className={`sheet-backdrop ${closing ? 'closing' : ''}`}
      style={{ zIndex: 900, alignItems: 'flex-end' }}
      onClick={onClose}
      onPointerDown={stopPointer}
      onPointerMove={stopPointer}
      onPointerUp={stopPointer}
      onPointerCancel={stopPointer}
    >
      <div
        ref={sheetRef}
        className={`sheet-panel ${closing ? 'closing' : ''}`}
        onClick={e => e.stopPropagation()}
        style={{
          width: '100%',
          height: '90dvh',
          background: '#181818',
          borderTopLeftRadius: 18,
          borderTopRightRadius: 18,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          paddingBottom: 'calc(16px + var(--safe-bottom, 0px))',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'center', padding: '10px 0 4px' }}>
          <div style={{ width: 38, height: 4, borderRadius: 2, background: 'rgba(255,255,255,0.28)' }} />
        </div>

        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '6px 16px 12px',
        }}>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: '#fff', fontSize: 15, fontWeight: 500, cursor: 'pointer' }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleDone}
            disabled={saving}
            style={{ background: 'none', border: 'none', color: '#fff', fontSize: 15, fontWeight: 700, cursor: 'pointer', opacity: saving ? 0.5 : 1 }}
          >
            Done
          </button>
        </div>

        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '4px 16px 10px',
        }}>
          <span style={{ fontSize: 18, fontWeight: 700, color: '#fff' }}>Saved in</span>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            style={{ background: 'none', border: 'none', color: GREEN, fontSize: 14, fontWeight: 700, cursor: 'pointer' }}
          >
            New playlist
          </button>
        </div>

        <div ref={listRef} style={{ flex: 1, overflowY: 'auto' }}>
          {inList.map(p => renderRow(p, true))}
          {inList.length > 0 && notInList.length > 0 && (
            <div style={{ height: 1, background: 'rgba(255,255,255,0.08)', margin: '6px 16px' }} />
          )}
          {notInList.map(p => renderRow(p, false))}
          {editablePlaylists.length === 0 && (
            <div className="muted center" style={{ padding: 32 }}>
              No playlists yet. Tap &ldquo;New playlist&rdquo; to create one.
            </div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 12 }}>
          <button
            type="button"
            onClick={handleDone}
            disabled={saving}
            style={{
              background: GREEN,
              color: '#000',
              border: 'none',
              borderRadius: 999,
              padding: '12px 38px',
              fontSize: 15,
              fontWeight: 700,
              cursor: 'pointer',
              opacity: saving ? 0.6 : 1,
            }}
          >
            {saving ? 'Saving...' : 'Done'}
          </button>
        </div>
      </div>

      {showCreate && (
        <div
          onClick={() => setShowCreate(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 950,
            background: 'rgba(0,0,0,0.7)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 340,
              background: '#242424',
              borderRadius: 14,
              padding: 20,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            <div style={{ fontSize: 17, fontWeight: 700, color: '#fff', textAlign: 'center' }}>
              New playlist
            </div>
            <input
              className="input round"
              value={newName}
              onChange={e => setNewName(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') handleCreatePlaylist(); }}
              placeholder="Playlist name"
              autoFocus
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                className="btn-soft"
                onClick={() => { setShowCreate(false); setNewName(''); }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!newName.trim() || creating}
                onClick={handleCreatePlaylist}
                style={{
                  background: GREEN,
                  color: '#000',
                  border: 'none',
                  borderRadius: 999,
                  padding: '8px 20px',
                  fontSize: 14,
                  fontWeight: 700,
                  cursor: 'pointer',
                  opacity: !newName.trim() || creating ? 0.5 : 1,
                }}
              >
                {creating ? 'Creating...' : 'Create'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
