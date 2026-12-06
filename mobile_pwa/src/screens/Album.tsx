import { useMemo, useState } from 'react';
import {
  IoChevronBack, IoPlay, IoEllipsisHorizontal, IoList, IoMusicalNotes,
  IoCreateOutline, IoDownload, IoTrashOutline,
} from 'react-icons/io5';
import CoverImage from '../components/CoverImage';
import MarqueeText from '../components/MarqueeText';
import Sheet, { SheetItem, SheetDivider } from '../components/Sheet';
import AddToPlaylistOverlay from '../components/AddToPlaylistOverlay';
import EditSongSheet from '../components/EditSongSheet';
import { useData } from '../contexts/DataContext';
import { usePlayer } from '../contexts/PlayerContext';
import { useNav } from '../navigation/Navigator';
import { fmtClock, fmtDuration } from '../utils/format';
import { Colors } from '../constants/theme';
import type { Song } from '../types';

export default function AlbumScreen({ artistName, albumName }: { artistName: string; albumName: string }) {
  const { songs, imgVersion, online, downloadSongs, removeDownloads } = useData();
  const { playSong, addToQueue, currentSong, playing } = usePlayer();
  const activeState = playing ? 'playing' as const : 'paused' as const;
  const { back } = useNav();

  const [menuSong, setMenuSong] = useState<Song | null>(null);
  const [playlistSong, setPlaylistSong] = useState<Song | null>(null);
  const [editSong, setEditSong] = useState<Song | null>(null);

  const albumTracks = useMemo(() => {
    const filtered = (songs || []).filter(s => {
      if (s.artist !== artistName) return false;
      const alb = s.album || 'Singles';
      return alb === albumName || (albumName === 'Singles' && !s.album);
    });
    return filtered.sort((a, b) => {
      const oa = a.album_track_order ?? Number.MAX_SAFE_INTEGER;
      const ob = b.album_track_order ?? Number.MAX_SAFE_INTEGER;
      return oa - ob;
    });
  }, [songs, artistName, albumName]);

  const coverSong = albumTracks.find(s => s.cover_url) || albumTracks[0];
  const totalDuration = useMemo(
    () => albumTracks.reduce((acc, s) => acc + (s.duration || 0), 0),
    [albumTracks],
  );
  const undownloaded = useMemo(
    () => albumTracks.filter(s => !s.is_blank && !s.downloaded),
    [albumTracks],
  );

  const handlePlayAll = () => {
    const playable = albumTracks.filter(s => !s.is_blank);
    if (playable.length === 0) return;
    playSong(playable[0], albumTracks, { type: 'album', artist: artistName, album: albumName });
  };

  return (
    <div className="modal-body">
      <div className="pl-hero-gradient">
        <div className="header-bar">
          <button className="icon-btn" onClick={back} aria-label="Back">
            <IoChevronBack size={26} />
          </button>
        </div>
        <div className="pl-hero">
          <div className="pl-cover-wrap">
            <CoverImage
              coverUrl={coverSong?.cover_url}
              songId={coverSong?.id}
              size={180}
              imgVersion={imgVersion}
            />
          </div>
          <div className="pl-name">{albumName}</div>
          <div className="pl-stats">
            {artistName} &middot; {albumTracks.length} song{albumTracks.length !== 1 ? 's' : ''} &middot; {fmtDuration(totalDuration)}
          </div>
        </div>
      </div>

      <div className="controls-row">
        <div className="controls-left">
          {online && undownloaded.length > 0 && (
            <button
              className="icon-btn"
              onClick={() => downloadSongs(undownloaded)}
              aria-label="Download album"
            >
              <IoDownload size={22} />
            </button>
          )}
        </div>
        <button className="fab-play" onClick={handlePlayAll} disabled={albumTracks.length === 0} aria-label="Play album">
          <IoPlay size={26} style={{ marginLeft: 2 }} />
        </button>
      </div>

      <div className="song-list">
        {albumTracks.map((song, idx) => (
          <div
            key={song.id}
            className="pl-song-row"
            onClick={() => !song.is_blank && playSong(song, albumTracks, { type: 'album', artist: artistName, album: albumName })}
            style={song.is_blank ? { opacity: 0.45 } : undefined}
          >
            <span className="track-num">{idx + 1}</span>
            <CoverImage coverUrl={song.cover_url} songId={song.id} size={44} imgVersion={imgVersion}
              playingState={currentSong?.id === song.id ? activeState : null} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <MarqueeText text={song.title} className="pl-song-title" />
              <div className="pl-song-artist ellipsis">
                {song.is_blank
                  ? 'No audio'
                  : (song.play_count ? `${song.play_count} plays` : (song.artist || 'Unknown'))}
              </div>
            </div>
            {!song.is_blank && !!song.duration && (
              <span className="song-duration">{fmtClock(song.duration)}</span>
            )}
            <button
              className="more-btn"
              aria-label="More"
              onClick={e => { e.stopPropagation(); setMenuSong(song); }}
            >
              <IoEllipsisHorizontal size={18} />
            </button>
          </div>
        ))}
        {albumTracks.length === 0 && (
          <div className="empty-center">No songs in this album</div>
        )}
      </div>

      <div style={{ height: 100 }} />

      <Sheet open={!!menuSong} onClose={() => setMenuSong(null)} title={menuSong?.title}>
        {menuSong && !menuSong.is_blank && (
          <SheetItem icon={<IoPlay size={20} />} label="Play Now" onClick={() => {
            playSong(menuSong, albumTracks, { type: 'album', artist: artistName, album: albumName });
            setMenuSong(null);
          }} />
        )}
        {menuSong && !menuSong.is_blank && (
          <SheetItem icon={<IoList size={20} />} label="Add to Queue" onClick={() => {
            addToQueue(menuSong);
            setMenuSong(null);
          }} />
        )}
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
              removeDownloads([menuSong]);
              setMenuSong(null);
            }} />
          ) : online ? (
            <SheetItem icon={<IoDownload size={20} />} label="Download" onClick={() => {
              downloadSongs([menuSong]);
              setMenuSong(null);
            }} />
          ) : null
        )}
        <SheetDivider />
        <SheetItem label="Cancel" color={Colors.textMuted} onClick={() => setMenuSong(null)} />
      </Sheet>

      <AddToPlaylistOverlay song={playlistSong} onClose={() => setPlaylistSong(null)} />
      <EditSongSheet song={editSong} onClose={() => setEditSong(null)} />
    </div>
  );
}
