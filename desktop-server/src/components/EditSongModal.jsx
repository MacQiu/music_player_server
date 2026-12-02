import { useState } from 'react';
import { updateSong } from '../api/client';

export default function EditSongModal({ song, artists = [], songs = [], onClose, onSaved }) {
  const [title, setTitle] = useState(song?.title || '');
  const [artist, setArtist] = useState(song?.artist || '');
  const [album, setAlbum] = useState(song?.album || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  if (!song) return null;

  const artistNames = Array.from(new Set(artists.map(a => a.name).filter(Boolean))).sort();
  const albumNames = Array.from(new Set(songs.map(s => s.album).filter(Boolean))).sort();

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Title is required');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await updateSong(song.id, {
        title: title.trim(),
        artist: artist.trim(),
        album: album.trim(),
      });
      onSaved?.();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 420 }}>
        <div className="modal__header">
          <h3>Edit Song Info</h3>
          <button className="modal__close" onClick={onClose}>&times;</button>
        </div>
        <form className="modal__body" onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', fontSize: '0.85rem' }}>
            <span className="muted">Title</span>
            <input className="input" value={title} onChange={e => setTitle(e.target.value)} required autoFocus />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', fontSize: '0.85rem' }}>
            <span className="muted">Artist</span>
            <input className="input" list="edit-artist-list" value={artist} onChange={e => setArtist(e.target.value)} placeholder="Artist name" />
            <datalist id="edit-artist-list">
              {artistNames.map(a => <option key={a} value={a} />)}
            </datalist>
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', fontSize: '0.85rem' }}>
            <span className="muted">Album</span>
            <input className="input" list="edit-album-list" value={album} onChange={e => setAlbum(e.target.value)} placeholder="Album name" />
            <datalist id="edit-album-list">
              {albumNames.map(al => <option key={al} value={al} />)}
            </datalist>
          </label>
          {error && <p className="msg msg--err">{error}</p>}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.4rem' }}>
            <button type="button" className="btn btn--ghost" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn" disabled={saving}>{saving ? 'Saving...' : 'Save'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
