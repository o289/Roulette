import { CASINO_FLOOR_GAMES } from "../../../shared/casino-games.ts";
import { TableArt } from "./casino-table-art.tsx";

/** 地図の座標は、横 1600・縦 900。 */
const WIDTH = 1600;
const HEIGHT = 900;

/** 夜空の小さな光(位置の割合と大きさ)。 */
const STARS = Array.from({ length: 70 }, (_, index) => ({
  left: (index * 61.8) % 100,
  top: (index * 37.3 + (index % 7) * 11) % 100,
  size: 1 + (index % 3),
}));

/** 奥の2辺の壁に立てるランプ(左の辺の位置。右の辺は左右を反転する)。 */
const LAMPS = [
  [106, 438],
  [195, 386],
  [286, 334],
  [375, 282],
  [465, 230],
  [555, 178],
  [645, 126],
  [734, 75],
] as const;

const PLANTS = [
  [303, 450],
  [330, 568],
  [347, 701],
  [800, 840],
  [1297, 450],
  [1253, 722],
] as const;

export function StarrySky() {
  return (
    <div className="casino-map-sky" aria-hidden="true">
      {STARS.map(({ left, top, size }, index) => (
        <i key={index} style={{ left: `${left}%`, top: `${top}%`, width: size, height: size }} />
      ))}
    </div>
  );
}

function Plant({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <ellipse cy="12" rx="28" ry="12" fill="#0006" />
      {[-70, -38, -12, 12, 38, 70].map((angle) => (
        <path
          key={angle}
          d="M0 0Q-13-30 0-68Q13-30 0 0Z"
          fill={angle % 2 ? "#1f7a44" : "#2c9657"}
          transform={`translate(0 -18) rotate(${angle})`}
        />
      ))}
      <path d="M-20-20H20L12 12H-12Z" fill="url(#casino-map-gold)" />
    </g>
  );
}

function Fountain() {
  return (
    <g transform="translate(1270 572)">
      <ellipse cy="10" rx="106" ry="62" fill="#8a6428" />
      <ellipse rx="106" ry="62" fill="url(#casino-map-gold)" />
      <ellipse rx="90" ry="50" fill="#1b8fb8" />
      <ellipse rx="40" ry="20" fill="url(#casino-map-gold)" />
      <rect x="-7" y="-55" width="14" height="55" fill="url(#casino-map-gold)" />
      <ellipse cy="-55" rx="24" ry="10" fill="url(#casino-map-gold)" />
      <path
        d="M0-68Q-48-80-72-14M0-68Q-30-82-46-16M0-68Q-10-84-20-16M0-68Q10-84 20-16M0-68Q30-82 46-16M0-68Q48-80 72-14"
        fill="none"
        stroke="#d5f4ff"
        strokeWidth="3"
        opacity="0.8"
      />
    </g>
  );
}

/** 斜め上から見た床、壁、飾りと、6つの卓。押せるものはない。 */
export function CasinoMapBackdrop() {
  return (
    <svg className="casino-map-art" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true">
      <defs>
        <linearGradient id="casino-map-gold" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#f6dc97" />
          <stop offset="0.5" stopColor="#c59a43" />
          <stop offset="1" stopColor="#8a6428" />
        </linearGradient>
        <radialGradient id="casino-map-glow">
          <stop offset="0" stopColor="#ffd98a" stopOpacity="0.75" />
          <stop offset="1" stopColor="#ffd98a" stopOpacity="0" />
        </radialGradient>
        <pattern id="casino-map-carpet" width="88" height="52" patternUnits="userSpaceOnUse">
          <rect width="88" height="52" fill="#7d1526" />
          <path d="M0 0H44V26H0ZM44 26H88V52H44Z" fill="#8c1b2d" stroke="#b9773c" />
          <circle cx="66" cy="13" r="6" fill="none" stroke="#b9773c" strokeWidth="3" />
          <path d="M17 34h10l-10 10h10Z" fill="#b9773c" />
        </pattern>
      </defs>
      <path d="M0 462 800 0V90L0 552Z" fill="#5c1a2b" stroke="#d9b25c" strokeWidth="3" />
      <path d="M800 0 1600 462V552L800 90Z" fill="#491122" stroke="#d9b25c" strokeWidth="3" />
      <path d="M0 552 800 1014 1600 552V580L800 1042 0 580Z" fill="#3a0a12" />
      <path
        d="M800 90 1600 552 800 1014 0 552Z"
        fill="url(#casino-map-carpet)"
        stroke="url(#casino-map-gold)"
        strokeWidth="10"
      />
      {LAMPS.flatMap(([x, y]) => [x, WIDTH - x].map((lampX) => [lampX, y] as const)).map(
        ([x, y]) => (
          <g key={`${x},${y}`} transform={`translate(${x} ${y})`}>
            <path d="M0 0V48" stroke="#d9b25c" strokeWidth="3" />
            <circle r="26" fill="url(#casino-map-glow)" />
            <circle r="6" fill="#ffe9ae" />
          </g>
        ),
      )}
      {PLANTS.map(([x, y]) => (
        <Plant key={`${x},${y}`} x={x} y={y} />
      ))}
      <Fountain />
      {CASINO_FLOOR_GAMES.map(({ id, placement, enterable }) => {
        const x = (placement.left / 100) * WIDTH;
        const y = (placement.top / 100) * HEIGHT;
        return (
          <g key={id} transform={`translate(${x} ${y})`}>
            <ellipse
              rx="174"
              ry="92"
              transform="rotate(13)"
              fill="#2a060c99"
              stroke="url(#casino-map-gold)"
              strokeWidth="5"
            />
            {[
              [-112, -8],
              [-52, 30],
              [8, 66],
              [52, -62],
              [112, -28],
            ].map(([chairX, chairY]) => (
              <ellipse
                key={chairX}
                cx={chairX}
                cy={chairY}
                rx="17"
                ry="11"
                fill="#a5722f"
                stroke="#4a2410"
                strokeWidth="4"
              />
            ))}
            <g className={enterable ? undefined : "casino-map-closed"}>
              {/* 同じ形を下にずらして暗くし、卓の厚みにする。 */}
              <g
                transform="translate(0 10) matrix(0.62 0.36 -0.5 0.29 0 0)"
                filter="brightness(0.4)"
              >
                <TableArt gameId={id} />
              </g>
              <g transform="matrix(0.62 0.36 -0.5 0.29 0 0)">
                <TableArt gameId={id} />
              </g>
            </g>
          </g>
        );
      })}
    </svg>
  );
}
