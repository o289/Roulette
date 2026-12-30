import type { ReactNode } from "react";
import type { CasinoFloorGameId } from "../../../shared/casino-games.ts";

/** 吹き出しの丸の中に出すマーク。 */
export const GAME_MARKS: Record<CasinoFloorGameId, string> = {
  roulette: "◉",
  "splender-roulette": "◆",
  craps: "⚂",
  blackjack: "♠",
  baccarat: "♦",
  poker: "♣",
  "grand-seven": "7",
};

const GOLD = "#d9b25c";
const RED = "#a3121f";
const INK = "#17120f";
const FELT = "#177a4b";

/** 中心を (x, y) にした、木の縁と緑のフェルトの、角の丸い卓。 */
const capsule = (
  <>
    <rect x="-170" y="-90" width="340" height="180" rx="90" fill="#6b3016" />
    <rect x="-170" y="-90" width="340" height="180" rx="90" fill="none" stroke={GOLD} />
    <rect x="-145" y="-68" width="290" height="136" rx="68" fill={FELT} />
    <rect x="-128" y="-54" width="256" height="108" rx="54" fill="none" stroke="#d9b25c88" />
  </>
);

function Chip({ x, y, color }: { x: number; y: number; color: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r="9" fill={color} />
      <circle r="6" fill="none" stroke="#fff" strokeWidth="2" strokeDasharray="3 3" />
    </g>
  );
}

function Card({ x, y, text }: { x: number; y: number; text: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x="-14" y="-19" width="28" height="38" rx="3" fill="#fbf6ea" stroke="#0005" />
      <text textAnchor="middle" y="5" fontSize="14" fontWeight="700" fill={INK}>
        {text}
      </text>
    </g>
  );
}

function Wheel({ x, r }: { x: number; r: number }) {
  return (
    <g transform={`translate(${x} 0)`}>
      <circle r={r} fill="#4a1f0d" stroke={GOLD} strokeWidth="3" />
      <circle r={r - 11} fill="none" stroke={RED} strokeWidth="13" />
      <circle r={r - 11} fill="none" stroke={INK} strokeWidth="13" strokeDasharray="7 7" />
      <circle r={r - 21} fill="#6b3016" stroke={GOLD} strokeWidth="2" />
      <path d={`M${20 - r} 0H${r - 20}M0 ${20 - r}V${r - 20}`} stroke={GOLD} strokeWidth="4" />
      <circle r="8" fill={GOLD} />
    </g>
  );
}

const gem = (x: number, y: number, color: string) => (
  <path
    key={color}
    d={`M${x - 14} ${y - 3}l7-9h14l7 9-14 15Z`}
    fill={color}
    stroke="#fff"
    strokeWidth="1.5"
  />
);

const die = (x: number, y: number, pips: readonly (readonly [number, number])[]) => (
  <g transform={`translate(${x} ${y})`}>
    <rect x="-13" y="-13" width="26" height="26" rx="5" fill={RED} stroke="#fff8" />
    {pips.map(([px, py]) => (
      <circle key={`${px},${py}`} cx={px} cy={py} r="2.8" fill="#fff" />
    ))}
  </g>
);

const label = (text: string, y: number, size: number, fill = "#e9d9ae") => (
  <text textAnchor="middle" y={y} fontSize={size} letterSpacing="2" fill={fill}>
    {text}
  </text>
);

/** GRAND SEVEN の扇形の7枚。数字、中心の位置、傾き(度)、色。 */
const FAN = [
  ["3", -78, 5.8, -21, "#1d4fb8"],
  ["12", -52, -5.2, -14, "#6b2aa8"],
  ["7", -26, -11.8, -7, "#a3121f"],
  ["0", 0, -14, 0, "#177a4b"],
  ["9", 26, -11.8, 7, "#c2680f"],
  ["5", 52, -5.2, 14, "#0f7f8c"],
  ["11", 78, 5.8, 21, "#b0246b"],
] as const;

const TABLES: Record<CasinoFloorGameId, ReactNode> = {
  roulette: (
    <>
      {capsule}
      <Wheel x={-82} r={64} />
      {Array.from({ length: 24 }, (_, index) => (
        <rect
          key={index}
          x={-2 + (index % 8) * 17}
          y={-50 + Math.floor(index / 8) * 25}
          width="17"
          height="25"
          fill={(index + Math.floor(index / 8)) % 2 ? RED : INK}
          stroke="#e9d9ae"
        />
      ))}
      <rect x="-2" y="30" width="68" height="18" fill={RED} stroke="#e9d9ae" />
      <rect x="66" y="30" width="68" height="18" fill={INK} stroke="#e9d9ae" />
      <Chip x={32} y={-25} color="#1d4fb8" />
      <Chip x={117} y={-30} color="#6b2aa8" />
      <Chip x={83} y={12} color="#e0a816" />
    </>
  ),
  "splender-roulette": (
    <>
      <path d="M-170-45 -120-90H120L170-45V45L120 90H-120L-170 45Z" fill="#6b3016" stroke={GOLD} />
      <path d="M-145-37 -108-68H108L145-37V37L108 68H-108L-145 37Z" fill={FELT} />
      <Wheel x={0} r={52} />
      {gem(-105, -28, "#1e88e5")}
      {gem(-62, -48, "#e0245e")}
      {gem(70, -46, "#8e44d9")}
      {gem(108, 25, "#19b36b")}
      {gem(65, 47, "#f2b01e")}
      <Chip x={-95} y={25} color={RED} />
      <Chip x={105} y={-18} color="#1d4fb8" />
    </>
  ),
  craps: (
    <>
      {capsule}
      {["4", "5", "SIX", "8", "NINE", "10"].map((text, index) => (
        <g key={text} transform={`translate(${-81 + index * 32} -34)`}>
          <rect x="-16" y="-13" width="32" height="26" fill="none" stroke="#e9d9ae" />
          <text textAnchor="middle" y="4" fontSize="11" fill="#e9d9ae">
            {text}
          </text>
        </g>
      ))}
      {die(-20, 6, [
        [-6, -6],
        [6, -6],
        [0, 0],
        [-6, 6],
        [6, 6],
      ])}
      {die(20, 10, [
        [-6, -6],
        [6, 6],
      ])}
      {label("PASS LINE", 46, 18)}
      <Chip x={-118} y={-8} color={RED} />
      <Chip x={118} y={20} color={INK} />
    </>
  ),
  blackjack: (
    <>
      <path d="M-170-70H170A170 165 0 0 1-170-70Z" fill="#6b3016" stroke={GOLD} />
      <path d="M-145-55H145A145 138 0 0 1-145-55Z" fill={FELT} />
      {[-110, -60, 0, 60, 110].map((x) => (
        <circle key={x} cx={x} cy={52 - (x * x) / 260} r="13" fill="none" stroke={GOLD} />
      ))}
      <rect x="-60" y="-68" width="120" height="14" fill={INK} />
      {["#d62b3a", "#19b36b", "#1d4fb8", "#eee", "#d62b3a", "#1d4fb8"].map((color, index) => (
        <circle key={index} cx={-45 + index * 18} cy="-61" r="5" fill={color} />
      ))}
      <Card x={-14} y={-28} text="A♠" />
      <Card x={14} y={-24} text="K♥" />
      {label("BLACKJACK PAYS 3 : 2", 12, 13)}
      <Chip x={-60} y={38} color="#1f8f4e" />
      <Chip x={60} y={38} color={RED} />
    </>
  ),
  baccarat: (
    <>
      {capsule}
      {label("PLAYER", -26, 19, "#9ecbff")}
      {label("TIE 8 : 1", 4, 13)}
      {label("BANKER", 36, 19, "#ffb0a8")}
      <Card x={-108} y={-12} text="9♦" />
      <Card x={-82} y={-8} text="8♣" />
      <Card x={82} y={8} text="6♥" />
      <Card x={108} y={12} text="3♠" />
      <Chip x={72} y={-30} color="#1d4fb8" />
      <Chip x={-72} y={30} color={RED} />
    </>
  ),
  "grand-seven": (
    <>
      {capsule}
      {FAN.map(([text, x, y, angle, color]) => (
        <g key={text} transform={`translate(${x} ${y}) rotate(${angle})`}>
          <rect x="-15" y="-24" width="30" height="48" rx="4" fill="#fbf6ea" stroke="#0006" />
          <rect
            x="-11"
            y="-20"
            width="22"
            height="40"
            rx="3"
            fill="none"
            stroke={color}
            strokeWidth="2"
          />
          <text textAnchor="middle" y="6" fontSize="17" fontWeight="700" fill={color}>
            {text}
          </text>
        </g>
      ))}
      {label("GRAND SEVEN", 50, 22, "#ffe5a2")}
      {/* 山札 */}
      {[0, 3, 6].map((shift) => (
        <rect
          key={shift}
          x={-122 - shift}
          y={2 + shift}
          width="28"
          height="40"
          rx="3"
          fill={RED}
          stroke="#fff"
        />
      ))}
      <Chip x={104} y={26} color="#1d4fb8" />
      <Chip x={122} y={6} color="#e0a816" />
    </>
  ),
  poker: (
    <>
      {capsule}
      {label("TEXAS HOLD’EM", -34, 13)}
      {["10♠", "J♠", "Q♠", "K♠", "A♠"].map((text, index) => (
        <Card key={text} x={-62 + index * 31} y={0} text={text} />
      ))}
      <circle cx="-112" cy="-6" r="11" fill="#fbf6ea" />
      <text x="-112" y="-2" textAnchor="middle" fontSize="11" fontWeight="700" fill={INK}>
        D
      </text>
      <Chip x={-70} y={38} color={INK} />
      <Chip x={-46} y={40} color={RED} />
      <Chip x={-22} y={40} color="#1f8f4e" />
      <rect x="96" y="14" width="26" height="36" rx="3" fill={RED} stroke="#fff" />
    </>
  ),
};

/** 真上から見た卓の絵。中心が原点で、横 340・縦 180 ほどの大きさ。地図と説明画面で使う。 */
export function TableArt({ gameId }: { gameId: CasinoFloorGameId }) {
  return <g fontFamily="Georgia, 'Times New Roman', serif">{TABLES[gameId]}</g>;
}
