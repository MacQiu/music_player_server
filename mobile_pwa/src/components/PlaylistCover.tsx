import React from 'react';
import CoverImage from './CoverImage';
import PlayingOverlay, { type PlayingIndicatorState } from './PlayingOverlay';
import WrappedCover, { extractWrappedYear } from './WrappedCover';

export interface CoverSlot {
  coverUrl?: string | null;
  songId?: string;
}

interface Props {
  covers?: CoverSlot[];
  fallbackCoverUrl?: string | null;
  cacheKey?: string;
  size?: number;
  imgVersion?: number;
  playingState?: PlayingIndicatorState;
  placeholder?: React.ReactNode;
  playlistName?: string;
}

/**
 * Spotify-style playlist cover: renders a custom year cover for Wrapped playlists,
 * a 2x2 grid when 4 unique song covers are available, otherwise a single CoverImage.
 */
export default function PlaylistCover({
  covers = [],
  fallbackCoverUrl,
  cacheKey,
  size = 48,
  imgVersion = 0,
  playingState,
  placeholder = '\u266A',
  playlistName,
}: Props) {
  const wrappedYear = extractWrappedYear(playlistName);
  if (wrappedYear) {
    return <WrappedCover year={wrappedYear} size={size} playingState={playingState} />;
  }
  const valid = covers.filter(c => c.coverUrl);
  if (valid.length >= 4) {
    const half = size / 2;
    return (
      <div
        className="pl-collage"
        style={{ width: size, height: size, borderRadius: size >= 150 ? 'var(--radius-md)' : 'var(--radius-sm)' }}
      >
        {valid.slice(0, 4).map((slot, i) => (
          <CoverImage
            key={`${slot.songId || slot.coverUrl}-${i}`}
            coverUrl={slot.coverUrl}
            songId={slot.songId}
            size={half}
            imgVersion={imgVersion}
            style={{ borderRadius: 0 }}
          />
        ))}
        {playingState && <PlayingOverlay state={playingState} large={size >= 100} />}
      </div>
    );
  }

  const first = valid[0];
  return (
    <CoverImage
      coverUrl={first?.coverUrl || fallbackCoverUrl}
      songId={first?.songId}
      cacheKey={first?.songId ? undefined : cacheKey}
      size={size}
      imgVersion={imgVersion}
      playingState={playingState}
      placeholder={placeholder}
    />
  );
}
