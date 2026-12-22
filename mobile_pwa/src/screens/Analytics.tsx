import { useState, useEffect, useCallback, useMemo } from 'react';
import { BarChart, Bar, XAxis, YAxis, LabelList, ResponsiveContainer, CartesianGrid } from 'recharts';
import ScrollPage from '../components/ScrollPage';
import { useData } from '../contexts/DataContext';
import WrappedSyncBanner from '../components/WrappedSyncBanner';
import { fmtListeningTime } from '../utils/format';
import { Colors } from '../constants/theme';
import type { PlaylogEntry } from '../storage/db';
import type { Song } from '../types';

function StatCard({ value, label }: { value: string | number; label: string }) {
  return (
    <div className="stat-card">
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}

function Chart({ data, height, color }: { data: { label: string; value: number }[]; height: number; color: string }) {
  return (
    <div className="chart-box">
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} margin={{ top: 20, right: 8, left: -20, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="rgba(255,255,255,0.08)" />
          <XAxis dataKey="label" tick={{ fill: Colors.textMuted, fontSize: 9 }} axisLine={false} tickLine={false} interval={0} />
          <YAxis tick={{ fill: Colors.textMuted, fontSize: 9 }} axisLine={false} tickLine={false} allowDecimals={false} />
          <Bar dataKey="value" fill={color} radius={[3, 3, 0, 0]} isAnimationActive={false} maxBarSize={36}>
            <LabelList dataKey="value" position="top" fill={Colors.text} fontSize={10} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

const truncate = (s: string, n: number) => (s && s.length > n ? s.slice(0, n) + '\u2026' : s || '');

function getIsoWeekKey(d: Date): string {
  const tmp = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((tmp.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function getCurrentPeriodKey(period: 'week' | 'month' | 'year', now = new Date()): string {
  if (period === 'week') return getIsoWeekKey(now);
  if (period === 'month') return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return String(now.getFullYear());
}

function logMatchesPeriod(ts: string, period: 'week' | 'month' | 'year', key: string): boolean {
  if (!ts || !key) return false;
  const d = new Date(ts);
  if (isNaN(d.getTime())) return false;
  if (period === 'week') return getIsoWeekKey(d) === key;
  if (period === 'month') return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` === key;
  return String(d.getFullYear()) === key;
}

function logMatchesWrapped(ts: string, year: number): boolean {
  if (!ts) return false;
  const d = new Date(ts);
  if (isNaN(d.getTime())) return false;
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return day >= `${year - 1}-12-01` && day <= `${year}-11-30`;
}

function mergeQueuedLogs(base: any, logs: PlaylogEntry[], songs: Song[]) {
  if (logs.length === 0) return base;
  const songLookup = new Map(songs.map(s => [s.id, s]));
  const songMap = new Map<string, any>();
  for (const s of base?.top_songs || []) songMap.set(s.id, { ...s });
  const artistMap = new Map<string, any>();
  for (const a of base?.top_artists || []) artistMap.set(a.artist, { ...a });

  let extraPlays = 0;
  let extraTime = 0;
  for (const log of logs) {
    const dur = log.duration || 0;
    extraPlays += 1;
    extraTime += dur;
    const meta = songLookup.get(log.song_id);
    const curSong = songMap.get(log.song_id) || {
      id: log.song_id,
      title: meta?.title || 'Unknown',
      artist: meta?.artist || null,
      play_count: 0,
      total_time: 0,
    };
    curSong.play_count = (curSong.play_count || 0) + 1;
    curSong.total_time = (curSong.total_time || 0) + dur;
    songMap.set(log.song_id, curSong);

    const artistName = meta?.artist || curSong.artist;
    if (artistName) {
      const curArtist = artistMap.get(artistName) || {
        artist: artistName,
        play_count: 0,
        total_time: 0,
      };
      curArtist.play_count = (curArtist.play_count || 0) + 1;
      curArtist.total_time = (curArtist.total_time || 0) + dur;
      artistMap.set(artistName, curArtist);
    }
  }

  return {
    ...(base || {}),
    total_plays: (base?.total_plays || 0) + extraPlays,
    total_listening_time: (base?.total_listening_time || 0) + extraTime,
    top_songs: [...songMap.values()].sort((a, b) => (b.play_count || 0) - (a.play_count || 0)),
    top_artists: [...artistMap.values()].sort((a, b) => (b.total_time || 0) - (a.total_time || 0)),
  };
}

export default function AnalyticsScreen() {
  const {
    songs, analytics, analyticsLoading, refreshAnalytics,
    loadWrapped, loadPeriodAnalytics, queuedLogs, online,
  } = useData();
  const currentYear = new Date().getFullYear();
  const [wrappedYear, setWrappedYear] = useState(currentYear);
  const [wrapped, setWrapped] = useState<any>(null);
  const [wrappedLoading, setWrappedLoading] = useState(false);
  const [period, setPeriod] = useState<'all' | 'week' | 'month' | 'year'>('all');
  const [periodKey, setPeriodKey] = useState('');
  const [periodKeys, setPeriodKeys] = useState<string[]>([]);
  const [periodData, setPeriodData] = useState<any>(null);
  const years = Array.from({ length: 6 }, (_, i) => currentYear - i);

  const fetchWrapped = useCallback(async (year: number) => {
    setWrappedLoading(true);
    try { setWrapped(await loadWrapped(year)); }
    catch { setWrapped(null); }
    finally { setWrappedLoading(false); }
  }, [loadWrapped]);

  const fetchPeriod = useCallback(async (p: 'week' | 'month' | 'year', key: string) => {
    const res = await loadPeriodAnalytics(p, key || undefined);
    const curKey = getCurrentPeriodKey(p);
    const mergedKeys = res.keys.includes(curKey) ? res.keys : [curKey, ...res.keys];
    setPeriodKeys(mergedKeys);
    setPeriodData(res.snapshot);
    const nextKey = key || res.key || curKey;
    if (nextKey && nextKey !== key) setPeriodKey(nextKey);
  }, [loadPeriodAnalytics]);

  const onRefresh = useCallback(async () => {
    await refreshAnalytics();
    await fetchWrapped(wrappedYear);
    if (period !== 'all') await fetchPeriod(period, periodKey);
  }, [refreshAnalytics, fetchWrapped, wrappedYear, period, periodKey, fetchPeriod]);

  useEffect(() => { fetchWrapped(wrappedYear); }, [wrappedYear, online, fetchWrapped]);

  useEffect(() => {
    const onSynced = () => {
      fetchWrapped(wrappedYear);
      if (period !== 'all') fetchPeriod(period, periodKey);
    };
    window.addEventListener('spectrum-synced', onSynced);
    return () => window.removeEventListener('spectrum-synced', onSynced);
  }, [wrappedYear, period, periodKey, fetchWrapped, fetchPeriod]);

  useEffect(() => {
    if (period === 'all') return;
    let cancelled = false;
    loadPeriodAnalytics(period, periodKey || undefined)
      .then(res => {
        if (cancelled) return;
        const curKey = getCurrentPeriodKey(period);
        const mergedKeys = res.keys.includes(curKey) ? res.keys : [curKey, ...res.keys];
        setPeriodKeys(mergedKeys);
        setPeriodData(res.snapshot);
        const nextKey = periodKey || res.key || curKey;
        if (nextKey && nextKey !== periodKey) setPeriodKey(nextKey);
      })
      .catch(() => { if (!cancelled) setPeriodData(null); });
    return () => { cancelled = true; };
  }, [period, periodKey, online, loadPeriodAnalytics]);

  const effectivePeriodKey = period === 'all' ? '' : (periodKey || getCurrentPeriodKey(period));

  const livePeriodData = useMemo(() => {
    if (period === 'all') return null;
    const matching = queuedLogs.filter(l => logMatchesPeriod(l.timestamp, period, effectivePeriodKey));
    return mergeQueuedLogs(periodData, matching, songs);
  }, [period, periodData, queuedLogs, effectivePeriodKey, songs]);

  const liveWrapped = useMemo(() => {
    const matching = queuedLogs.filter(l => logMatchesWrapped(l.timestamp, wrappedYear));
    return mergeQueuedLogs(wrapped, matching, songs);
  }, [wrapped, queuedLogs, wrappedYear, songs]);

  const songSource = period === 'all' ? (analytics?.top_songs || []) : (livePeriodData?.top_songs || []);
  const artistSource = period === 'all' ? (analytics?.top_artists || []) : (livePeriodData?.top_artists || []);

  const songChartData = [...songSource]
    .sort((a: any, b: any) => (b.play_count || 0) - (a.play_count || 0))
    .slice(0, 5)
    .map((s: any) => ({ label: truncate(s.title, 10), value: s.play_count || 0 }));

  const artistChartData = [...artistSource]
    .sort((a: any, b: any) => (b.total_time || 0) - (a.total_time || 0))
    .slice(0, 5)
    .map((a: any) => ({ label: truncate(a.artist, 10), value: Math.round((a.total_time || 0) / 60) }));

  const wrappedChartData = [...(liveWrapped?.top_songs || [])]
    .sort((a: any, b: any) => (b.play_count || 0) - (a.play_count || 0))
    .slice(0, 5)
    .map((s: any) => ({ label: truncate(s.title, 8), value: s.play_count || 0 }));

  const totalPlays = period === 'all' ? (analytics?.total_plays ?? 0) : (livePeriodData?.total_plays ?? 0);
  const totalTime = period === 'all' ? (analytics?.total_listening_time || 0) : (livePeriodData?.total_listening_time || 0);

  return (
    <ScrollPage onRefresh={onRefresh}>
      <div className="page-pad">
        <h1 className="heading">Analytics</h1>
        <WrappedSyncBanner />
        {!online && (analytics || livePeriodData) && (
          <div className="offline-note">Offline: including local plays (syncs when online).</div>
        )}

        <div className="chips-row">
          {([['all', 'All-time'], ['week', 'Week'], ['month', 'Month'], ['year', 'Year']] as const).map(([id, label]) => (
            <button key={id} className={`chip ${period === id ? 'active' : ''}`}
              onClick={() => { setPeriod(id); setPeriodKey(''); setPeriodData(null); }}>
              {label}
            </button>
          ))}
        </div>
        {period !== 'all' && periodKeys.length > 0 && (
          <div className="year-picker">
            {periodKeys.map(k => (
              <button key={k} className={`year-btn ${effectivePeriodKey === k ? 'active' : ''}`} onClick={() => setPeriodKey(k)}>{k}</button>
            ))}
          </div>
        )}

        {analyticsLoading && !analytics && period === 'all' ? (
          <div className="muted">Loading analytics...</div>
        ) : !analytics && period === 'all' ? (
          <div className="muted">No analytics data</div>
        ) : (
          <>
            <div className="stats-row">
              <StatCard value={totalPlays} label="Total Plays" />
              <StatCard value={fmtListeningTime(totalTime)} label="Listening Time" />
            </div>

            <div className="section-sub">Top Songs</div>
            {songChartData.length === 0
              ? <div className="muted">No plays yet</div>
              : <Chart data={songChartData} height={180} color="rgba(29,185,84,1)" />}

            <div className="section-sub">Top Artists (min)</div>
            {artistChartData.length === 0
              ? <div className="muted">No artist data</div>
              : <Chart data={artistChartData} height={180} color="rgba(30,215,96,1)" />}
          </>
        )}

        <div style={{ marginTop: 16 }}>
          <div className="section-sub">Yearly Stats {wrappedYear}</div>
          <div className="year-picker">
            {years.map(y => (
              <button key={y} className={`year-btn ${wrappedYear === y ? 'active' : ''}`} onClick={() => setWrappedYear(y)}>
                {y}
              </button>
            ))}
          </div>
        </div>

        {wrappedLoading && !liveWrapped ? <div className="muted">Loading...</div> : liveWrapped ? (
          <>
            <div className="stats-row">
              <StatCard value={liveWrapped.total_plays || 0} label="Plays" />
              <StatCard value={fmtListeningTime(liveWrapped.total_listening_time || 0)} label="Time" />
            </div>
            {wrappedChartData.length > 0 && <Chart data={wrappedChartData} height={150} color="rgba(29,185,84,1)" />}
          </>
        ) : <div className="muted">No data for {wrappedYear}</div>}

        <div style={{ height: 120 }} />
      </div>
    </ScrollPage>
  );
}
