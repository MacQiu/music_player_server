import { useState, useRef, useMemo } from 'react';
import {
  uploadSong,
  importSongFromUrl,
  previewUrlImport,
  createBlankSong,
  deleteCoverFile,
} from '../api/client';

export default function UploadModal({ onClose, onUploaded, songs = [] }) {
  const [mode, setMode] = useState('file'); // 'file' | 'url' | 'placeholder'
  const [file, setFile] = useState(null);
  const [url, setUrl] = useState('');
  const [fetchingPreview, setFetchingPreview] = useState(false);
  const [cover, setCover] = useState(null);
  const [coverPreview, setCoverPreview] = useState(null);
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [album, setAlbum] = useState('');
  const [status, setStatus] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [showExisting, setShowExisting] = useState(false);
  const coverRef = useRef(null);

  const existingCovers = useMemo(() => {
    const seen = new Set();
    return songs.filter(s => {
      if (!s.cover_url) return false;
      const key = `${s.artist || ''}::${s.album || ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [songs]);

  const handleCoverChange = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    setCover(f);
    setCoverPreview(URL.createObjectURL(f));
    setShowExisting(false);
  };

  const handlePickExisting = async (song) => {
    try {
      const res = await fetch(`/api${song.cover_url}`);
      const blob = await res.blob();
      const ext = blob.type.split('/')[1] || 'jpg';
      const picked = new File([blob], `cover.${ext}`, { type: blob.type });
      setCover(picked);
      setCoverPreview(URL.createObjectURL(blob));
      setShowExisting(false);
    } catch { /* ignore */ }
  };

  const handleDeleteCover = async (e, song) => {
    e.stopPropagation();
    const coverPath = song.cover_url;
    const filename = coverPath.split('/').pop();
    if (!filename) return;
    if (!window.confirm('Delete this cover from the library? All songs using it will lose their cover.')) return;
    try {
      await deleteCoverFile(filename);
      onUploaded();
    } catch { /* ignore */ }
  };

  const handleFetchPreview = async () => {
    const cleaned = url.trim();
    if (!cleaned) {
      setStatus({ ok: false, msg: 'Paste a link first' });
      return;
    }
    setFetchingPreview(true);
    setStatus({ ok: true, msg: 'Fetching link info...' });
    try {
      const meta = await previewUrlImport(cleaned);
      if (meta.title && !title.trim()) setTitle(meta.title);
      if (meta.artist && !artist.trim()) setArtist(meta.artist);
      if (meta.album && !album.trim()) setAlbum(meta.album);
      if (meta.thumbnail_url && !cover) setCoverPreview(meta.thumbnail_url);
      setStatus({ ok: true, msg: `Found "${meta.title || 'audio'}"` });
    } catch (err) {
      setStatus({ ok: false, msg: err.message });
    } finally {
      setFetchingPreview(false);
    }
  };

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
    if (mode === 'placeholder' && !title.trim()) {
      setStatus({ ok: false, msg: 'A placeholder needs a title' });
      return;
    }
    setUploading(true);
    const workingMsg =
      mode === 'placeholder'
        ? 'Saving placeholder...'
        : mode === 'url'
          ? 'Downloading & converting audio...'
          : 'Uploading...';
    setStatus({ ok: true, msg: workingMsg });
    try {
      let data;
      if (mode === 'placeholder') {
        data = await createBlankSong({ title, artist, album }, cover);
      } else if (mode === 'url') {
        data = await importSongFromUrl(url.trim(), { title, artist, album }, cover);
      } else {
        data = await uploadSong(file, { title, artist, album }, cover);
      }
      setStatus({ ok: true, msg: `${mode === 'url' ? 'Imported' : 'Uploaded'} "${data.title}"` });
      setFile(null);
      setUrl('');
      setCover(null);
      setCoverPreview(null);
      setTitle('');
      setArtist('');
      setAlbum('');
      e.target.reset();
      onUploaded();
    } catch (err) {
      setStatus({ ok: false, msg: err.message });
    } finally {
      setUploading(false);
    }
  };

  const headerTitle =
    mode === 'placeholder'
      ? 'Add Placeholder'
      : mode === 'url'
        ? 'Import from Link'
        : 'Upload Song';

  const submitLabel = uploading
    ? (mode === 'url' ? 'Importing...' : 'Saving...')
    : (mode === 'placeholder' ? 'Add Placeholder' : mode === 'url' ? 'Import' : 'Upload');

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal__header">
          <h3>{headerTitle}</h3>
          <button className="modal__close" onClick={onClose}>&times;</button>
        </div>
        <form onSubmit={handleSubmit} className="modal__body">
          <div className="upload-modal__modes" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'file'}
              className={`upload-modal__mode-btn${mode === 'file' ? ' is-active' : ''}`}
              onClick={() => { setMode('file'); setStatus(null); }}
              disabled={uploading}
            >
              Audio File
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'url'}
              className={`upload-modal__mode-btn${mode === 'url' ? ' is-active' : ''}`}
              onClick={() => { setMode('url'); setStatus(null); }}
              disabled={uploading}
            >
              From Link
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'placeholder'}
              className={`upload-modal__mode-btn${mode === 'placeholder' ? ' is-active' : ''}`}
              onClick={() => { setMode('placeholder'); setStatus(null); }}
              disabled={uploading}
            >
              Placeholder
            </button>
          </div>
          <div className="upload-modal__row">
            <div className="upload-modal__cover-col">
              <div className="upload-modal__cover" onClick={() => coverRef.current?.click()}>
                {coverPreview ? (
                  <img src={coverPreview} alt="Cover preview" />
                ) : (
                  <div className="upload-modal__cover-placeholder">
                    <svg viewBox="0 0 24 24" width="32" height="32" fill="currentColor" opacity=".4">
                      <path d="M21 19V5a2 2 0 00-2-2H5a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z"/>
                    </svg>
                    <span>Cover</span>
                  </div>
                )}
                <input
                  ref={coverRef}
                  type="file"
                  accept="image/*"
                  onChange={handleCoverChange}
                  style={{ display: 'none' }}
                />
              </div>
              {existingCovers.length > 0 && (
                <button type="button" className="upload-modal__pick-link"
                  onClick={() => setShowExisting(v => !v)}>
                  {showExisting ? 'Hide Library' : 'Show Library'}
                </button>
              )}
            </div>
            <div className="upload-modal__fields">
              {mode === 'file' && (
                <input type="file" accept=".mp3,.wav" onChange={(e) => setFile(e.target.files[0])} />
              )}
              {mode === 'url' && (
                <div className="upload-modal__url-row">
                  <input
                    type="url"
                    placeholder="Paste link (YouTube, SoundCloud, ...)"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    disabled={uploading || fetchingPreview}
                  />
                  <button
                    type="button"
                    className="upload-modal__fetch-btn"
                    onClick={handleFetchPreview}
                    disabled={uploading || fetchingPreview || !url.trim()}
                  >
                    {fetchingPreview ? '...' : 'Fetch'}
                  </button>
                </div>
              )}
              <input placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
              <input placeholder="Artist" value={artist} onChange={(e) => setArtist(e.target.value)} />
              <input placeholder="Album" value={album} onChange={(e) => setAlbum(e.target.value)} />
            </div>
          </div>
          {showExisting && (
            <div className="upload-modal__existing">
              {existingCovers.map(s => (
                <div key={s.id} className="upload-modal__existing-wrap">
                  <button type="button" className="upload-modal__existing-thumb"
                    onClick={() => handlePickExisting(s)} title={`${s.title} — ${s.artist || 'Unknown'}`}>
                    <img src={`/api${s.cover_url}`} alt="" />
                  </button>
                  <button type="button" className="upload-modal__cover-del"
                    onClick={(e) => handleDeleteCover(e, s)} title="Delete cover">
                    &times;
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="modal__footer">
            <button type="submit" className="btn btn--primary" disabled={uploading || fetchingPreview}>
              {submitLabel}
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
