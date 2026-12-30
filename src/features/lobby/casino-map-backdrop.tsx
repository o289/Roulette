import { CASINO_FLOOR_GAMES } from "../../../shared/casino-games.ts";
import { GlowGradient, GoldGradient, Plant } from "./casino-decor.tsx";
import { TableArt } from "./casino-table-art.tsx";

/** 地図の座標は、横 2600・縦 1650。 */
export const MAP_WIDTH = 2600;
export const MAP_HEIGHT = 1650;

/** 奥の2辺の壁に立てるランプ(左の辺の位置。右の辺は左右を反転する)。 */
const LAMPS = [
  [117, 777],
  [228, 713],
  [338, 650],
  [449, 586],
  [559, 522],
  [670, 458],
  [781, 394],
  [891, 330],
  [1002, 266],
  [1112, 203],
  [1223, 139],
] as const;

const PLANTS = [
  [1300, 250],
  [190, 870],
  [2410, 870],
  [1300, 1500],
  [1180, 1300],
  [1420, 1300],
  [940, 870],
  [1660, 870],
] as const;

function Fountain() {
  return (
    <g transform="translate(1300 870)">
      <ellipse cy="10" rx="106" ry="62" fill="#8a6428" />
      <ellipse rx="106" ry="62" fill="url(#casino-gold)" />
      <ellipse rx="90" ry="50" fill="#1b8fb8" />
      <ellipse rx="40" ry="20" fill="url(#casino-gold)" />
      <rect x="-7" y="-55" width="14" height="55" fill="url(#casino-gold)" />
      <ellipse cy="-55" rx="24" ry="10" fill="url(#casino-gold)" />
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

/** 斜め上から見た床、壁、飾りと、7つの卓。押せるものはない。 */
export function CasinoMapBackdrop() {
  return (
    <svg className="casino-map-art" viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`} aria-hidden="true">
      <defs>
        <GoldGradient />
        <GlowGradient />
        <pattern id="casino-map-carpet" width="88" height="52" patternUnits="userSpaceOnUse">
          <rect width="88" height="52" fill="#7d1526" />
          <path d="M0 0H44V26H0ZM44 26H88V52H44Z" fill="#8c1b2d" stroke="#b9773c" />
          <circle cx="66" cy="13" r="6" fill="none" stroke="#b9773c" strokeWidth="3" />
          <path d="M17 34h10l-10 10h10Z" fill="#b9773c" />
        </pattern>
      </defs>
      <path d="M40 780 1300 52V142L40 870Z" fill="#5c1a2b" stroke="#d9b25c" strokeWidth="3" />
      <path d="M1300 52 2560 780V870L1300 142Z" fill="#491122" stroke="#d9b25c" strokeWidth="3" />
      <path d="M40 870 1300 1598 2560 870V898L1300 1626 40 898Z" fill="#3a0a12" />
      <path
        d="M1300 142 2560 870 1300 1598 40 870Z"
        fill="url(#casino-map-carpet)"
        stroke="url(#casino-gold)"
        strokeWidth="10"
      />
      {LAMPS.flatMap(([x, y]) => [x, MAP_WIDTH - x].map((lampX) => [lampX, y] as const)).map(
        ([x, y]) => (
          <g key={`${x},${y}`} transform={`translate(${x} ${y})`}>
            <path d="M0 0V48" stroke="#d9b25c" strokeWidth="3" />
            <circle r="26" fill="url(#casino-glow)" />
            <circle r="6" fill="#ffe9ae" />
          </g>
        ),
      )}
      {PLANTS.map(([x, y]) => (
        <Plant key={`${x},${y}`} x={x} y={y} />
      ))}
      <Fountain />
      {CASINO_FLOOR_GAMES.map(({ id, placement, enterable }) => {
        const x = (placement.left / 100) * MAP_WIDTH;
        const y = (placement.top / 100) * MAP_HEIGHT;
        return (
          <g key={id} transform={`translate(${x} ${y})`}>
            <ellipse
              rx="174"
              ry="92"
              transform="rotate(13)"
              fill="#2a060c99"
              stroke="url(#casino-gold)"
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
