import React, { useMemo, useState, useCallback } from 'react';
import CoverImage from '../components/CoverImage';
import PlaylistCover, { type CoverSlot } from '../components/PlaylistCover';
import WrappedCover from '../components/WrappedCover';
import type { PlayingIndicatorState } from '../components/PlayingOverlay';
import ScrollPage from '../components/ScrollPage';
import { useData } from '../contexts/DataContext';
import { usePlayer } from '../contexts/PlayerContext';
import { useNav } from '../navigation/Navigator';
import { createPlaylist } from '../api/client';
import { isPlaybackPlaylist, playbackYear } from '../utils/format';
import WrappedSyncBanner from '../components/WrappedSyncBanner';

function HorizontalCard({ title, coverUrl, songId, onPress, imgVersion, playingState }: any) {
  return (
    <div className="hcard" onClick={onPress}>
      <CoverImage coverUrl={coverUrl} songId={songId} size={56} imgVersion={imgVersion} playingState={playingState} />
      <div className="hcard-title ellipsis">{title}</div>
    </div>
  );
}

function SectionHeader({ title }: { title: string }) {
  return <div className="section-hdr"><h2>{title}</h2></div>;
}

interface CardProps {
  title: string;
  subtitle: string;
  coverUrl?: string | null;
  coverSlots?: CoverSlot[];
  songId?: string;
  cacheKey?: string;
  placeholder?: React.ReactNode;
  round?: boolean;
  onPress: () => void;
  imgVersion?: number;
  dashed?: boolean;
  playingState?: PlayingIndicatorState;
  wrappedName?: string;
}

const CARD_IMG_SIZE = 150 - 8 * 2;

function Card({ title, subtitle, coverUrl, coverSlots, songId, cacheKey, placeholder = '\u266A', round, onPress, imgVersion, dashed, playingState, wrappedName }: CardProps) {
  return (
    <div className={`card ${dashed ? 'dashed' : ''}`} onClick={onPress}>
      <div className="card-img" style={round ? { borderRadius: '50%' } : undefined}>
        {wrappedName ? (
          <WrappedCover name={wrappedName} size={CARD_IMG_SIZE} playingState={playingState} />
        ) : coverSlots && coverSlots.length >= 4 && !round ? (
          <PlaylistCover covers={coverSlots} fallbackCoverUrl={coverUrl} cacheKey={cacheKey}
            size={CARD_IMG_SIZE} imgVersion={imgVersion} playingState={playingState} placeholder={placeholder} />
        ) : (
          <CoverImage coverUrl={coverUrl} songId={songId} cacheKey={cacheKey} size={CARD_IMG_SIZE}
            round={round} placeholder={placeholder} imgVersion={imgVersion} playingState={playingState} />
        )}
      </div>
      <div className="card-title ellipsis">{title}</div>
      <div className="card-sub ellipsis">{subtitle}</div>
    </div>
  );
}

function CardRow({ children }: { children: React.ReactNode }) {
  return <div className="card-row">{children}</div>;
}

export default function HomeScreen() {
  const { songs, analytics, playlists, artists, imgVersion, refreshPlaylists, refreshAll, online } = useData();
  const { playSong, currentSong, playing, playbackSource } = usePlayer();
  const activeState: PlayingIndicatorState = playing ? 'playing' : 'paused';
  const { push } = useNav();
  const [showNewPlaylist, setShowNewPlaylist] = useState(false);
  const [newName, setNewName] = useState('');
  const [playlistLimit, setPlaylistLimit] = useState(4);
  const [artistLimit, setArtistLimit] = useState(4);
  const [wrappedLimit, setWrappedLimit] = useState(4);

  const onRefresh = useCallback(async () => { await refreshAll(); }, [refreshAll]);

  const safeSongs = songs || [];
  const songById = useMemo(() => new Map(safeSongs.map(s => [s.id, s])), [safeSongs]);

  const playlistCoverSlots = useCallback((p: any): CoverSlot[] => {
    if (Array.isArray(p.song_ids) && p.song_ids.length > 0) {
      const seen = new Set<string>();
      const out: CoverSlot[] = [];
      for (const sid of p.song_ids) {
        const s = songById.get(sid);
        if (!s?.cover_url) continue;
        const key = s.cover_path || s.cover_url;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ coverUrl: s.cover_url, songId: s.id });
        if (out.length === 4) break;
      }
      if (out.length > 0) return out;
    }
    if (Array.isArray(p.cover_urls) && p.cover_urls.length > 0) {
      return p.cover_urls.slice(0, 4).map((url: string) => ({ coverUrl: url }));
    }
    return [];
  }, [songById]);

  const topTracks = useMemo(() => {
    const top = analytics?.top_songs ?? [];
    return top.slice(0, 4).map((t: any) => {
      const song = safeSongs.find(s => s.id === t.id);
      return song || { ...t };
    });
  }, [analytics, safeSongs]);

  const derivedArtists = useMemo(() => {
    const list = artists && artists.length > 0
      ? [...artists]
      : (() => {
          const map: Record<string, any> = {};
          safeSongs.forEach(s => {
            const key = s.artist || 'Unknown';
            if (!map[key]) map[key] = { name: key, song_count: 0, image_url: null };
            map[key].song_count++;
          });
          return Object.values(map);
        })();
    return list.sort((a: any, b: any) => (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' }));
  }, [artists, safeSongs]);

  const recommendations = analytics?.recommendations ?? [];
  const userPlaylists = useMemo(() => (playlists || []).filter(p => !isPlaybackPlaylist(p.name)), [playlists]);
  const wrappedPlaylists = useMemo(
    () => (playlists || []).filter(p => isPlaybackPlaylist(p.name)).sort((a, b) => playbackYear(b.name) - playbackYear(a.name)),
    [playlists],
  );

  const handleCreate = async () => {
    const name = newName.trim();
    if (!name) return;
    if (!online) { alert('Connect to the server to create playlists.'); return; }
    try {
      await createPlaylist(name);
      setNewName('');
      setShowNewPlaylist(false);
      refreshPlaylists();
    } catch { }
  };

  const greeting = () => {
    const h = new Date().getHours();
    if (h < 12) return 'Good Morning';
    if (h < 18) return 'Good Afternoon';
    return 'Good Evening';
  };

  return (
    <ScrollPage onRefresh={onRefresh}>
      <div style={{ padding: '0 16px 16px' }}>
        <div className="greeting-gradient">
          <div className="greeting">{greeting()}</div>
        </div>
        <WrappedSyncBanner />

        {topTracks.length > 0 && (
          <div className="top-grid">
            {topTracks.slice(0, 4).map((s: any) => (
              <HorizontalCard key={s.id} title={s.title}
                coverUrl={s.cover_url} songId={s.id} imgVersion={imgVersion}
                playingState={currentSong?.id === s.id ? activeState : null}
                onPress={() => playSong(s, safeSongs, { type: 'home' })} />
            ))}
          </div>
        )}

        {topTracks.length === 0 && (
          <>
            <SectionHeader title="Recently Played" />
            <div className="muted">No plays yet</div>
          </>
        )}

        {recommendations.length > 0 && (
          <>
            <SectionHeader title="Recommended" />
            <CardRow>
              {recommendations.map((r: any) => {
                const full = safeSongs.find(x => x.id === r.id);
                return (
                  <Card key={r.id} title={r.title} subtitle={r.artist || 'Unknown'}
                    coverUrl={r.cover_url} songId={r.id} imgVersion={imgVersion} placeholder={'\u2605'}
                    playingState={currentSong?.id === r.id ? activeState : null}
                    onPress={() => { if (full) playSong(full, safeSongs, { type: 'home' }); }} />
                );
              })}
            </CardRow>
          </>
        )}

        <SectionHeader title="Playlists" />
        <CardRow>
          {userPlaylists.slice(0, playlistLimit).map(p => (
            <Card key={p.id} title={p.name}
              subtitle={`${p.song_count} song${p.song_count !== 1 ? 's' : ''}`}
              coverUrl={p.cover_url} coverSlots={playlistCoverSlots(p)} cacheKey={`playlist_${p.id}`} imgVersion={imgVersion}
              playingState={currentSong && playbackSource?.type === 'playlist' && playbackSource.id === p.id ? activeState : null}
              onPress={() => push({ name: 'playlist', id: p.id })} />
          ))}
          {userPlaylists.length > playlistLimit && (
            <Card title="Show More" subtitle={`${userPlaylists.length - playlistLimit} more`}
              placeholder="•••" dashed onPress={() => setPlaylistLimit(n => n + 5)} />
          )}
          <Card title="New Playlist" subtitle="" placeholder="+"
            dashed onPress={() => setShowNewPlaylist(true)} />
        </CardRow>
        {showNewPlaylist && (
          <div className="inline-form">
            <input className="input" placeholder="Playlist name" value={newName}
              onChange={e => setNewName(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') handleCreate(); }} autoFocus />
            <button className="btn-primary" onClick={handleCreate}>Create</button>
            <button className="btn-ghost" onClick={() => setShowNewPlaylist(false)}>Cancel</button>
          </div>
        )}

        {derivedArtists.length > 0 && (
          <>
            <SectionHeader title="Artists" />
            <CardRow>
              {derivedArtists.slice(0, artistLimit).map((a: any) => (
                <Card key={a.name} title={a.name}
                  subtitle={`${a.song_count} song${a.song_count !== 1 ? 's' : ''}`}
                  coverUrl={a.image_url} cacheKey={`artist_${a.name}`} round placeholder={'\uD83C\uDFA4'}
                  imgVersion={imgVersion}
                  onPress={() => push({ name: 'artist', artist: a.name })} />
              ))}
              {derivedArtists.length > artistLimit && (
                <Card title="Show More" subtitle={`${derivedArtists.length - artistLimit} more`}
                  round placeholder="•••" dashed onPress={() => setArtistLimit(n => n + 5)} />
              )}
            </CardRow>
          </>
        )}

        {wrappedPlaylists.length > 0 && (
          <>
            <SectionHeader title="Wrapped" />
            <CardRow>
              {wrappedPlaylists.slice(0, wrappedLimit).map(p => (
                <Card key={p.id} title={p.name}
                  subtitle={`${p.song_count} song${p.song_count !== 1 ? 's' : ''}`}
                  wrappedName={p.name}
                  playingState={currentSong && playbackSource?.type === 'playlist' && playbackSource.id === p.id ? activeState : null}
                  onPress={() => push({ name: 'playlist', id: p.id })} />
              ))}
              {wrappedPlaylists.length > wrappedLimit && (
                <Card title="Show More" subtitle={`${wrappedPlaylists.length - wrappedLimit} more`}
                  placeholder="•••" dashed onPress={() => setWrappedLimit(n => n + 5)} />
              )}
            </CardRow>
          </>
        )}

        <div style={{ height: 100 }} />
      </div>
    </ScrollPage>
  );
}
