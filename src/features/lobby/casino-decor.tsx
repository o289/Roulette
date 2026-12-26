import "../../styles/casino-decor.css";

/** カジノの2Dの絵(地図、入口、受付)で共通の飾り。 */

/** 金色の塗り。`fill="url(#casino-gold)"` で使う。絵の `<defs>` の中に1つ置く。 */
export function GoldGradient() {
  return (
    <linearGradient id="casino-gold" x1="0" x2="1" y1="0" y2="1">
      <stop offset="0" stopColor="#f6dc97" />
      <stop offset="0.5" stopColor="#c59a43" />
      <stop offset="1" stopColor="#8a6428" />
    </linearGradient>
  );
}

/** ランプのまわりの明かり。`fill="url(#casino-glow)"` で使う。 */
export function GlowGradient() {
  return (
    <radialGradient id="casino-glow">
      <stop offset="0" stopColor="#ffd98a" stopOpacity="0.75" />
      <stop offset="1" stopColor="#ffd98a" stopOpacity="0" />
    </radialGradient>
  );
}

/** 入口と受付の、壁の柄(`url(#casino-wall)`)と絨毯の柄(`url(#casino-rug)`)。 */
export function WallAndRugPatterns() {
  return (
    <>
      <pattern id="casino-wall" width="90" height="90" patternUnits="userSpaceOnUse">
        <rect width="90" height="90" fill="#49101f" />
        <path d="M45 10Q75 45 45 80Q15 45 45 10Z" fill="none" stroke="#6e3128" strokeWidth="3" />
      </pattern>
      <pattern id="casino-rug" width="72" height="72" patternUnits="userSpaceOnUse">
        <rect width="72" height="72" fill="#7d1526" />
        <path d="M36 4 68 36 36 68 4 36Z" fill="#8c1b2d" stroke="#b9773c" />
        <circle cx="36" cy="36" r="7" fill="none" stroke="#b9773c" strokeWidth="3" />
      </pattern>
    </>
  );
}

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
        stroke="url(#casino-gold)"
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

/** 金色の鉢の植物。原点は鉢の中ほど。 */
export function Plant({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <ellipse cy="12" rx="28" ry="12" fill="#0006" />
      {[-70, -38, -12, 12, 38, 70].map((angle) => (
        <path
          key={angle}
          d="M0 0Q-13-30 0-68Q13-30 0 0Z"
          fill={angle % 2 ? "#1f7a44" : "#2c9657"}
          transform={`translate(0 -18) rotate(${angle})`}
        />
      ))}
      <path d="M-20-20H20L12 12H-12Z" fill="url(#casino-gold)" />
    </g>
  );
}

/** 夜空の小さな光(位置の割合と大きさ)。 */
const STARS = Array.from({ length: 70 }, (_, index) => ({
  left: (index * 61.8) % 100,
  top: (index * 37.3 + (index % 7) * 11) % 100,
  size: 1 + (index % 3),
}));

export function StarrySky() {
  return (
    <div className="casino-sky" aria-hidden="true">
      {STARS.map(({ left, top, size }, index) => (
        <i key={index} style={{ left: `${left}%`, top: `${top}%`, width: size, height: size }} />
      ))}
    </div>
  );
}
