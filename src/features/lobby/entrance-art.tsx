import { GlowGradient, GoldGradient, Plant } from "./casino-decor.tsx";

const gold = "url(#casino-gold)";

/** 電球の付いた看板。 */
export function Sign({ text, y, width }: { text: string; y: number; width: number }) {
  const left = 800 - width / 2;
  return (
    <g>
      <rect
        x={left}
        y={y}
        width={width}
        height="86"
        rx="43"
        fill="#2a0b14"
        stroke={gold}
        strokeWidth="6"
      />
      {Array.from({ length: Math.floor((width - 80) / 32) + 1 }, (_, index) => (
        <g key={index} fill="#ffe9ae">
          <circle cx={left + 40 + index * 32} cy={y} r="4.5" />
          <circle cx={left + 40 + index * 32} cy={y + 86} r="4.5" />
        </g>
      ))}
      <text
        x="800"
        y={y + 60}
        textAnchor="middle"
        fontSize="48"
        letterSpacing="7"
        fill="#f6dc97"
        fontFamily="Georgia, 'Times New Roman', serif"
      >
        {text}
      </text>
    </g>
  );
}

export function Lamp({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <circle r="66" fill="url(#casino-glow)" />
      <path d="M-7-19H6L12 1 6 20H-6L-12 0Z" fill="#ffe4a0" />
    </g>
  );
}

function Pillar({ x }: { x: number }) {
  return (
    <g>
      <rect x={x} y="140" width="56" height="610" fill="#2a0b14" stroke={gold} strokeWidth="2" />
      <rect x={x - 12} y="130" width="80" height="28" rx="4" fill={gold} />
      <rect x={x - 12} y="730" width="80" height="32" rx="4" fill={gold} />
    </g>
  );
}

function Door({ x, side }: { x: number; side: "left" | "right" }) {
  return (
    <g className="casino-entry-door" data-side={side}>
      <rect x={x} y="214" width="219" height="548" fill="#6d1322" stroke={gold} strokeWidth="6" />
      {[237, 410, 582].map((y) => (
        <g key={y} fill="none" stroke={gold}>
          <rect x={x + 22} y={y} width="175" height="150" rx="8" strokeWidth="5" />
          <path d={`M${x + 110} ${y + 18}l70 57-70 57-70-57Z`} strokeWidth="2" opacity="0.7" />
        </g>
      ))}
      <rect
        x={side === "left" ? x + 188 : x + 17}
        y="505"
        width="14"
        height="56"
        rx="7"
        fill={gold}
      />
    </g>
  );
}

function Pole({ x, y }: { x: number; y: number }) {
  return (
    <g fill={gold}>
      <ellipse cx={x} cy={y + 68} rx="20" ry="8" />
      <rect x={x - 5} y={y} width="10" height="68" />
      <circle cx={x} cy={y} r="11" />
    </g>
  );
}

/** 正面から見たカジノの入口。扉を押すと `onDoor` を呼ぶ。 */
export function EntranceArt({ onDoor }: { onDoor(): void }) {
  return (
    <svg className="casino-entry-art" viewBox="0 0 1600 900" aria-hidden="true">
      <defs>
        <GoldGradient />
        <GlowGradient />
        <pattern id="casino-wall" width="90" height="90" patternUnits="userSpaceOnUse">
          <rect width="90" height="90" fill="#49101f" />
          <path d="M45 10Q75 45 45 80Q15 45 45 10Z" fill="none" stroke="#6e3128" strokeWidth="3" />
        </pattern>
        <pattern id="casino-rug" width="72" height="72" patternUnits="userSpaceOnUse">
          <rect width="72" height="72" fill="#7d1526" />
          <path d="M36 4 68 36 36 68 4 36Z" fill="#8c1b2d" stroke="#b9773c" />
          <circle cx="36" cy="36" r="7" fill="none" stroke="#b9773c" strokeWidth="3" />
        </pattern>
      </defs>
      <rect x="-800" y="762" width="3200" height="600" fill="#1c0a12" />
      <rect
        x="212"
        y="87"
        width="1176"
        height="675"
        fill="url(#casino-wall)"
        stroke={gold}
        strokeWidth="6"
      />
      {[250, 412, 1132, 1294].map((x) => (
        <Pillar key={x} x={x} />
      ))}
      <path
        d="M537 762V470a263 235 0 0 1 526 0V762Z"
        fill="#1b050b"
        stroke={gold}
        strokeWidth="15"
      />
      <Sign text="VIP CASINO" y={62} width={652} />
      <path d="M578 214a222 48 0 0 1 444 0Z" fill="#2a0b14" stroke={gold} strokeWidth="4" />
      <text x="803" y="204" textAnchor="middle" fontSize="26" letterSpacing="7" fill="#f6dc97">
        VIP
      </text>
      {/* 扉が開くと見える、奥の明かり。 */}
      <rect x="578" y="214" width="444" height="548" fill="#3b0f16" />
      <circle cx="800" cy="470" r="220" fill="url(#casino-glow)" />
      <g className="casino-entry-doors" onClick={onDoor}>
        <Door x={578} side="left" />
        <Door x={803} side="right" />
      </g>
      <Lamp x={355} y={262} scale={0.95} />
      <Lamp x={1245} y={262} scale={0.95} />
      <Lamp x={502} y={370} scale={1.2} />
      <Lamp x={1097} y={370} scale={1.2} />
      <path d="M650 762H952L1130 905H474Z" fill="url(#casino-rug)" stroke={gold} strokeWidth="6" />
      <Pole x={587} y={745} />
      <Pole x={525} y={800} />
      <Pole x={1013} y={745} />
      <Pole x={1075} y={800} />
      <path
        d="M587 748Q556 800 525 803M1013 748Q1044 800 1075 803"
        fill="none"
        stroke="#c3162a"
        strokeWidth="9"
      />
      <Plant x={375} y={752} scale={1.6} />
      <Plant x={1225} y={752} scale={1.6} />
    </svg>
  );
}
