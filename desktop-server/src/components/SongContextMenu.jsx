import { useEffect, useRef, useState } from 'react';

const WRAPPED_RE = /^Your \d{4} Playback$/;

export default function SongContextMenu({
  menu, onClose, onPlay, onAddToQueue, onRemoveFromQueue,
  inQueue, onSetCover, onAddAudio, onRemoveAudio, onEditSong, playlists = [], onAddToPlaylist,
  devMode = false,
}) {
  const menuRef = useRef(null);
  const [subOpen, setSubOpen] = useState(false);

  useEffect(() => {
    setSubOpen(false);
    if (!menu) return;
    const onPointerDown = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        onClose();
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const targetPlaylists = devMode
    ? playlists
    : playlists.filter((p) => !WRAPPED_RE.test(p.name));

  const openLeft = typeof window !== 'undefined' && menu.x + 380 > window.innerWidth;

  return (
    <div
      ref={menuRef}
      className="context-menu"
      style={{ top: menu.y, left: menu.x }}
      onClick={(e) => e.stopPropagation()}
    >
      {!!menu.song.is_blank && (
        <button onClick={() => { const s = menu.song; onClose(); onAddAudio(s); }}>Add Audio</button>
      )}
      <button onClick={() => { onPlay(menu.song); onClose(); }}>Play</button>
      <button onClick={() => { onAddToQueue(menu.song); onClose(); }}>Add to Queue</button>
      {inQueue && (
        <button onClick={() => onRemoveFromQueue(menu.song.id)}>Remove from Queue</button>
      )}
      <button onClick={() => onSetCover(menu.song.id)}>Set Cover</button>
      {devMode && (
        <>
          {onEditSong && (
            <button onClick={() => { const s = menu.song; onClose(); onEditSong(s); }}>Edit Info</button>
          )}
          {!menu.song.is_blank && (
            <>
              <button onClick={() => { const s = menu.song; onClose(); onAddAudio(s); }}>Replace Audio</button>
              {onRemoveAudio && (
                <button onClick={() => { const s = menu.song; onClose(); onRemoveAudio(s); }}>Remove Audio</button>
              )}
            </>
          )}
        </>
      )}
      {targetPlaylists.length > 0 && (
        <>
          <div className="context-menu__divider" />
          <div
            className="context-menu__submenu-wrap"
            onMouseEnter={() => setSubOpen(true)}
            onMouseLeave={() => setSubOpen(false)}
          >
            <button
              className="context-menu__submenu-trigger"
              onClick={() => setSubOpen((v) => !v)}
            >
              <span>Add to Playlist</span>
              <span className="context-menu__arrow">▸</span>
            </button>
            {subOpen && (
              <div className={`context-menu context-menu__submenu ${openLeft ? 'context-menu__submenu--left' : ''}`}>
                {targetPlaylists.map((p) => (
                  <button key={p.id} onClick={() => onAddToPlaylist(p.id, menu.song.id)}>
                    {p.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
