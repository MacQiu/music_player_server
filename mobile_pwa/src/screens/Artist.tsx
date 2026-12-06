import { useMemo, useState } from 'react';
import {
  IoChevronBack, IoPerson, IoPlay, IoEllipsisHorizontal,
  IoList, IoMusicalNotes, IoDownload, IoTrashOutline, IoCreateOutline,
} from 'react-icons/io5';
import CoverImage from '../components/CoverImage';
import Sheet, { SheetDivider, SheetItem } from '../components/Sheet';
import AddToPlaylistOverlay from '../components/AddToPlaylistOverlay';
import EditSongSheet from '../components/EditSongSheet';
import MarqueeText from '../components/MarqueeText';
import { useData } from '../contexts/DataContext';
import { usePlayer } from '../contexts/PlayerContext';
import { useNav } from '../navigation/Navigator';
import { uploadArtistImage, renameArtist, renameArtistAlbum } from '../api/client';
import { pickFile } from '../utils/pickFile';
import { fmtClock } from '../utils/format';
import { Colors } from '../constants/theme';
import type { Song } from '../types';

export default function ArtistScreen({ artistName }: { artistName: string }) {
  const { back, push } = useNav();
  const {
    songs, artists, online, imgVersion, refreshArtists, refreshSongs, bumpImgVersion,
    downloadSongs, removeDownloads,
  } = useData();
  const { playSong, addToQueue, currentSong, playing, playbackSource } = usePlayer();
  const activeState = playing ? 'playing' as const : 'paused' as const;
  const [uploading, setUploading] = useState(false);
  const [showAllTracks, setShowAllTracks] = useState(false);
  const [menuSong, setMenuSong] = useState<Song | null>(null);
  const [playlistSong, setPlaylistSong] = useState<Song | null>(null);
  const [editSong, setEditSong] = useState<Song | null>(null);
  const [renameTarget, setRenameTarget] = useState<{ kind: 'artist' } | { kind: 'album'; oldAlbum: string } | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renaming, setRenaming] = useState(false);

  const artist = artists.find(a => a.name === artistName);
  const artistSongs = useMemo(() => songs.filter(s => s.artist === artistName), [songs, artistName]);

  const albumGroups = useMemo(() => {
    const map = new Map<string, Song[]>();
    artistSongs.forEach(s => {
      const key = s.album || 'Singles';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(s);
    });
    const list = Array.from(map.entries()).map(([album, tracks]) => {
      const sorted = [...tracks].sort((a, b) => {
        const oa = a.album_track_order ?? Number.MAX_SAFE_INTEGER;
        const ob = b.album_track_order ?? Number.MAX_SAFE_INTEGER;
        return oa - ob;
      });
      return { album, tracks: sorted, cover: sorted[0] };
    });
    const savedOrder = artist?.album_order;
    if (Array.isArray(savedOrder) && savedOrder.length > 0) {
      const rank = new Map<string, number>();
      savedOrder.forEach((name, i) => {
        rank.set(name, i);
        if (name === 'Unknown Album' && !rank.has('Singles')) rank.set('Singles', i);
      });
      list.sort((a, b) => {
        const ra = rank.has(a.album) ? rank.get(a.album)! : Number.MAX_SAFE_INTEGER;
        const rb = rank.has(b.album) ? rank.get(b.album)! : Number.MAX_SAFE_INTEGER;
        return ra - rb;
      });
    }
    return list;
  }, [artistSongs, artist?.album_order]);

  const popularAll = useMemo(() => (
    [...artistSongs].sort((a, b) => (b.play_count || 0) - (a.play_count || 0))
  ), [artistSongs]);

  const popularTracks = useMemo(
    () => popularAll.slice(0, showAllTracks ? 20 : 5),
    [popularAll, showAllTracks],
  );

  const handleImageUpload = async () => {
    if (!online) return;
    const file = await pickFile('image/*');
    if (!file) return;
    setUploading(true);
    try {
      await uploadArtistImage(artistName, file);
      await refreshArtists();
      bumpImgVersion();
    } catch { }
    finally { setUploading(false); }
  };

  const handlePlayAll = () => {
    if (popularAll.length === 0) return;
    playSong(popularAll[0], popularAll, { type: 'artist', artist: artistName });
  };

  const submitRename = async () => {
    if (!renameTarget) return;
    if (!online) {
      alert('Connect to the server to rename.');
      return;
    }
    const trimmed = renameValue.trim();
    if (renameTarget.kind === 'artist' && (!trimmed || trimmed === artistName)) {
      setRenameTarget(null);
      return;
    }
    setRenaming(true);
    try {
      if (renameTarget.kind === 'artist') {
        await renameArtist(artistName, trimmed);
        await Promise.all([refreshSongs(), refreshArtists()]);
        setRenameTarget(null);
        back();
        window.setTimeout(() => push({ name: 'artist', artist: trimmed }), 280);
      } else {
        await renameArtistAlbum(artistName, renameTarget.oldAlbum, trimmed);
        await Promise.all([refreshSongs(), refreshArtists()]);
        setRenameTarget(null);
      }
    } catch (err: any) {
      alert(err?.message || 'Rename failed');
    } finally {
      setRenaming(false);
    }
  };

  return (
    <div className="modal-body">
      <div className="artist-hero" onClick={handleImageUpload}>
        {artist?.image_url ? (
          <CoverImage coverUrl={artist.image_url} size="100%" imgVersion={imgVersion}
            className="artist-hero-img" style={{ borderRadius: 0 }}
            placeholder={<IoPerson size={80} />} />
        ) : (
          <div className="artist-hero-placeholder"><IoPerson size={80} /></div>
        )}
        <div className="artist-hero-overlay" />
        <div className="artist-hero-content">
          <button className="artist-back" aria-label="Back" onClick={e => { e.stopPropagation(); back(); }}>
            <IoChevronBack size={24} />
          </button>
          <div className="artist-hero-bottom">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div className="artist-name">{artistName}</div>
              {online && (
                <button
                  className="icon-btn"
                  aria-label="Rename artist"
                  onClick={e => {
                    e.stopPropagation();
                    setRenameValue(artistName);
                    setRenameTarget({ kind: 'artist' });
                  }}
                  style={{ color: 'rgba(255,255,255,0.8)' }}
                >
                  <IoCreateOutline size={20} />
                </button>
              )}
            </div>
            <div className="artist-stat">{artistSongs.length} track{artistSongs.length !== 1 ? 's' : ''}</div>
          </div>
        </div>
        {uploading && <div className="upload-banner">Uploading image...</div>}
      </div>

      <div className="controls-row">
        <button className="fab-play" onClick={handlePlayAll} disabled={artistSongs.length === 0} aria-label="Play">
          <IoPlay size={28} />
        </button>
      </div>

      {popularTracks.length > 0 && (
        <div className="artist-section">
          <div className="artist-section-title">Popular</div>
          {popularTracks.map((song, idx) => (
            <div key={song.id} className="artist-song-row" onClick={() => playSong(song, popularAll, { type: 'artist', artist: artistName })}>
              <span className="track-num">{idx + 1}</span>
              <CoverImage coverUrl={song.cover_url} songId={song.id} size={44} imgVersion={imgVersion}
                playingState={currentSong?.id === song.id ? activeState : null} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <MarqueeText text={song.title} className="pl-song-title" />
                <div className="pl-song-artist ellipsis">
                  {song.play_count ? `${song.play_count} plays` : song.album || 'Unknown'}
                </div>
              </div>
              {!song.is_blank && !!song.duration && (
                <span className="song-duration">{fmtClock(song.duration)}</span>
              )}
              <button className="more-btn" aria-label="More"
                onClick={e => { e.stopPropagation(); setMenuSong(song); }}>
                <IoEllipsisHorizontal size={18} />
              </button>
            </div>
          ))}
          {artistSongs.length > 5 && (
            <button className="show-more" onClick={() => setShowAllTracks(!showAllTracks)}>
              {showAllTracks ? 'Show less' : `Show all ${artistSongs.length} tracks`}
            </button>
          )}
        </div>
      )}

      {albumGroups.length > 0 && (
        <div className="artist-section">
          <div className="artist-section-title">From this artist</div>
          <div className="album-row">
            {albumGroups.map(item => (
              <div key={item.album} className="album-card"
                onClick={() => push({ name: 'album', artist: artistName, album: item.album })}>
                <div className="album-cover">
                  <CoverImage
                    coverUrl={item.cover?.cover_url}
                    songId={item.cover?.id}
                    size={140}
                    imgVersion={imgVersion}
                    playingState={
                      currentSong && (
                        (playbackSource?.type === 'album' &&
                          playbackSource.artist === artistName &&
                          playbackSource.album === item.album) ||
                        (playbackSource?.type === 'artist' &&
                          playbackSource.artist === artistName &&
                          (currentSong.album || 'Singles') === item.album)
                      )
                        ? activeState
                        : null
                    }
                  />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <MarqueeText text={item.album} className="album-title" />
                  </div>
                  {online && (
                    <button
                      className="icon-btn"
                      aria-label="Rename album"
                      onClick={e => {
                        e.stopPropagation();
                        setRenameValue(item.album === 'Singles' ? '' : item.album);
                        setRenameTarget({ kind: 'album', oldAlbum: item.album });
                      }}
                      style={{ padding: 2, color: Colors.textMuted }}
                    >
                      <IoCreateOutline size={14} />
                    </button>
                  )}
                </div>
                <div className="album-sub">{item.tracks.length} songs</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <Sheet open={!!menuSong} onClose={() => setMenuSong(null)} title={menuSong?.title}>
        <SheetItem icon={<IoPlay size={20} />} label="Play Now" onClick={() => {
          if (menuSong) { playSong(menuSong, popularAll, { type: 'artist', artist: artistName }); setMenuSong(null); }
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
        <SheetItem label="Cancel" color={Colors.textMuted} onClick={() => setMenuSong(null)} />
      </Sheet>

      <AddToPlaylistOverlay song={playlistSong} onClose={() => setPlaylistSong(null)} />
      <EditSongSheet song={editSong} onClose={() => setEditSong(null)} />

      <Sheet
        open={!!renameTarget}
        onClose={() => !renaming && setRenameTarget(null)}
        title={renameTarget?.kind === 'artist' ? 'Rename Artist' : 'Rename Album'}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <input
            className="input round"
            value={renameValue}
            onChange={e => setRenameValue(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') submitRename(); }}
            placeholder={renameTarget?.kind === 'artist' ? 'Artist name' : 'Album name'}
            autoFocus
          />
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type="button"
              className="btn-soft"
              style={{ flex: 1, justifyContent: 'center', padding: '12px 16px', borderRadius: 999 }}
              disabled={renaming}
              onClick={() => setRenameTarget(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={renaming || (renameTarget?.kind === 'artist' && !renameValue.trim())}
              onClick={submitRename}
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
                opacity: renaming ? 0.6 : 1,
              }}
            >
              {renaming ? 'Saving...' : 'Save'}
            </button>
          </div>
        </div>
      </Sheet>
    </div>
  );
}
