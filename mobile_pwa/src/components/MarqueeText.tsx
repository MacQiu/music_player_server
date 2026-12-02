import { useEffect, useRef, useState, type CSSProperties } from 'react';

interface Props {
  text: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * Renders single-line text normally when it fits; when it overflows its container,
 * smoothly scrolls left to reveal the full text, pauses briefly, and pops back.
 */
export default function MarqueeText({ text, className = '', style }: Props) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLSpanElement | null>(null);
  const [overflow, setOverflow] = useState(0);

  useEffect(() => {
    const measure = () => {
      const wrap = wrapRef.current;
      const track = trackRef.current;
      if (!wrap || !track) return;
      const diff = Math.ceil(track.scrollWidth - wrap.clientWidth);
      setOverflow(diff > 4 ? diff : 0);
    };

    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (ro && wrapRef.current) ro.observe(wrapRef.current);
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [text]);

  const active = overflow > 0;
  const duration = Math.max(5.5, Math.min(18, overflow / 28 + 3.5));

  return (
    <div
      ref={wrapRef}
      className={`marquee-wrap ${active ? 'marquee-active' : ''} ${className}`.trim()}
      style={{
        ...style,
        ...(active
          ? {
              ['--marquee-shift' as any]: `-${overflow + 10}px`,
              ['--marquee-dur' as any]: `${duration.toFixed(2)}s`,
              textAlign: 'left',
            }
          : {}),
      }}
    >
      <span ref={trackRef} className="marquee-track">
        {text}
      </span>
    </div>
  );
}
