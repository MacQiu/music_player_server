import { useEffect, useState } from 'react';
import Sheet from './Sheet';
import { useData } from '../contexts/DataContext';
import { updateSong } from '../api/client';
import { Colors } from '../constants/theme';
import type { Song } from '../types';

interface Props {
  song: Song | null;
  onClose: () => void;
  onSaved?: () => void;
}

export default function EditSongSheet({ song, onClose, onSaved }: Props) {
  const { online, refreshSongs, refreshArtists, refreshPlaylists } = useData();
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [album, setAlbum] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!song) return;
    setTitle(song.title || '');
    setArtist(song.artist || '');
    setAlbum(song.album || '');
  }, [song?.id]);

  const handleSave = async () => {
    if (!song) return;
    if (!online) {
      alert('Connect to the server to edit song info.');
      return;
    }
    if (!title.trim()) return;
    setSaving(true);
    try {
      await updateSong(song.id, {
        title: title.trim(),
        artist: artist.trim(),
        album: album.trim(),
      });
      await Promise.all([refreshSongs(), refreshArtists(), refreshPlaylists()]);
      onSaved?.();
      onClose();
    } catch (err: any) {
      alert(err?.message || 'Failed to update song');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet open={!!song} onClose={() => !saving && onClose()} title="Edit Song Info">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div>
          <label className="label">Title</label>
          <input className="input round" value={title} onChange={e => setTitle(e.target.value)} />
        </div>
        <div>
          <label className="label">Artist</label>
          <input className="input round" value={artist} onChange={e => setArtist(e.target.value)} placeholder="Artist name" />
        </div>
        <div>
          <label className="label">Album</label>
          <input className="input round" value={album} onChange={e => setAlbum(e.target.value)} placeholder="Album name" />
        </div>
        <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
          <button
            type="button"
            className="btn-soft"
            style={{ flex: 1, justifyContent: 'center', padding: '12px 16px', borderRadius: 999 }}
            disabled={saving}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!title.trim() || saving}
            onClick={handleSave}
            style={{
              flex: 1,
              background: Colors.accent,
              color: '#000',
              border: 'none',
              borderRadius: 999,
              padding: '12px 16px',
              fontSize: 15,
              fontWeight: 700,
              cursor: 'pointer',
              opacity: !title.trim() || saving ? 0.5 : 1,
            }}
          >
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
    </Sheet>
  );
}
