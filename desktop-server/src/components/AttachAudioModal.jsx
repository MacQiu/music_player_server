import { useState } from 'react';
import { attachSongAudio, attachSongAudioFromUrl } from '../api/client';

export default function AttachAudioModal({ song, onClose, onAttached }) {
  const [mode, setMode] = useState('file'); // 'file' | 'url'
  const [file, setFile] = useState(null);
  const [url, setUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState(null);

  if (!song) return null;

  const isBlank = !!song.is_blank;
  const headerTitle = isBlank ? 'Add Audio' : 'Replace Audio';
  const subtitle = song.title
    ? (song.artist ? `${song.title} — ${song.artist}` : song.title)
    : null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (mode === 'file' && !file) {
      setStatus({ ok: false, msg: 'Select an audio file first' });
      return;
    }
    if (mode === 'url' && !url.trim()) {
      setStatus({ ok: false, msg: 'Paste a link first' });
      return;
    }

    setSaving(true);
    setStatus({
      ok: true,
      msg: mode === 'url' ? 'Downloading & converting audio...' : 'Uploading audio...',
    });
    try {
      if (mode === 'url') {
        await attachSongAudioFromUrl(song.id, url.trim());
      } else {
        await attachSongAudio(song.id, file);
      }
      await onAttached?.();
      onClose();
    } catch (err) {
      setStatus({ ok: false, msg: err.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={() => !saving && onClose()}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal__header">
          <h3>{headerTitle}</h3>
          <button className="modal__close" onClick={onClose} disabled={saving}>&times;</button>
        </div>
        <form onSubmit={handleSubmit} className="modal__body">
          {subtitle && <p className="attach-modal__subtitle" title={subtitle}>{subtitle}</p>}
          <div className="upload-modal__modes" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'file'}
              className={`upload-modal__mode-btn${mode === 'file' ? ' is-active' : ''}`}
              onClick={() => { setMode('file'); setStatus(null); }}
              disabled={saving}
            >
              Audio File
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'url'}
              className={`upload-modal__mode-btn${mode === 'url' ? ' is-active' : ''}`}
              onClick={() => { setMode('url'); setStatus(null); }}
              disabled={saving}
            >
              From Link
            </button>
          </div>
          <div className="upload-modal__fields">
            {mode === 'file' ? (
              <input
                type="file"
                accept=".mp3,.wav,audio/mpeg,audio/wav"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                disabled={saving}
              />
            ) : (
              <input
                type="url"
                placeholder="Paste link (YouTube, SoundCloud, ...)"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                disabled={saving}
                autoFocus
              />
            )}
          </div>
          <div className="modal__footer">
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? (mode === 'url' ? 'Importing...' : 'Saving...') : headerTitle}
            </button>
          </div>
          {status && (
            <p className={status.ok ? 'msg msg--ok' : 'msg msg--err'}>{status.msg}</p>
          )}
        </form>
      </div>
    </div>
  );
}
