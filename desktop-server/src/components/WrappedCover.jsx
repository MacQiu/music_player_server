import { useId, useMemo } from 'react';

const WRAPPED_RE = /^Your (\d{4}) Playback$/i;

export function extractWrappedYear(name) {
  if (!name) return null;
  const m = WRAPPED_RE.exec(name.trim());
  return m ? m[1] : null;
}

// Deterministic PRNG (mulberry32) seeded from year
function createRng(yearNum) {
  let a = (yearNum * 2654435761) ^ 0x9e3779b9;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hsl(h, s, l, a = 1) {
  const hue = ((h % 360) + 360) % 360;
  return a < 1 ? `hsla(${hue.toFixed(0)}, ${s}%, ${l}%, ${a})` : `hsl(${hue.toFixed(0)}, ${s}%, ${l}%)`;
}

// Curated harmonious hue offsets (triadic, split-comp, analogous-pop, tetradic)
const HARMONIES = [
  [0, 42, 165, 220],
  [0, 125, 210, 315],
  [0, 55, 195, 285],
  [0, 32, 145, 260],
  [0, 88, 185, 300],
  [0, 68, 215, 330],
];

function buildYearSpec(yearStr) {
  const yearNum = Math.abs(parseInt(yearStr, 10) || 2026);
  const rng = createRng(yearNum);
  const styleIdx = yearNum % 8;
  // Light pastel styles: 1 (Liquid Marble), 4 (Pastel Mesh), 7 (Wavy Pastel Ribbons)
  const isLight = styleIdx === 1 || styleIdx === 4 || styleIdx === 7;

  const baseHue = Math.floor(rng() * 360);
  const harmony = HARMONIES[Math.floor(rng() * HARMONIES.length)];
  const hues = harmony.map(off => (baseHue + off + Math.floor(rng() * 24 - 12) + 360) % 360);

  const colors = isLight
    ? [
        hsl(hues[0], 88, 76),
        hsl(hues[1], 85, 78),
        hsl(hues[2], 80, 74),
        hsl(hues[3], 86, 80),
      ]
    : [
        hsl(hues[0], 92, 66),
        hsl(hues[1], 88, 64),
        hsl(hues[2], 85, 62),
        hsl(hues[3], 90, 70),
      ];

  const bgBase = isLight
    ? hsl(hues[0], 45, 93)
    : hsl(hues[2], 32, 8);

  const bgGrad = isLight
    ? `linear-gradient(${Math.floor(rng() * 360)}deg, ${hsl(hues[0], 55, 92)} 0%, ${hsl(hues[1], 50, 88)} 50%, ${hsl(hues[2], 48, 90)} 100%)`
    : `linear-gradient(${Math.floor(rng() * 360)}deg, ${hsl(hues[0], 40, 12)} 0%, ${hsl(hues[2], 38, 7)} 60%, ${hsl(hues[3], 42, 10)} 100%)`;

  const heroBg = `linear-gradient(135deg, ${hsl(hues[0], 72, isLight ? 42 : 34)} 0%, ${hsl(hues[2], 62, 18)} 58%, #121212 100%)`;

  // Pre-generate deterministic random values for shapes
  const pts = Array.from({ length: 24 }, () => rng());
  const angle = Math.floor(rng() * 360);
  const turbSeed = Math.floor(rng() * 900) + 10;

  return { yearNum, styleIdx, isLight, hues, colors, bgBase, bgGrad, heroBg, pts, angle, turbSeed };
}

export function getWrappedPalette(year) {
  const spec = buildYearSpec(year);
  return { bg: spec.heroBg, isLight: spec.isLight };
}

function renderArtwork(spec, uid, compact) {
  const { styleIdx, colors, bgBase, pts, angle, turbSeed } = spec;
  const blurLg = `wc-blg-${uid}`;
  const blurMd = `wc-bmd-${uid}`;
  const warpId = `wc-wrp-${uid}`;
  const grainId = `wc-grn-${uid}`;

  // Style 0: Thermal Aura Blobs (organic glowing heatmap ribbons on dark base)
  if (styleIdx === 0) {
    const r = (i, min, max) => min + pts[i % pts.length] * (max - min);
    return (
      <svg className="wrapped-cover__svg" viewBox="0 0 200 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <filter id={blurLg} x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="16" />
          </filter>
          <filter id={blurMd} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="8" />
          </filter>
          {!compact && (
            <filter id={grainId}>
              <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed={turbSeed} />
              <feColorMatrix type="saturate" values="0" />
            </filter>
          )}
        </defs>
        <rect width="200" height="200" fill={bgBase} />
        <g transform={`rotate(${angle % 45 - 22} 100 100)`}>
          <path
            d={`M -30 ${r(0, 50, 110)} C ${r(1, 30, 80)} ${r(2, 10, 60)}, ${r(3, 100, 150)} ${r(4, 120, 170)}, 230 ${r(5, 60, 130)} L 230 230 L -30 230 Z`}
            fill={colors[0]} opacity="0.85" filter={`url(#${blurLg})`}
          />
          <ellipse cx={r(6, 55, 145)} cy={r(7, 45, 110)} rx={r(8, 52, 76)} ry={r(9, 32, 54)}
            fill={colors[1]} opacity="0.9" filter={`url(#${blurLg})`} />
          <ellipse cx={r(10, 60, 145)} cy={r(11, 95, 155)} rx={r(12, 46, 68)} ry={r(13, 28, 46)}
            fill={colors[2]} opacity="0.88" filter={`url(#${blurMd})`} />
          <ellipse cx={r(14, 70, 130)} cy={r(15, 70, 130)} rx={r(16, 26, 42)} ry={r(17, 18, 30)}
            fill="#ffffff" opacity="0.55" filter={`url(#${blurMd})`} />
          <circle cx={r(18, 25, 175)} cy={r(19, 25, 175)} r={r(20, 22, 36)}
            fill={colors[3]} opacity="0.7" filter={`url(#${blurLg})`} />
        </g>
        {!compact && <rect width="200" height="200" filter={`url(#${grainId})`} opacity="0.13" />}
      </svg>
    );
  }

  // Style 1: Pastel Liquid Marble (fluid warped pastel bands)
  if (styleIdx === 1) {
    const r = (i, min, max) => min + pts[i % pts.length] * (max - min);
    return (
      <svg className="wrapped-cover__svg" viewBox="0 0 200 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <filter id={warpId} x="-25%" y="-25%" width="150%" height="150%">
            <feTurbulence type="fractalNoise" baseFrequency="0.018" numOctaves="3" seed={turbSeed} result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale={compact ? 18 : 42} xChannelSelector="R" yChannelSelector="G" />
          </filter>
          <filter id={blurMd} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="10" />
          </filter>
        </defs>
        <rect width="200" height="200" fill={bgBase} />
        <g filter={`url(#${warpId})`} transform={`rotate(${angle % 60 - 30} 100 100)`}>
          <rect x="-40" y="-20" width="280" height="65" fill={colors[0]} opacity="0.9" filter={`url(#${blurMd})`} />
          <rect x="-40" y="38" width="280" height="52" fill={colors[1]} opacity="0.88" filter={`url(#${blurMd})`} />
          <rect x="-40" y="84" width="280" height="58" fill="#ffffff" opacity="0.72" filter={`url(#${blurMd})`} />
          <rect x="-40" y="128" width="280" height="62" fill={colors[2]} opacity="0.9" filter={`url(#${blurMd})`} />
          <circle cx={r(2, 40, 160)} cy={r(3, 40, 160)} r="52" fill={colors[3]} opacity="0.78" filter={`url(#${blurMd})`} />
          <circle cx={r(6, 40, 160)} cy={r(7, 110, 175)} r="44" fill={colors[0]} opacity="0.75" filter={`url(#${blurMd})`} />
        </g>
      </svg>
    );
  }

  // Style 2: Concentric Soundwave Ripples (glowing top/bottom wave arcs)
  if (styleIdx === 2) {
    const rings = [0, 1, 2, 3, 4];
    return (
      <svg className="wrapped-cover__svg" viewBox="0 0 200 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <filter id={blurMd} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="5" />
          </filter>
          {!compact && (
            <filter id={grainId}>
              <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed={turbSeed} />
              <feColorMatrix type="saturate" values="0" />
            </filter>
          )}
        </defs>
        <rect width="200" height="200" fill={bgBase} />
        <g filter={`url(#${blurMd})`}>
          {rings.map((k) => {
            const c = colors[k % colors.length];
            const rx = 24 + k * 19;
            const ry = 8 + k * 5.5;
            return (
              <g key={k}>
                <ellipse cx="100" cy={10 + k * 13} rx={rx} ry={ry} fill="none" stroke={c} strokeWidth="6" opacity={0.92 - k * 0.1} />
                <ellipse cx="100" cy={190 - k * 13} rx={rx} ry={ry} fill="none" stroke={colors[(k + 1) % colors.length]} strokeWidth="6" opacity={0.92 - k * 0.1} />
              </g>
            );
          })}
          <ellipse cx="100" cy="100" rx="68" ry="38" fill={colors[0]} opacity="0.16" />
        </g>
        {!compact && <rect width="200" height="200" filter={`url(#${grainId})`} opacity="0.14" />}
      </svg>
    );
  }

  // Style 3: Corner Aurora Flares (deep midnight + luminous curved sweeps at opposite corners)
  if (styleIdx === 3) {
    const flip = pts[0] > 0.5 ? 'scale(-1,1) translate(-200,0)' : '';
    return (
      <svg className="wrapped-cover__svg" viewBox="0 0 200 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <filter id={blurLg} x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="15" />
          </filter>
          <filter id={blurMd} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="6" />
          </filter>
          {!compact && (
            <filter id={grainId}>
              <feTurbulence type="fractalNoise" baseFrequency="0.82" numOctaves="2" seed={turbSeed} />
              <feColorMatrix type="saturate" values="0" />
            </filter>
          )}
        </defs>
        <rect width="200" height="200" fill={bgBase} />
        <g transform={flip}>
          <path d="M 95 -20 Q 130 55 220 35" fill="none" stroke={colors[0]} strokeWidth="36" strokeLinecap="round" filter={`url(#${blurLg})`} opacity="0.95" />
          <path d="M 110 -15 Q 140 42 215 26" fill="none" stroke="#ffffff" strokeWidth="10" strokeLinecap="round" filter={`url(#${blurMd})`} opacity="0.75" />
          <path d="M -20 165 Q 70 145 105 220" fill="none" stroke={colors[1]} strokeWidth="38" strokeLinecap="round" filter={`url(#${blurLg})`} opacity="0.92" />
          <path d="M -15 174 Q 60 158 92 215" fill="none" stroke={colors[3]} strokeWidth="11" strokeLinecap="round" filter={`url(#${blurMd})`} opacity="0.8" />
          <circle cx="170" cy="24" r="24" fill={colors[2]} filter={`url(#${blurLg})`} opacity="0.65" />
        </g>
        {!compact && <rect width="200" height="200" filter={`url(#${grainId})`} opacity="0.14" />}
      </svg>
    );
  }

  // Style 4: Pastel Mesh Blobs (dreamy light canvas with soft overlapping pastel orbs)
  if (styleIdx === 4) {
    const r = (i, min, max) => min + pts[i % pts.length] * (max - min);
    return (
      <svg className="wrapped-cover__svg" viewBox="0 0 200 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <filter id={blurLg} x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="20" />
          </filter>
        </defs>
        <rect width="200" height="200" fill={bgBase} />
        <g filter={`url(#${blurLg})`}>
          <circle cx={r(0, 20, 85)} cy={r(1, 20, 85)} r={r(2, 58, 80)} fill={colors[0]} opacity="0.92" />
          <circle cx={r(3, 120, 185)} cy={r(4, 20, 90)} r={r(5, 56, 78)} fill={colors[1]} opacity="0.9" />
          <circle cx={r(6, 20, 95)} cy={r(7, 120, 185)} r={r(8, 56, 78)} fill={colors[2]} opacity="0.9" />
          <circle cx={r(9, 115, 185)} cy={r(10, 120, 185)} r={r(11, 58, 82)} fill={colors[3]} opacity="0.92" />
          <ellipse cx={r(12, 70, 130)} cy={r(13, 70, 130)} rx={r(14, 42, 62)} ry={r(15, 34, 52)} fill="#ffffff" opacity="0.65" />
        </g>
      </svg>
    );
  }

  // Style 5: Topographic Neon Ribbons (layered organic wave contours on dark slate)
  if (styleIdx === 5) {
    const r = (i, min, max) => min + pts[i % pts.length] * (max - min);
    const waves = [0, 1, 2, 3, 4, 5];
    return (
      <svg className="wrapped-cover__svg" viewBox="0 0 200 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <filter id={blurMd} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="4" />
          </filter>
          {!compact && (
            <filter id={grainId}>
              <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed={turbSeed} />
              <feColorMatrix type="saturate" values="0" />
            </filter>
          )}
        </defs>
        <rect width="200" height="200" fill={bgBase} />
        <g transform={`rotate(${(angle % 40) - 20} 100 100)`}>
          {waves.map((k) => {
            const y = 14 + k * 34;
            const amp = r(k, 16, 36) * (k % 2 === 0 ? 1 : -1);
            const c = colors[k % colors.length];
            return (
              <g key={k}>
                <path
                  d={`M -30 ${y} C 35 ${y + amp}, 95 ${y - amp}, 150 ${y + amp * 0.7} S 210 ${y - amp * 0.5}, 240 ${y}`}
                  fill="none" stroke={c} strokeWidth="14" opacity="0.32" filter={`url(#${blurMd})`}
                />
                <path
                  d={`M -30 ${y} C 35 ${y + amp}, 95 ${y - amp}, 150 ${y + amp * 0.7} S 210 ${y - amp * 0.5}, 240 ${y}`}
                  fill="none" stroke={c} strokeWidth="3.5" opacity="0.88"
                />
              </g>
            );
          })}
        </g>
        {!compact && <rect width="200" height="200" filter={`url(#${grainId})`} opacity="0.11" />}
      </svg>
    );
  }

  // Style 6: Iridescent Prism Rings (overlapping glowing holographic rings on dark velvet)
  if (styleIdx === 6) {
    const r = (i, min, max) => min + pts[i % pts.length] * (max - min);
    return (
      <svg className="wrapped-cover__svg" viewBox="0 0 200 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <filter id={blurLg} x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="12" />
          </filter>
          <filter id={blurMd} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="4" />
          </filter>
          {!compact && (
            <filter id={grainId}>
              <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed={turbSeed} />
              <feColorMatrix type="saturate" values="0" />
            </filter>
          )}
        </defs>
        <rect width="200" height="200" fill={bgBase} />
        <g filter={`url(#${blurLg})`} opacity="0.85">
          <circle cx={r(0, 45, 95)} cy={r(1, 45, 95)} r="58" fill="none" stroke={colors[0]} strokeWidth="22" />
          <circle cx={r(2, 105, 155)} cy={r(3, 105, 155)} r="62" fill="none" stroke={colors[1]} strokeWidth="22" />
          <circle cx={r(4, 110, 165)} cy={r(5, 35, 85)} r="46" fill="none" stroke={colors[2]} strokeWidth="18" />
        </g>
        <g filter={`url(#${blurMd})`} opacity="0.72">
          <circle cx={r(0, 45, 95)} cy={r(1, 45, 95)} r="58" fill="none" stroke="#ffffff" strokeWidth="4" />
          <circle cx={r(2, 105, 155)} cy={r(3, 105, 155)} r="62" fill="none" stroke={colors[3]} strokeWidth="5" />
        </g>
        {!compact && <rect width="200" height="200" filter={`url(#${grainId})`} opacity="0.12" />}
      </svg>
    );
  }

  // Style 7: Wavy Pastel Ribbons (soft warm pastel canvas with sweeping organic S-curves)
  const r = (i, min, max) => min + pts[i % pts.length] * (max - min);
  return (
    <svg className="wrapped-cover__svg" viewBox="0 0 200 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <filter id={blurMd} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="8" />
        </filter>
      </defs>
      <rect width="200" height="200" fill={bgBase} />
      <g transform={`rotate(${(angle % 70) - 35} 100 100)`}>
        <path d={`M -40 ${r(0, 10, 40)} Q 50 ${r(1, 70, 120)} 110 ${r(2, 20, 60)} T 250 ${r(3, 30, 80)} L 250 130 Q 150 90 90 135 T -40 105 Z`}
          fill={colors[0]} opacity="0.88" filter={`url(#${blurMd})`} />
        <path d={`M -40 ${r(4, 70, 110)} Q 60 ${r(5, 120, 170)} 130 ${r(6, 85, 125)} T 250 ${r(7, 100, 150)} L 250 220 L -40 220 Z`}
          fill={colors[1]} opacity="0.86" filter={`url(#${blurMd})`} />
        <path d={`M -40 ${r(8, 125, 155)} Q 75 ${r(9, 85, 120)} 145 ${r(10, 145, 185)} T 250 ${r(11, 130, 170)} L 250 240 L -40 240 Z`}
          fill={colors[2]} opacity="0.84" filter={`url(#${blurMd})`} />
        <ellipse cx={r(12, 50, 150)} cy={r(13, 45, 155)} rx="58" ry="34" fill={colors[3]} opacity="0.6" filter={`url(#${blurMd})`} />
      </g>
    </svg>
  );
}

export default function WrappedCover({ year, name, compact = false }) {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const yr = year || extractWrappedYear(name) || '';
  const spec = useMemo(() => buildYearSpec(yr), [yr]);

  return (
    <div
      className={`wrapped-cover ${compact ? 'wrapped-cover--compact' : ''} ${spec.isLight ? 'wrapped-cover--light' : ''}`}
      style={{ background: spec.bgGrad }}
    >
      {renderArtwork(spec, uid, compact)}
      <div className="wrapped-cover__content">
        <span className="wrapped-cover__eyebrow">YOUR</span>
        <span className="wrapped-cover__year">{yr}</span>
        <span className="wrapped-cover__label">PLAYBACK</span>
      </div>
    </div>
  );
}
