import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { IconType } from 'react-icons';
import { IoHome, IoMusicalNotes, IoBarChart, IoSync } from 'react-icons/io5';
import { PlayerProvider } from './contexts/PlayerContext';
import { DataProvider } from './contexts/DataContext';
import { NavigationProvider, useNav, type TabName, type StackEntry } from './navigation/Navigator';
import { loadServerUrl } from './api/client';
import { applyPairing, consumePairingFromHash, type PairingPayload } from './utils/pairing';
import QrScannerModal from './components/QrScannerModal';
import MiniPlayer from './components/MiniPlayer';
import HomeScreen from './screens/Home';
import LibraryScreen from './screens/Library';
import AnalyticsScreen from './screens/Analytics';
import SyncScreen from './screens/Sync';
import PlayerScreen from './screens/Player';
import QueueScreen from './screens/Queue';
import LyricsScreen from './screens/Lyrics';
import UploadScreen from './screens/Upload';
import SettingsScreen from './screens/Settings';
import PlaylistScreen from './screens/Playlist';
import ArtistScreen from './screens/Artist';
import AlbumScreen from './screens/Album';

const TABS: { name: TabName; label: string; icon: IconType }[] = [
  { name: 'index', label: 'Home', icon: IoHome },
  { name: 'library', label: 'Library', icon: IoMusicalNotes },
  { name: 'analytics', label: 'Analytics', icon: IoBarChart },
  { name: 'sync', label: 'Sync', icon: IoSync },
];

function ServerSetup({ onDone }: { onDone: () => void }) {
  const [scanning, setScanning] = useState(false);

  const handleScanned = async (payload: PairingPayload) => {
    setScanning(false);
    await applyPairing(payload);
    onDone();
  };

  return (
    <div className="setup">
      <img
        src={`${import.meta.env.BASE_URL}icon-192.png`}
        alt="Spectrum"
        style={{ width: 92, height: 92, borderRadius: 20, marginBottom: 14 }}
      />
      <div className="setup-title">Spectrum</div>
      <button className="setup-btn" style={{ marginTop: 20 }} onClick={() => setScanning(true)}>
        Scan Pairing QR
      </button>
      {scanning && <QrScannerModal onScanned={handleScanned} onClose={() => setScanning(false)} />}
    </div>
  );
}

function TabBar() {
  const { tab, setTab, push } = useNav();
  return (
    <div className="tab-footer">
      <MiniPlayer onPress={() => push({ name: 'player' })} />
      <nav className="tab-bar">
        {TABS.map(t => {
          const focused = tab === t.name;
          const Icon = t.icon;
          return (
            <button key={t.name} className={`tab-item ${focused ? 'focused' : ''}`} onClick={() => setTab(t.name)}>
              <Icon size={22} />
              <span className="tab-label">{t.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

const DOCKED_ROUTES = new Set(['playlist', 'artist', 'album']);
const SWIPE_DOWN_ROUTES = new Set(['playlist', 'artist', 'album', 'queue', 'lyrics', 'upload', 'settings']);

function ModalLayer({ entry, index, tabHidden = false }: { entry: StackEntry; index: number; tabHidden?: boolean }) {
  const { back } = useNav();
  const layerRef = useRef<HTMLDivElement>(null);
  const r = entry.route;
  let content: ReactNode = null;
  switch (r.name) {
    case 'player': content = <PlayerScreen />; break;
    case 'queue': content = <QueueScreen />; break;
    case 'lyrics': content = <LyricsScreen />; break;
    case 'upload': content = <UploadScreen />; break;
    case 'settings': content = <SettingsScreen />; break;
    case 'playlist': content = <PlaylistScreen id={r.id} />; break;
    case 'artist': content = <ArtistScreen artistName={r.artist} />; break;
    case 'album': content = <AlbumScreen artistName={r.artist} albumName={r.album} />; break;
  }
  const docked = DOCKED_ROUTES.has(r.name);
  const swipeDownEnabled = SWIPE_DOWN_ROUTES.has(r.name);

  useEffect(() => {
    if (!swipeDownEnabled) return;
    const layer = layerRef.current;
    if (!layer) return;
    let startY = 0;
    let startX = 0;
    let tracking = false;
    let axis: 'x' | 'y' | null = null;
    let canSwipeDown = false;
    let startedOnHeader = false;
    let inHorizScroll = false;
    let pulled = 0;

    const atTop = () => {
      const body = layer.querySelector('.modal-body');
      return !body || body.scrollTop <= 1;
    };

    const onStart = (e: TouchEvent) => {
      if (layer.querySelector('.edit-banner, .sheet-backdrop, .edit-actions, .pl-search-overlay')) return;
      const target = e.target as Element;
      if (target.closest('.selection-bar, .drag-handle, input, textarea')) return;
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      // Only allow swipe-down if the gesture begins on the header or while scrolled to the very top.
      startedOnHeader = !!target.closest('.modal-header, .header-bar, .pl-top-bar');
      canSwipeDown = startedOnHeader || atTop();
      inHorizScroll = !!target.closest('.album-row, .set-tabs, .controls-left') && startX >= 36;
      tracking = true;
      axis = null;
      pulled = 0;
    };

    const onMove = (e: TouchEvent) => {
      if (!tracking) return;
      const dy = e.touches[0].clientY - startY;
      const dx = e.touches[0].clientX - startX;

      if (!axis) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (Math.abs(dx) > Math.abs(dy)) {
          if (!docked || dx <= 0 || inHorizScroll) {
            tracking = false;
            return;
          }
          axis = 'x';
        } else {
          if (!canSwipeDown || dy <= 0) {
            tracking = false;
            return;
          }
          axis = 'y';
        }
      }

      if (axis === 'y') {
        if (!startedOnHeader && !atTop()) {
          tracking = false;
          layer.style.transform = '';
          return;
        }
        if (dy <= 0) {
          pulled = 0;
          layer.style.transform = '';
          return;
        }
        pulled = dy;
        layer.style.animation = 'none';
        layer.style.transform = `translateY(${dy}px)`;
        if (e.cancelable) e.preventDefault();
      } else {
        if (dx <= 0) {
          pulled = 0;
          layer.style.transform = '';
          return;
        }
        pulled = dx;
        layer.style.animation = 'none';
        layer.style.transform = `translateX(${dx}px)`;
        if (e.cancelable) e.preventDefault();
      }
    };

    const onEnd = () => {
      if (!tracking) return;
      tracking = false;
      const threshold = axis === 'x' ? 80 : 90;
      if (axis && pulled > threshold) {
        layer.classList.add('dismissing');
        layer.style.transition = 'transform .22s ease-in';
        layer.style.transform = axis === 'x' ? 'translateX(100%)' : 'translateY(100%)';
        window.setTimeout(() => back(), 180);
      } else if (pulled > 0) {
        layer.style.transition = 'transform .2s ease';
        layer.style.transform = '';
        window.setTimeout(() => {
          layer.style.transition = '';
          layer.style.animation = '';
        }, 200);
      }
      axis = null;
      pulled = 0;
    };

    layer.addEventListener('touchstart', onStart, { passive: true });
    layer.addEventListener('touchmove', onMove, { passive: false });
    layer.addEventListener('touchend', onEnd);
    layer.addEventListener('touchcancel', onEnd);
    return () => {
      layer.removeEventListener('touchstart', onStart);
      layer.removeEventListener('touchmove', onMove);
      layer.removeEventListener('touchend', onEnd);
      layer.removeEventListener('touchcancel', onEnd);
    };
  }, [docked, swipeDownEnabled, back]);

  return (
    <div
      ref={layerRef}
      className={`modal-layer ${docked ? 'docked' : ''} ${entry.closing ? 'closing' : ''} ${tabHidden ? 'tab-hidden' : ''}`}
      style={{ zIndex: 100 + index }}
    >
      {content}
    </div>
  );
}

function Shell() {
  const { tab, stack } = useNav();
  const [mounted, setMounted] = useState<Set<TabName>>(new Set(['index']));

  useEffect(() => {
    setMounted(prev => (prev.has(tab) ? prev : new Set([...prev, tab])));
  }, [tab]);

  const docked = stack.filter(entry => DOCKED_ROUTES.has(entry.route.name));
  const fullscreen = stack.filter(entry => !DOCKED_ROUTES.has(entry.route.name));

  return (
    <div className="app">
      <div className="tab-content">
        {mounted.has('index') && <div className="tab-scene" hidden={tab !== 'index'}><HomeScreen /></div>}
        {mounted.has('library') && <div className="tab-scene" hidden={tab !== 'library'}><LibraryScreen /></div>}
        {mounted.has('analytics') && <div className="tab-scene" hidden={tab !== 'analytics'}><AnalyticsScreen /></div>}
        {mounted.has('sync') && <div className="tab-scene" hidden={tab !== 'sync'}><SyncScreen /></div>}
        {docked.map(entry => (
          <ModalLayer
            key={entry.key}
            entry={entry}
            index={stack.indexOf(entry)}
            tabHidden={!!entry.tab && entry.tab !== tab}
          />
        ))}
      </div>
      <TabBar />
      {fullscreen.map(entry => <ModalLayer key={entry.key} entry={entry} index={stack.indexOf(entry)} />)}
    </div>
  );
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [hasServer, setHasServer] = useState(false);

  useEffect(() => {
    (async () => {
      await consumePairingFromHash();
      const url = await loadServerUrl();
      setHasServer(!!url);
      setReady(true);
    })();
  }, []);

  if (!ready) {
    return <div className="boot"><div className="spinner spinning" /></div>;
  }

  if (!hasServer) {
    return <ServerSetup onDone={() => setHasServer(true)} />;
  }

  return (
    <PlayerProvider>
      <DataProvider>
        <NavigationProvider>
          <Shell />
        </NavigationProvider>
      </DataProvider>
    </PlayerProvider>
  );
}
