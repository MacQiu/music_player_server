import { createElement, useRef } from 'react';
import { attachSongAudio, removeSongAudio } from '../api/client';

export function useAttachAudio(onChanged) {
  const inputRef = useRef(null);
  const songIdRef = useRef(null);

  const openPicker = (songId) => {
    songIdRef.current = songId;
    setTimeout(() => inputRef.current?.click(), 0);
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

  const onChange = async (e) => {
    const file = e.target.files?.[0];
    const songId = songIdRef.current;
    e.target.value = '';
    songIdRef.current = null;
    if (!file || !songId) return;
    try {
      await attachSongAudio(songId, file);
      await onChanged?.();
    } catch (err) {
      alert(`Could not update audio: ${err.message}`);
    }
  };

  const input = createElement('input', {
    type: 'file',
    ref: inputRef,
    accept: '.mp3,.wav,audio/mpeg,audio/wav',
    style: { display: 'none' },
    onChange,
  });

  return { openPicker, removeAudio, input };
}
