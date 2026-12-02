import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export type TabName = 'index' | 'library' | 'analytics' | 'sync';

export type Route =
  | { name: 'player' }
  | { name: 'queue' }
  | { name: 'lyrics' }
  | { name: 'upload' }
  | { name: 'settings' }
  | { name: 'playlist'; id: string }
  | { name: 'artist'; artist: string }
  | { name: 'album'; artist: string; album: string };

export interface StackEntry {
  key: number;
  route: Route;
  closing: boolean;
  /** Tab that owns this docked route (playlist/artist/album); undefined for global fullscreen modals. */
  tab?: TabName;
}

const DOCKED_ROUTE_NAMES = new Set<Route['name']>(['playlist', 'artist', 'album']);

interface NavContextType {
  tab: TabName;
  setTab: (tab: TabName) => void;
  stack: StackEntry[];
  push: (route: Route) => void;
  back: () => void;
}

const NavContext = createContext<NavContextType | null>(null);

export const CLOSE_MS = 260;

/**
 * Tabs plus a stack of full-screen modals. Each push adds a history entry so the
 * browser/OS back action closes the top modal instead of leaving the app.
 */
export function NavigationProvider({ children }: { children: React.ReactNode }) {
  const [tab, setTabState] = useState<TabName>('index');
  const tabRef = useRef<TabName>('index');
  const [stack, setStack] = useState<StackEntry[]>([]);
  const stackRef = useRef<StackEntry[]>([]);
  stackRef.current = stack;
  const keyRef = useRef(0);
  const depthRef = useRef(0);
  const programmaticBackRef = useRef(false);

  const setTab = useCallback((next: TabName) => {
    if (next === tabRef.current) {
      // Re-tapping the already-active tab returns to its root if it has docked pages open.
      const hasDocked = stackRef.current.some(e => !e.closing && e.tab === next);
      if (hasDocked) {
        setStack(prev => prev.filter(e => e.tab !== next));
      }
      return;
    }
    tabRef.current = next;
    setTabState(next);
  }, []);

  const popTop = useCallback((immediate = false) => {
    setStack(prev => {
      // Prefer closing a global fullscreen modal (player/queue/lyrics/etc.) first;
      // otherwise close the topmost docked route belonging to the active tab.
      let realIdx = -1;
      for (let i = prev.length - 1; i >= 0; i--) {
        if (!prev[i].closing && !prev[i].tab) { realIdx = i; break; }
      }
      if (realIdx < 0) {
        for (let i = prev.length - 1; i >= 0; i--) {
          if (!prev[i].closing && prev[i].tab === tabRef.current) { realIdx = i; break; }
        }
      }
      if (realIdx < 0) return prev;
      const entry = prev[realIdx];
      if (immediate) {
        return prev.filter(e => e.key !== entry.key);
      }
      setTimeout(() => setStack(s => s.filter(e => e.key !== entry.key)), CLOSE_MS);
      return prev.map((e, i) => (i === realIdx ? { ...e, closing: true } : e));
    });
  }, []);

  useEffect(() => {
    history.replaceState({ depth: 0 }, '');
    const onPop = (e: PopStateEvent) => {
      const wasProgrammatic = programmaticBackRef.current;
      programmaticBackRef.current = false;
      const depth = (e.state && typeof e.state.depth === 'number') ? e.state.depth : 0;
      while (depthRef.current > depth) {
        depthRef.current -= 1;
        // Native iOS/browser edge-swipe already animated the transition; don't replay slide-down.
        popTop(!wasProgrammatic);
      }
      depthRef.current = depth;
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [popTop]);

  const push = useCallback((route: Route) => {
    depthRef.current += 1;
    history.pushState({ depth: depthRef.current }, '');
    const ownerTab = DOCKED_ROUTE_NAMES.has(route.name) ? tabRef.current : undefined;
    setStack(prev => [...prev, { key: ++keyRef.current, route, closing: false, tab: ownerTab }]);
  }, []);

  const back = useCallback(() => {
    const hasClosable = stackRef.current.some(
      e => !e.closing && (!e.tab || e.tab === tabRef.current)
    );
    if (!hasClosable) return;
    if (depthRef.current > 0) {
      programmaticBackRef.current = true;
      history.back();
    } else {
      popTop(false);
    }
  }, [popTop]);

  return (
    <NavContext.Provider value={{ tab, setTab, stack, push, back }}>
      {children}
    </NavContext.Provider>
  );
}

export function useNav() {
  const ctx = useContext(NavContext);
  if (!ctx) throw new Error('useNav must be used within NavigationProvider');
  return ctx;
}
