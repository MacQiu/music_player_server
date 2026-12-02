import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const CLOSE_MS = 200;

/** Bottom action sheet with slide-up/slide-down animation and swipe-down dismiss. */
export default function Sheet({ open, onClose, title, children }: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
}) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  const dismissedBySwipeRef = useRef(false);

  useEffect(() => {
    if (open) {
      dismissedBySwipeRef.current = false;
      setMounted(true);
      setClosing(false);
      return;
    }
    if (!mounted) return;
    if (dismissedBySwipeRef.current) {
      setMounted(false);
      setClosing(false);
      return;
    }
    setClosing(true);
    const t = window.setTimeout(() => {
      setMounted(false);
      setClosing(false);
    }, CLOSE_MS);
    return () => window.clearTimeout(t);
  }, [open, mounted]);

  useEffect(() => {
    if (!mounted || closing) return;
    const el = sheetRef.current;
    if (!el) return;
    let startY = 0;
    let startX = 0;
    let tracking = false;
    let pulled = 0;

    const atTop = () => {
      const body = el.querySelector('.sheet-body');
      return !body || body.scrollTop <= 1;
    };

    const onStart = (e: TouchEvent) => {
      const target = e.target as Element;
      if (target.closest('input, textarea')) return;
      if (!target.closest('.sheet-title') && !atTop()) return;
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      tracking = true;
      pulled = 0;
    };

    const onMove = (e: TouchEvent) => {
      if (!tracking) return;
      const dy = e.touches[0].clientY - startY;
      const dx = e.touches[0].clientX - startX;
      if (pulled === 0 && Math.abs(dx) > Math.abs(dy)) {
        tracking = false;
        return;
      }
      if (dy <= 0) {
        pulled = 0;
        el.style.transform = '';
        return;
      }
      pulled = dy;
      el.style.animation = 'none';
      el.style.transition = 'none';
      el.style.transform = `translateY(${dy}px)`;
      if (e.cancelable) e.preventDefault();
    };

    const onEnd = () => {
      if (!tracking) return;
      tracking = false;
      if (pulled > 70) {
        dismissedBySwipeRef.current = true;
        el.classList.add('dismissing');
        el.style.transition = 'transform .18s ease-in';
        el.style.transform = 'translateY(100%)';
        window.setTimeout(() => onClose(), 170);
      } else if (pulled > 0) {
        el.style.transition = 'transform .2s ease';
        el.style.transform = '';
      }
      pulled = 0;
    };

    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
  }, [mounted, closing, onClose]);

  if (!mounted) return null;
  const stopPointer = (e: React.SyntheticEvent) => e.stopPropagation();
  return createPortal(
    <div
      className={`sheet-backdrop ${closing ? 'closing' : ''}`}
      onClick={onClose}
      onPointerDown={stopPointer}
      onPointerMove={stopPointer}
      onPointerUp={stopPointer}
      onPointerCancel={stopPointer}
    >
      <div ref={sheetRef} className={`sheet ${closing ? 'closing' : ''}`} onClick={e => e.stopPropagation()}>
        {title && <div className="sheet-title ellipsis">{title}</div>}
        <div className="sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export function SheetItem({ icon, label, onClick, color, disabled }: {
  icon?: React.ReactNode;
  label: string;
  onClick: () => void;
  color?: string;
  disabled?: boolean;
}) {
  return (
    <button className="sheet-item" onClick={onClick} disabled={disabled} style={color ? { color } : undefined}>
      {icon}
      <span>{label}</span>
    </button>
  );
}

export function SheetDivider() {
  return <div className="sheet-divider" />;
}
