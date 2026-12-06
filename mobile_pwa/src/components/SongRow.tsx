import React from 'react';
import { IoCheckmark } from 'react-icons/io5';
import CoverImage from './CoverImage';
import type { PlayingIndicatorState } from './PlayingOverlay';
import MarqueeText from './MarqueeText';
import { usePress } from '../hooks/usePress';
import { fmtClock } from '../utils/format';
import type { Song } from '../types';

interface Props {
  song: Song;
  onPress: () => void;
  onLongPress?: () => void;
  rightElement?: React.ReactNode;
  imgVersion?: number;
  dimmed?: boolean;
  subtitle?: string;
  selectionMode?: boolean;
  selected?: boolean;
  onSelect?: () => void;
  playingState?: PlayingIndicatorState;
}

export default function SongRow({
  song, onPress, onLongPress, rightElement, imgVersion, dimmed, subtitle,
  selectionMode, selected, onSelect, playingState,
}: Props) {
  const press = usePress(selectionMode ? onSelect : onPress, selectionMode ? undefined : onLongPress);

  return (
    <div
      className={`song-row pressable ${dimmed ? 'dimmed' : ''} ${selectionMode && selected ? 'selected' : ''}`}
      {...press}
    >
      {selectionMode && (
        <div className={`check-circle ${selected ? 'checked' : ''}`}>
          {selected && <IoCheckmark size={16} color="#000" />}
        </div>
      )}
      <CoverImage coverUrl={song.cover_url} songId={song.id} size={52} imgVersion={imgVersion} playingState={playingState} />
      <div className="song-row-info">
        <MarqueeText text={song.title} className="song-row-title" />
        <div className="song-row-artist ellipsis">{song.artist || 'Unknown Artist'}</div>
        {subtitle && <div className="song-row-sub">{subtitle}</div>}
      </div>
      {!selectionMode && !song.is_blank && !!song.duration && (
        <span className="song-duration">{fmtClock(song.duration)}</span>
      )}
      {!selectionMode && rightElement && (
        <div onClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}>
          {rightElement}
        </div>
      )}
    </div>
  );
}
