import { createElement, useState } from 'react';
import { removeSongAudio } from '../api/client';
import AttachAudioModal from './AttachAudioModal';

export function useAttachAudio(onChanged) {
  const [targetSong, setTargetSong] = useState(null);

  const openPicker = (songOrId) => {
    if (!songOrId) return;
    setTargetSong(typeof songOrId === 'string' ? { id: songOrId } : songOrId);
  };

  const removeAudio = async (song) => {
    if (!song?.id) return;
    if (!window.confirm(`Remove audio from "${song.title}"? The track will become a blank placeholder.`)) return;
    try {
      await removeSongAudio(song.id);
      await onChanged?.();
    } catch (err) {
      alert(`Could not remove audio: ${err.message}`);
    }
  };

  const input = targetSong
    ? createElement(AttachAudioModal, {
        song: targetSong,
        onClose: () => setTargetSong(null),
        onAttached: onChanged,
      })
    : null;

  return { openPicker, removeAudio, input };
}
