import { DIR_DOWN, DIR_LEFT, DIR_RIGHT, DIR_UP } from '../logic/wozzleEngine';

interface PieceIconProps {
  mask: number;
  size?: number;
  color?: string;
  highlight?: string;
  className?: string;
}

export function PieceIcon({
  mask,
  size = 28,
  color = '#706deb',
  highlight = '#75cec8',
  className = '',
}: PieceIconProps) {
  const m = mask & 0x0f;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      className={className}
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="4" fill="#080c16" />
      {m === 0 ? (
        <circle cx="16" cy="16" r="2" fill="#334155" />
      ) : (
        <>
          <rect x="11" y="11" width="10" height="10" rx="2" fill={color} />
          {(m & DIR_UP) !== 0 && <rect x="11" y="0" width="10" height="16" fill={color} />}
          {(m & DIR_RIGHT) !== 0 && <rect x="16" y="11" width="16" height="10" fill={color} />}
          {(m & DIR_DOWN) !== 0 && <rect x="11" y="16" width="10" height="16" fill={color} />}
          {(m & DIR_LEFT) !== 0 && <rect x="0" y="11" width="16" height="10" fill={color} />}

          {/* C64-style top-left bevel highlight */}
          {(m & DIR_UP) !== 0 && <rect x="12" y="0" width="2.5" height="14" fill={highlight} />}
          {(m & DIR_LEFT) !== 0 && <rect x="0" y="12" width="14" height="2.5" fill={highlight} />}
          {(m & DIR_RIGHT) !== 0 && <rect x="14" y="12" width="18" height="2.5" fill={highlight} />}
          {(m & DIR_DOWN) !== 0 && <rect x="12" y="14" width="2.5" height="18" fill={highlight} />}
          <circle cx="16" cy="16" r="2.2" fill={highlight} />
        </>
      )}
    </svg>
  );
}
