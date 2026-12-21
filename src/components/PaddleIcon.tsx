import type { PaddleSpec } from '../game/types';

interface PaddleIconProps {
  paddle: PaddleSpec;
  className?: string;
}

export function PaddleIcon({ paddle, className = 'w-20 h-28' }: PaddleIconProps) {
  const { shape, visuals } = paddle;
  const isElongated = shape === 'elongated' || shape === 'open-throat';
  const isWide = shape === 'widebody';

  const bladeW = isWide ? 62 : isElongated ? 50 : 56;
  const bladeH = isWide ? 66 : isElongated ? 78 : 72;
  const bx = (80 - bladeW) / 2;
  const by = 6;
  const rx = isWide ? 14 : 11;
  const gripY = by + bladeH - 2;
  const gripH = 32;

  const isLight = visuals.faceColor.toLowerCase().startsWith('#f');

  return (
    <svg viewBox="0 0 80 120" className={className} aria-label={`${paddle.brand} ${paddle.model}`}>
      <defs>
        <linearGradient id={`grad-${paddle.id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={visuals.faceColor} />
          <stop offset="100%" stopColor={visuals.faceSecondary} />
        </linearGradient>
        <pattern id={`weave-${paddle.id}`} width="6" height="6" patternUnits="userSpaceOnUse">
          <rect
            width="3"
            height="3"
            fill={visuals.weaveStyle === 'kevlar' ? 'rgba(255,150,130,0.16)' : 'rgba(255,255,255,0.06)'}
          />
          <rect
            x="3"
            y="3"
            width="3"
            height="3"
            fill={visuals.weaveStyle === 'kevlar' ? 'rgba(255,150,130,0.16)' : 'rgba(255,255,255,0.06)'}
          />
        </pattern>
      </defs>

      {/* Handle & butt cap */}
      <rect x={34.5} y={gripY} width={11} height={gripH} rx={2.5} fill={visuals.gripColor} stroke="#0a0f18" strokeWidth="1" />
      <line x1={35} y1={gripY + 8} x2={45} y2={gripY + 5} stroke={isLight ? '#475569' : '#334155'} strokeWidth="1.2" />
      <line x1={35} y1={gripY + 15} x2={45} y2={gripY + 12} stroke={isLight ? '#475569' : '#334155'} strokeWidth="1.2" />
      <line x1={35} y1={gripY + 22} x2={45} y2={gripY + 19} stroke={isLight ? '#475569' : '#334155'} strokeWidth="1.2" />
      <rect x={33.5} y={gripY + 1} width={13} height={4.5} rx={1.5} fill={visuals.accentColor} />
      <rect x={33} y={gripY + gripH - 3} width={14} height={4.5} rx={1.5} fill={visuals.edgeColor} />

      {/* Outer edge guard */}
      <rect
        x={bx}
        y={by}
        width={bladeW}
        height={bladeH}
        rx={rx}
        fill={`url(#grad-${paddle.id})`}
        stroke={visuals.edgeColor}
        strokeWidth="3.2"
      />

      {/* Weave texture overlay */}
      {(visuals.weaveStyle === 'carbon' || visuals.weaveStyle === 'kevlar') && (
        <rect
          x={bx + 2}
          y={by + 2}
          width={bladeW - 4}
          height={bladeH - 4}
          rx={rx - 2}
          fill={`url(#weave-${paddle.id})`}
        />
      )}

      {/* Dynamic diagonal accent stripe */}
      <polygon
        points={`${bx + 5},${by + bladeH * 0.72} ${bx + bladeW - 5},${by + bladeH * 0.56} ${bx + bladeW - 5},${by + bladeH * 0.63} ${bx + 5},${by + bladeH * 0.79}`}
        fill={visuals.accentColor}
        opacity="0.92"
      />

      {/* Top accent bar */}
      <rect x={bx + 10} y={by + 9} width={bladeW - 20} height={3} rx={1.5} fill={visuals.accentColor} />

      {/* Signature Selkirk open-throat cutout */}
      {shape === 'open-throat' && (
        <path
          d={`M 34 ${by + bladeH - 6} L 46 ${by + bladeH - 6} Q 48 ${by + bladeH - 18} 40 ${by + bladeH - 22} Q 32 ${by + bladeH - 18} 34 ${by + bladeH - 6} Z`}
          fill="#0f1c2b"
          stroke={visuals.accentColor}
          strokeWidth="1.2"
        />
      )}

      {/* Subtle brand monogram */}
      <text
        x="40"
        y={by + bladeH * 0.42}
        textAnchor="middle"
        fontSize="8.5"
        fontWeight="800"
        fill={isLight ? '#0f172a' : '#f8fafc'}
        fontFamily="Barlow Condensed, sans-serif"
      >
        {paddle.brand.split(' ')[0].toUpperCase()}
      </text>
    </svg>
  );
}
