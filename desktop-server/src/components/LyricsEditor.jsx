import { useState, useEffect, useCallback, useRef } from 'react';
import {
  getLyricSets, getLyricSetText, createLyricSet,
  updateLyricSet, deleteLyricSet, reorderLyricSets, importLrclibLyrics,
  getLegend, saveLegend, getSetColors, saveSetColors,
} from '../api/client';
import { SINGER_COLORS, COLOR_NAMES } from '../constants/colors';

function stripColorTags(text) {
  return text.replace(/<[a-z ]+>(.*?)<\/[a-z ]+>/g, '$1');
}

function parseLrc(text) {
  const lines = text.split('\n');
  const result = [];
  for (const line of lines) {
    const m = line.match(/^\[(\d{2}):(\d{2})\.(\d{2,3})\]\s?(.*)/);
    if (m) {
      const mins = parseInt(m[1], 10);
      const secs = parseInt(m[2], 10);
      const ms = parseInt(m[3].padEnd(3, '0'), 10);
      result.push({ time: mins * 60 + secs + ms / 1000, text: stripColorTags(m[4]) });
    } else if (line.trim()) {
      result.push({ time: null, text: stripColorTags(line.trim()) });
    }
  }
  return result;
}

function fmtTs(seconds) {
  const m = Math.floor(seconds / 60).toString().padStart(2, '0');
  const s = Math.floor(seconds % 60).toString().padStart(2, '0');
  const ms = Math.floor((seconds % 1) * 100).toString().padStart(2, '0');
  return `${m}:${s}.${ms}`;
}

function parseTsInput(str) {
  const m = str.match(/^(\d{1,2}):(\d{2})\.(\d{2,3})$/);
  if (!m) return null;
  const mins = parseInt(m[1], 10);
  const secs = parseInt(m[2], 10);
  const ms = parseInt(m[3].padEnd(3, '0'), 10);
  if (secs >= 60) return null;
  return mins * 60 + secs + ms / 1000;
}

function buildDraftSegments(text, colorEntry) {
  if (!colorEntry) return [{ text, color: null }];
  if (typeof colorEntry === 'string') return [{ text, color: colorEntry }];
  if (!Array.isArray(colorEntry) || colorEntry.length === 0) return [{ text, color: null }];
  const segments = [];
  let lastEnd = 0;
  const sorted = [...colorEntry].sort((a, b) => a.s - b.s);
  for (const { s, e, c } of sorted) {
    if (s > lastEnd) segments.push({ text: text.slice(lastEnd, s), color: null });
    segments.push({ text: text.slice(s, Math.min(e, text.length)), color: c });
    lastEnd = Math.min(e, text.length);
  }
  if (lastEnd < text.length) segments.push({ text: text.slice(lastEnd), color: null });
  return segments;
}

function LegendNameRow({ color, name, index, count, onRename, onMove, onDelete }) {
  const [draft, setDraft] = useState(name);

  useEffect(() => { setDraft(name); }, [name]);

  const commit = () => {
    const trimmed = draft.trim();
    if (!trimmed) {
      setDraft(name);
      return;
    }
    if (trimmed !== name) onRename(color, trimmed);
  };

  return (
    <div className="lyrics-legend-editor__row">
      <span className="lyrics-legend__swatch" style={{ background: SINGER_COLORS[color] || color }} />
      <span className="lyrics-legend-editor__color">{color}</span>
      <input
        className="lyrics-legend-editor__name"
        value={draft}
        aria-label={`${color} singer name`}
        onChange={e => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      />
      <button className="btn btn--sm btn--ghost" type="button" title="Move up" disabled={index === 0} onClick={() => onMove(index, -1)}>↑</button>
      <button className="btn btn--sm btn--ghost" type="button" title="Move down" disabled={index === count - 1} onClick={() => onMove(index, 1)}>↓</button>
      <button className="btn btn--sm btn--ghost" type="button" onClick={() => onDelete(color)}>&times;</button>
    </div>
  );
}

export default function LyricsEditor({ song, audioRef, onClose, onSaved }) {
  const [sets, setSets] = useState([]);
  const [activeSetId, setActiveSetId] = useState(null);
  const [activeLabel, setActiveLabel] = useState('');
  const [lines, setLines] = useState([]);
  const [colorMap, setColorMap] = useState({});
  const [showTextEdit, setShowTextEdit] = useState(false);
  const [textInput, setTextInput] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncIdx, setSyncIdx] = useState(-1);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const savedTimerRef = useRef(null);
  const [editingTs, setEditingTs] = useState(-1);
  const [editTsValue, setEditTsValue] = useState('');
  const lineRefs = useRef([]);
  const tsInputRef = useRef(null);

  const [showNewSet, setShowNewSet] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newAutoSync, setNewAutoSync] = useState(true);
  const [newAutoSyncSourceId, setNewAutoSyncSourceId] = useState('');
  const [newLyricsText, setNewLyricsText] = useState('');
  const [showLrclibImport, setShowLrclibImport] = useState(false);
  const [lrclibUrl, setLrclibUrl] = useState('');
  const [lrclibLoading, setLrclibLoading] = useState(false);
  const [lrclibStatus, setLrclibStatus] = useState(null);
  const [dragSetIdx, setDragSetIdx] = useState(null);

  const [colorLineIdx, setColorLineIdx] = useState(-1);
  const [colorDraft, setColorDraft] = useState(undefined);
  const [colorFeedback, setColorFeedback] = useState(null);
  const [colorSaving, setColorSaving] = useState(false);
  const [selectedColor, setSelectedColor] = useState(null);

  const [showSyncFromSet, setShowSyncFromSet] = useState(false);
  const [syncFromSetId, setSyncFromSetId] = useState('');
  const [syncFromBusy, setSyncFromBusy] = useState(false);
  const [syncFromMsg, setSyncFromMsg] = useState(null);

  const [showLegendEditor, setShowLegendEditor] = useState(false);
  const [legend, setLegend] = useState({});
  const [legendNewColor, setLegendNewColor] = useState('');
  const [legendNewName, setLegendNewName] = useState('');

  const refreshSets = useCallback(() => {
    getLyricSets(song.id).then(data => {
      const s = data.sets || [];
      setSets(s);
      if (s.length > 0 && !activeSetId) {
        setActiveSetId(s[0].id);
        setActiveLabel(s[0].label);
      }
    }).catch(() => {});
    getLegend(song.id).then(setLegend).catch(() => setLegend({}));
  }, [song.id]);

  useEffect(() => { refreshSets(); }, [refreshSets]);

  useEffect(() => {
    if (!activeSetId) return;
    getLyricSetText(song.id, activeSetId)
      .then((data) => {
        const parsed = parseLrc(data.lyrics);
        setLines(parsed.length > 0 ? parsed : []);
        setTextInput(parsed.map(l => l.text).join('\n'));
      })
      .catch(() => { setLines([]); setTextInput(''); });
    getSetColors(song.id, activeSetId)
      .then(setColorMap)
      .catch(() => setColorMap({}));
    const found = sets.find(s => s.id === activeSetId);
    if (found) setActiveLabel(found.label);
  }, [activeSetId, song.id]);

  const applyTextEdit = () => {
    const newTexts = textInput.split('\n').filter(l => l.trim());
    if (newTexts.length === 0) return;
    setLines(prev => {
      return newTexts.map((text, i) => ({
        text,
        time: i < prev.length ? prev[i].time : null,
      }));
    });
    setShowTextEdit(false);
  };

  const clearTimestamp = (idx) => {
    setLines(prev => { const next = [...prev]; next[idx] = { ...next[idx], time: null }; return next; });
  };

  const startEditTs = (idx) => {
    setEditingTs(idx);
    setEditTsValue(lines[idx].time !== null ? fmtTs(lines[idx].time) : '');
    setTimeout(() => tsInputRef.current?.focus(), 0);
  };

  const commitEditTs = (idx) => {
    const parsed = parseTsInput(editTsValue.trim());
    if (parsed !== null) {
      setLines(prev => { const next = [...prev]; next[idx] = { ...next[idx], time: parsed }; return next; });
    }
    setEditingTs(-1);
  };

  const startSyncFrom = (startIdx) => {
    setSyncIdx(startIdx);
    setSyncing(true);
    const el = audioRef.current;
    if (el && el.paused) el.play().catch(() => {});
  };

  const handleStamp = useCallback(() => {
    if (!syncing || syncIdx < 0 || syncIdx >= lines.length) return;
    const el = audioRef.current;
    const t = el?.currentTime ?? 0;
    setLines(prev => { const next = [...prev]; next[syncIdx] = { ...next[syncIdx], time: t }; return next; });
    let nextIdx = -1;
    for (let i = syncIdx + 1; i < lines.length; i++) {
      if (lines[i].time === null) { nextIdx = i; break; }
    }
    if (nextIdx === -1) { setSyncing(false); setSyncIdx(-1); }
    else { setSyncIdx(nextIdx); }
  }, [syncing, syncIdx, lines, audioRef]);

  const stopSync = () => { setSyncing(false); setSyncIdx(-1); };

  useEffect(() => {
    if (!syncing) return;
    const handler = (e) => {
      if (e.code === 'Space' || e.key === ' ') { e.preventDefault(); handleStamp(); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [syncing, handleStamp]);

  useEffect(() => {
    if (syncing && syncIdx >= 0 && lineRefs.current[syncIdx]) {
      lineRefs.current[syncIdx].scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [syncIdx, syncing]);

  const buildLrc = () => {
    return lines.map(l => {
      if (l.time !== null && l.time !== undefined) return `[${fmtTs(l.time)}]${l.text}`;
      return l.text;
    }).join('\n');
  };

  useEffect(() => () => {
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
  }, []);

  const handleSave = async () => {
    if (!activeSetId) return;
    setSaving(true);
    setSavedNotice(false);
    try {
      await updateLyricSet(song.id, activeSetId, { lyrics: buildLrc(), label: activeLabel });
      await saveSetColors(song.id, activeSetId, colorMap);
      setSyncFromMsg(null);
      setSavedNotice(true);
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
      savedTimerRef.current = setTimeout(() => setSavedNotice(false), 2500);
    } catch { /* ignore */ }
    finally { setSaving(false); }
  };

  const handleCreateSet = async () => {
    const label = newLabel.trim() || 'Lyrics';
    const hasTimestamps = /^\[\d{2}:\d{2}\.\d{2,3}\]/m.test(newLyricsText);
    const sourceId = newAutoSyncSourceId || activeSetId || sets[0]?.id || null;
    const autoSyncFrom = newAutoSync && !hasTimestamps && sourceId ? sourceId : null;
    try {
      const result = await createLyricSet(song.id, label, newLyricsText, autoSyncFrom);
      setShowNewSet(false);
      setNewLabel('');
      setNewLyricsText('');
      setShowLrclibImport(false);
      setLrclibUrl('');
      setLrclibStatus(null);
      refreshSets();
      setActiveSetId(result.id);
    } catch { /* ignore */ }
  };

  const handleImportLrclib = async () => {
    const cleaned = lrclibUrl.trim();
    if (!cleaned) {
      setLrclibStatus({ ok: false, msg: 'Paste an LRCLIB link first' });
      return;
    }
    setLrclibLoading(true);
    setLrclibStatus({ ok: true, msg: 'Fetching lyrics from LRCLIB...' });
    try {
      const data = await importLrclibLyrics(cleaned);
      setNewLyricsText(data.lyrics || '');
      if (data.has_synced) {
        setNewAutoSync(false);
      }
      setLrclibStatus({
        ok: true,
        msg: data.has_synced
          ? `Imported synced lyrics (${data.track_name || 'LRCLIB'})`
          : `Imported plain lyrics (${data.track_name || 'LRCLIB'})`,
      });
    } catch (err) {
      setLrclibStatus({ ok: false, msg: err.message || 'Could not import lyrics' });
    } finally {
      setLrclibLoading(false);
    }
  };

  const handleReorderSets = async (fromIdx, toIdx) => {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= sets.length || toIdx >= sets.length) return;
    const next = [...sets];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    const reindexed = next.map((s, idx) => ({ ...s, position: idx }));
    setSets(reindexed);
    try {
      await reorderLyricSets(song.id, reindexed.map(s => s.id));
    } catch {
      refreshSets();
    }
  };

  const handleDeleteSet = async (setId) => {
    if (!confirm('Delete this lyric set?')) return;
    try {
      await deleteLyricSet(song.id, setId);
      if (activeSetId === setId) setActiveSetId(null);
      refreshSets();
    } catch { /* ignore */ }
  };

  const handleApplyTimestampsFromSet = async () => {
    const otherSets = sets.filter(s => s.id !== activeSetId);
    const srcId = syncFromSetId || otherSets[0]?.id;
    if (!srcId || lines.length === 0) return;
    setSyncFromBusy(true);
    setSyncFromMsg(null);
    try {
      const data = await getLyricSetText(song.id, srcId);
      const srcParsed = parseLrc(data.lyrics || '');
      const stampedCount = srcParsed.filter(l => l.time !== null).length;
      if (stampedCount === 0) {
        setSyncFromMsg({ ok: false, msg: 'Selected set has no timestamps to copy.' });
        return;
      }
      setLines(prev => prev.map((line, i) => ({
        ...line,
        time: i < srcParsed.length && srcParsed[i].time !== null ? srcParsed[i].time : line.time,
      })));
      const srcLabel = sets.find(s => s.id === srcId)?.label || 'selected set';
      setSyncFromMsg({ ok: true, msg: `Applied timestamps from "${srcLabel}" — click Save to keep.` });
    } catch (err) {
      setSyncFromMsg({ ok: false, msg: err.message || 'Could not load source set' });
    } finally {
      setSyncFromBusy(false);
    }
  };

  // Color assignment (edits local colorDraft until Save/Cancel)
  const openColorPicker = (lineIdx) => {
    if (colorLineIdx === lineIdx) {
      setColorLineIdx(-1);
      setColorDraft(undefined);
      setColorFeedback(null);
      return;
    }
    const existing = colorMap[String(lineIdx)];
    const cloned = Array.isArray(existing) ? existing.map(seg => ({ ...seg })) : existing;
    setColorDraft(cloned);
    setColorFeedback(null);
    setColorLineIdx(lineIdx);
  };

  const cancelColorPicker = () => {
    setColorLineIdx(-1);
    setColorDraft(undefined);
    setColorFeedback(null);
  };

  const saveColorPicker = async (lineIdx) => {
    const next = { ...colorMap };
    if (colorDraft === undefined || colorDraft === null || (Array.isArray(colorDraft) && colorDraft.length === 0)) {
      delete next[String(lineIdx)];
    } else {
      next[String(lineIdx)] = colorDraft;
    }
    setColorMap(next);
    if (activeSetId) {
      setColorSaving(true);
      try {
        await saveSetColors(song.id, activeSetId, next);
      } catch { /* ignore */ }
      finally { setColorSaving(false); }
    }
    setColorLineIdx(-1);
    setColorDraft(undefined);
    setColorFeedback(null);
  };

  const setWholeLineColor = (color) => {
    setColorDraft(color || undefined);
    setColorFeedback(color ? `Whole line → ${color}${legend[color] ? ` (${legend[color]})` : ''} (unsaved)` : 'Removed line color (unsaved)');
  };

  const setPartialColor = (lineIdx, start, end, color) => {
    const text = lines[lineIdx]?.text || '';
    const snippet = text.slice(start, end);
    setColorDraft(prev => {
      let segments = [];
      if (typeof prev === 'string') {
        segments = [{ s: 0, e: text.length, c: prev }];
      } else if (Array.isArray(prev)) {
        segments = [...prev];
      }
      const newSegments = [];
      for (const seg of segments) {
        if (seg.e <= start || seg.s >= end) {
          newSegments.push(seg);
        } else {
          if (seg.s < start) newSegments.push({ s: seg.s, e: start, c: seg.c });
          if (seg.e > end) newSegments.push({ s: end, e: seg.e, c: seg.c });
        }
      }
      if (color) {
        newSegments.push({ s: start, e: end, c: color });
      }
      newSegments.sort((a, b) => a.s - b.s);
      if (newSegments.length === 0) return undefined;
      if (newSegments.length === 1 && newSegments[0].s === 0 && newSegments[0].e >= text.length) {
        return newSegments[0].c;
      }
      return newSegments;
    });
    setColorFeedback(
      color
        ? `Applied ${color}${legend[color] ? ` (${legend[color]})` : ''} to "${snippet}" — click Save to keep`
        : `Cleared color on "${snippet}" — click Save to keep`
    );
  };

  const clearLineColors = () => {
    setColorDraft(undefined);
    setColorFeedback('Cleared all colors on this line — click Save to keep');
  };

  // Legend editor
  const handleAddLegendEntry = () => {
    if (!legendNewColor || !legendNewName.trim()) return;
    const updated = { ...legend, [legendNewColor]: legendNewName.trim() };
    setLegend(updated);
    saveLegend(song.id, updated).catch(() => {});
    setLegendNewColor('');
    setLegendNewName('');
  };

  const handleDeleteLegendEntry = (color) => {
    const updated = { ...legend };
    delete updated[color];
    setLegend(updated);
    saveLegend(song.id, updated).catch(() => {});
  };

  const handleRenameLegendEntry = (color, name) => {
    const updated = { ...legend, [color]: name };
    setLegend(updated);
    saveLegend(song.id, updated).catch(() => {});
  };

  const handleMoveLegendEntry = (index, direction) => {
    const entries = Object.entries(legend);
    const next = index + direction;
    if (next < 0 || next >= entries.length) return;
    const reordered = [...entries];
    [reordered[index], reordered[next]] = [reordered[next], reordered[index]];
    const updated = Object.fromEntries(reordered);
    setLegend(updated);
    saveLegend(song.id, updated).catch(() => {});
  };

  const firstUnstamped = lines.findIndex(l => l.time === null);
  const hasAnyTs = lines.some(l => l.time !== null);
  const usedLegendColors = new Set(Object.keys(legend));
  const availableColors = COLOR_NAMES.filter(c => !usedLegendColors.has(c));

  const getLineColorPreview = (lineIdx) => {
    const entry = colorLineIdx === lineIdx ? colorDraft : colorMap[String(lineIdx)];
    if (!entry) return null;
    if (typeof entry === 'string') return SINGER_COLORS[entry] || null;
    if (Array.isArray(entry) && entry.length > 0) return SINGER_COLORS[entry[0].c] || null;
    return null;
  };

  if (showNewSet) {
    const effectiveSyncSource = newAutoSyncSourceId || activeSetId || sets[0]?.id || '';
    return (
      <div className="lyrics-overlay">
        <div className="lyrics-overlay__header">
          <h3>New Lyric Set</h3>
          <button className="modal__close" onClick={() => setShowNewSet(false)}>&times;</button>
        </div>
        <div className="lyrics-overlay__body lyrics-editor" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
          <label style={{ marginBottom: '.3rem' }}>Label</label>
          <input value={newLabel} onChange={e => setNewLabel(e.target.value)} placeholder="e.g. Original, Romanized, Translated" style={{ marginBottom: '.6rem', padding: '.4rem .6rem', background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: '4px', color: 'var(--text)' }} />
          {sets.length > 0 && (
            <label style={{ marginBottom: '.6rem', display: 'flex', alignItems: 'center', gap: '.45rem', flexWrap: 'wrap' }}>
              <input type="checkbox" checked={newAutoSync} onChange={e => setNewAutoSync(e.target.checked)} />
              <span>Auto-sync timestamps from</span>
              <select
                value={effectiveSyncSource}
                onChange={e => setNewAutoSyncSourceId(e.target.value)}
                disabled={!newAutoSync}
                style={{ background: 'var(--surface2)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: '4px', padding: '.25rem .45rem' }}
              >
                {sets.map(s => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
            </label>
          )}
          {showLrclibImport && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '.35rem', marginBottom: '.65rem' }}>
              <div style={{ display: 'flex', gap: '.4rem' }}>
                <input
                  type="url"
                  value={lrclibUrl}
                  onChange={e => setLrclibUrl(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleImportLrclib(); } }}
                  placeholder="https://lrclib.net/tracks/23186228"
                  disabled={lrclibLoading}
                  autoFocus
                  style={{ flex: 1, padding: '.4rem .6rem', background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: '4px', color: 'var(--text)' }}
                />
                <button
                  type="button"
                  className="btn btn--sm btn--primary"
                  onClick={handleImportLrclib}
                  disabled={lrclibLoading || !lrclibUrl.trim()}
                >
                  {lrclibLoading ? 'Fetching...' : 'Fetch'}
                </button>
              </div>
              {lrclibStatus && (
                <p className={lrclibStatus.ok ? 'msg msg--ok' : 'msg msg--err'} style={{ margin: 0 }}>
                  {lrclibStatus.msg}
                </p>
              )}
            </div>
          )}
          <label style={{ marginBottom: '.3rem' }}>Lyrics (plain text or synced .lrc, one line per line)</label>
          <textarea
            className="lyrics-editor__textarea"
            value={newLyricsText}
            onChange={e => setNewLyricsText(e.target.value)}
            placeholder="Paste lyrics here or click Import Lyrics..."
            rows={12}
          />
          <div className="lyrics-editor__actions" style={{ marginTop: '.8rem' }}>
            <button className="btn btn--primary" onClick={handleCreateSet} disabled={!newLyricsText.trim()}>Create Set</button>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => { setShowLrclibImport(v => !v); setLrclibStatus(null); }}
            >
              Import Lyrics
            </button>
            <button className="btn btn--ghost" onClick={() => setShowNewSet(false)}>Close</button>
          </div>
        </div>
      </div>
    );
  }

  if (showLegendEditor) {
    return (
      <div className="lyrics-overlay">
        <div className="lyrics-overlay__header">
          <h3>Color Legend</h3>
          <button className="modal__close" onClick={() => setShowLegendEditor(false)}>&times;</button>
        </div>
        <div className="lyrics-overlay__body lyrics-editor" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
          {Object.entries(legend).map(([color, name], index, entries) => (
            <LegendNameRow
              key={color}
              color={color}
              name={name}
              index={index}
              count={entries.length}
              onRename={handleRenameLegendEntry}
              onMove={handleMoveLegendEntry}
              onDelete={handleDeleteLegendEntry}
            />
          ))}
          <div className="lyrics-legend-editor__add">
            <select value={legendNewColor} onChange={e => setLegendNewColor(e.target.value)} style={{ background: 'var(--surface2)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: '4px', padding: '.3rem' }}>
              <option value="">Pick color...</option>
              {availableColors.map(c => (
                <option key={c} value={c} style={{ color: SINGER_COLORS[c] }}>{c}</option>
              ))}
            </select>
            <input value={legendNewName} onChange={e => setLegendNewName(e.target.value)} placeholder="Singer name" style={{ flex: 1, padding: '.3rem .5rem', background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: '4px', color: 'var(--text)' }} />
            <button className="btn btn--sm btn--primary" onClick={handleAddLegendEntry} disabled={!legendNewColor || !legendNewName.trim()}>Add</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="lyrics-overlay">
      <div className="lyrics-overlay__header">
        <h3>{song.title} — Lyrics Editor</h3>
        <button className="modal__close" onClick={onClose}>&times;</button>
      </div>

      <div className="lyrics-editor__set-bar">
        {sets.map((s, idx) => (
          <button key={s.id}
            draggable={sets.length > 1}
            onDragStart={() => setDragSetIdx(idx)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (dragSetIdx !== null) handleReorderSets(dragSetIdx, idx);
              setDragSetIdx(null);
            }}
            onDragEnd={() => setDragSetIdx(null)}
            className={`lyrics-set-tab ${s.id === activeSetId ? 'lyrics-set-tab--active' : ''}`}
            style={{ opacity: dragSetIdx === idx ? 0.5 : 1 }}
            title={sets.length > 1 ? 'Drag to reorder tabs' : undefined}
            onClick={() => { setActiveSetId(s.id); setShowSyncFromSet(false); setSyncFromMsg(null); }}>
            {s.label}
          </button>
        ))}
        <button className="lyrics-set-tab lyrics-set-tab--add" onClick={() => { setNewAutoSyncSourceId(activeSetId || sets[0]?.id || ''); setShowNewSet(true); }}>+ New Set</button>
        {activeSetId && sets.length > 1 && (() => {
          const activeIdx = sets.findIndex(s => s.id === activeSetId);
          return (
            <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '.3rem' }}>
              <button
                className="lyrics-set-tab"
                disabled={activeIdx <= 0}
                onClick={() => handleReorderSets(activeIdx, activeIdx - 1)}
                title="Move active set left"
                style={{ opacity: activeIdx <= 0 ? 0.35 : 1 }}
              >
                ←
              </button>
              <button
                className="lyrics-set-tab"
                disabled={activeIdx < 0 || activeIdx >= sets.length - 1}
                onClick={() => handleReorderSets(activeIdx, activeIdx + 1)}
                title="Move active set right"
                style={{ opacity: activeIdx < 0 || activeIdx >= sets.length - 1 ? 0.35 : 1 }}
              >
                →
              </button>
              <button className="lyrics-set-tab lyrics-set-tab--del" onClick={() => handleDeleteSet(activeSetId)} title="Delete this set">&times;</button>
            </div>
          );
        })()}
      </div>

      <div className="lyrics-overlay__body lyrics-editor">
        {showTextEdit ? (
          <>
            <p className="muted" style={{ marginBottom: '.5rem' }}>
              Edit lyrics text (one line per line). Existing timestamps are preserved for matching line numbers.
            </p>
            <textarea
              className="lyrics-editor__textarea"
              value={textInput}
              onChange={e => setTextInput(e.target.value)}
              placeholder="Paste lyrics here..."
              rows={14}
            />
            <div className="lyrics-editor__actions">
              <button className="btn btn--primary" onClick={applyTextEdit} disabled={!textInput.trim()}>Apply Text</button>
              <button className="btn btn--ghost" onClick={() => setShowTextEdit(false)}>Cancel</button>
            </div>
          </>
        ) : (
          <>
            <div className="lyrics-editor__actions" style={{ marginBottom: '.6rem', marginTop: 0 }}>
              <button className="btn btn--sm btn--ghost" onClick={() => { setTextInput(lines.map(l => l.text).join('\n')); setShowTextEdit(true); }}>Edit Text</button>
              {!syncing && firstUnstamped >= 0 && (
                <button className="btn btn--sm btn--primary" onClick={() => startSyncFrom(firstUnstamped)}>
                  {hasAnyTs ? 'Resume Sync' : 'Sync Timestamps'}
                </button>
              )}
              {syncing && (
                <>
                  <button className="btn btn--sm btn--primary" onClick={handleStamp}>Stamp ({syncIdx + 1}/{lines.length})</button>
                  <button className="btn btn--sm btn--ghost" onClick={stopSync}>Stop Sync</button>
                </>
              )}
              {!syncing && sets.length > 1 && lines.length > 0 && (
                <button
                  className="btn btn--sm btn--ghost"
                  onClick={() => {
                    const other = sets.filter(s => s.id !== activeSetId);
                    if (!syncFromSetId || syncFromSetId === activeSetId) {
                      setSyncFromSetId(other[0]?.id || '');
                    }
                    setSyncFromMsg(null);
                    setShowSyncFromSet(v => !v);
                  }}
                >
                  Sync from Set
                </button>
              )}
              <button className="btn btn--sm btn--ghost" onClick={() => setShowLegendEditor(true)}>Legend</button>
              <button className="btn btn--sm btn--primary" onClick={handleSave} disabled={saving || lines.length === 0}>
                {saving ? 'Saving...' : 'Save'}
              </button>
              {savedNotice && (
                <span className="msg msg--ok" style={{ marginLeft: 'auto', marginTop: 0, fontSize: '.82rem' }}>
                  Changes Saved
                </span>
              )}
            </div>
            {showSyncFromSet && sets.length > 1 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '.35rem', marginBottom: '.6rem', padding: '.5rem .65rem', background: 'var(--surface2)', borderRadius: '6px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '.45rem', flexWrap: 'wrap' }}>
                  <span className="muted" style={{ fontSize: '.82rem' }}>Copy timestamps from:</span>
                  <select
                    value={syncFromSetId || sets.find(s => s.id !== activeSetId)?.id || ''}
                    onChange={e => setSyncFromSetId(e.target.value)}
                    disabled={syncFromBusy}
                    style={{ background: 'var(--surface3)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: '4px', padding: '.25rem .45rem', fontSize: '.82rem' }}
                  >
                    {sets.filter(s => s.id !== activeSetId).map(s => (
                      <option key={s.id} value={s.id}>{s.label}</option>
                    ))}
                  </select>
                  <button className="btn btn--sm btn--primary" onClick={handleApplyTimestampsFromSet} disabled={syncFromBusy}>
                    {syncFromBusy ? 'Applying...' : 'Apply'}
                  </button>
                  <button className="btn btn--sm btn--ghost" onClick={() => { setShowSyncFromSet(false); setSyncFromMsg(null); }} disabled={syncFromBusy}>
                    Cancel
                  </button>
                </div>
                {syncFromMsg && (
                  <p className={syncFromMsg.ok ? 'msg msg--ok' : 'msg msg--err'} style={{ margin: 0 }}>
                    {syncFromMsg.msg}
                  </p>
                )}
              </div>
            )}
            {syncing && (
              <div className="lyrics-editor__sync-hint">
                <span>Press <kbd>Space</kbd> or tap <b>Stamp</b> when each line starts</span>
              </div>
            )}
            {lines.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '2rem 0' }}>
                <p className="muted">No lyrics yet.</p>
                <button className="btn btn--sm btn--ghost" style={{ marginTop: '.5rem' }} onClick={() => setShowTextEdit(true)}>Add Lyrics</button>
              </div>
            ) : (
              <div className="lyrics-editor__lines">
                {lines.map((line, i) => (
                  <div key={i} ref={el => lineRefs.current[i] = el}
                    className={`lyrics-editor__line ${i === syncIdx && syncing ? 'lyrics-editor__line--active' : ''} ${line.time !== null ? 'lyrics-editor__line--stamped' : ''}`}>
                    <span className="lyrics-editor__ts-group">
                      {editingTs === i ? (
                        <input ref={tsInputRef} className="lyrics-editor__ts-input" value={editTsValue}
                          onChange={e => setEditTsValue(e.target.value)}
                          onBlur={() => commitEditTs(i)}
                          onKeyDown={e => { if (e.key === 'Enter') commitEditTs(i); if (e.key === 'Escape') setEditingTs(-1); }}
                          placeholder="mm:ss.xx" />
                      ) : (
                        <span className="lyrics-editor__ts" onClick={() => startEditTs(i)} title="Click to edit timestamp">
                          {line.time !== null ? fmtTs(line.time) : '--:--.--'}
                        </span>
                      )}
                      {line.time !== null && (
                        <button className="lyrics-editor__ts-clear" onClick={() => clearTimestamp(i)} title="Clear timestamp">&times;</button>
                      )}
                      {!syncing && line.time === null && (
                        <button className="lyrics-editor__ts-sync-btn" onClick={() => startSyncFrom(i)} title="Start syncing from this line">&#9654;</button>
                      )}
                    </span>
                    <span className="lyrics-editor__line-text"
                      style={getLineColorPreview(i) ? { borderLeft: `3px solid ${getLineColorPreview(i)}`, paddingLeft: '.4rem' } : {}}
                      onClick={() => openColorPicker(i)}>
                      {line.text}
                    </span>
                    <button className="lyrics-editor__color-btn" onClick={() => openColorPicker(i)} title="Color this line">
                      <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M12 3c-4.97 0-9 4.03-9 9s4.03 9 9 9c.83 0 1.5-.67 1.5-1.5 0-.39-.15-.74-.39-1.01-.23-.26-.38-.61-.38-1 0-.83.67-1.5 1.5-1.5H16c2.76 0 5-2.24 5-5 0-4.42-4.03-8-9-8zm-5.5 9c-.83 0-1.5-.67-1.5-1.5S5.67 9 6.5 9 8 9.67 8 10.5 7.33 12 6.5 12zm3-4C8.67 8 8 7.33 8 6.5S8.67 5 9.5 5s1.5.67 1.5 1.5S10.33 8 9.5 8zm5 0c-.83 0-1.5-.67-1.5-1.5S13.67 5 14.5 5s1.5.67 1.5 1.5S15.33 8 14.5 8zm3 4c-.83 0-1.5-.67-1.5-1.5S16.67 9 17.5 9s1.5.67 1.5 1.5-.67 1.5-1.5 1.5z"/></svg>
                    </button>
                    {colorLineIdx === i && (
                      <div className="lyrics-editor__color-picker" onClick={e => e.stopPropagation()}>
                        <div className="lyrics-editor__color-palette">
                          <button className={`lyrics-editor__color-swatch ${selectedColor === null ? 'lyrics-editor__color-swatch--active' : ''}`}
                            style={{ background: '#fff', border: '1px solid #666' }}
                            onClick={() => setSelectedColor(null)} title="White (remove color)" />
                          {COLOR_NAMES.map(c => (
                            <button key={c}
                              className={`lyrics-editor__color-swatch ${selectedColor === c ? 'lyrics-editor__color-swatch--active' : ''}`}
                              style={{ background: SINGER_COLORS[c] }}
                              onClick={() => setSelectedColor(c)} title={`${c}${legend[c] ? ` (${legend[c]})` : ''}`} />
                          ))}
                        </div>
                        <div className="lyrics-editor__color-line-actions">
                          <button className="btn btn--sm btn--primary" onClick={() => setWholeLineColor(selectedColor)}>
                            {selectedColor ? 'Color Whole Line' : 'Remove Line Color'}
                          </button>
                          <button className="btn btn--sm btn--ghost" onClick={clearLineColors}>
                            Clear Colors
                          </button>
                          <button className="btn btn--sm btn--primary" onClick={() => saveColorPicker(i)} disabled={colorSaving}>
                            {colorSaving ? 'Saving...' : 'Save'}
                          </button>
                          <button className="btn btn--sm btn--ghost" onClick={cancelColorPicker} disabled={colorSaving}>
                            Cancel
                          </button>
                        </div>
                        <div style={{ margin: '.4rem 0 .2rem', padding: '.4rem .6rem', background: 'var(--surface)', borderRadius: '4px', fontSize: '.9rem', fontWeight: 600 }}>
                          {buildDraftSegments(line.text, colorDraft).map((seg, idx) => (
                            <span key={idx} style={{ color: seg.color ? (SINGER_COLORS[seg.color] || seg.color) : '#ffffff' }}>
                              {seg.text}
                            </span>
                          ))}
                        </div>
                        {colorFeedback && (
                          <p className="msg msg--ok" style={{ margin: '.2rem 0', fontSize: '.78rem' }}>{colorFeedback}</p>
                        )}
                        <PartialColorPicker
                          key={`${i}-${colorLineIdx}`}
                          text={line.text}
                          selectedColor={selectedColor}
                          onApply={(start, end) => setPartialColor(i, start, end, selectedColor)}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function PartialColorPicker({ text, selectedColor, onApply }) {
  const [selStart, setSelStart] = useState(null);
  const [selEnd, setSelEnd] = useState(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.value = text;
      inputRef.current.setSelectionRange(0, 0);
    }
  }, [text]);

  const handleSelect = () => {
    const el = inputRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    if (end > start) { setSelStart(start); setSelEnd(end); }
  };

  return (
    <div className="lyrics-editor__color-line">
      <p className="muted" style={{ fontSize: '.7rem', margin: '.3rem 0' }}>
        Or select part of the line to color just that section:
      </p>
      <input
        ref={inputRef}
        className="lyrics-editor__color-line-text"
        defaultValue={text}
        readOnly
        onMouseUp={handleSelect}
        onKeyUp={handleSelect}
      />
      {selStart !== null && selEnd !== null && (
        <div className="lyrics-editor__color-line-actions">
          <span className="muted" style={{ fontSize: '.75rem' }}>
            "{text.slice(selStart, selEnd)}" → {selectedColor || 'remove color'}
          </span>
          <button className="btn btn--sm btn--primary" onClick={() => {
            onApply(selStart, selEnd);
            setSelStart(null);
            setSelEnd(null);
            if (inputRef.current) inputRef.current.setSelectionRange(0, 0);
          }}>Apply to Selection</button>
        </div>
      )}
    </div>
  );
}
