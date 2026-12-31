import {
  WallAndRugPatterns,
  GlowGradient,
  GoldGradient,
  Lamp,
  Plant,
  Sign,
} from "./casino-decor.tsx";

const gold = "url(#casino-gold)";

/** 正面から見た受付。押せるものは、この絵の上に重ねる札だけ。 */
export function ReceptionArt() {
  return (
    <svg className="casino-entry-art" viewBox="0 0 1600 900" aria-hidden="true">
      <defs>
        <GoldGradient />
        <GlowGradient />
        <WallAndRugPatterns />
        <linearGradient id="casino-counter" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#6b3016" />
          <stop offset="1" stopColor="#33150a" />
        </linearGradient>
      </defs>
      <rect x="-800" y="-600" width="3200" height="710" fill="#1b050b" />
      <rect x="-800" y="108" width="3200" height="480" fill="url(#casino-wall)" />
      <rect x="-800" y="108" width="3200" height="6" fill={gold} />
      <rect x="-800" y="587" width="3200" height="900" fill="url(#casino-rug)" />
      <Sign text="RECEPTION" y={145} width={550} />
      <path
        d="M639 520V380a161 118 0 0 1 322 0V520Z"
        fill="#1b050b"
        stroke={gold}
        strokeWidth="10"
      />
      <circle cx="800" cy="412" r="66" fill="#2a0b14" stroke={gold} strokeWidth="6" />
      <text x="800" y="440" textAnchor="middle" fontSize="78" fill="#f6dc97">
        ♛
      </text>
      <Lamp x={150} y={371} />
      <Lamp x={412} y={306} scale={1.45} />
      <Lamp x={1188} y={306} scale={1.45} />
      <Lamp x={1450} y={371} />
      <rect
        x="312"
        y="530"
        width="976"
        height="233"
        rx="14"
        fill="url(#casino-counter)"
        stroke={gold}
        strokeWidth="7"
      />
      {[350, 502, 654, 808, 960, 1112].map((x) => (
        <rect
          key={x}
          x={x}
          y="570"
          width="135"
          height="158"
          rx="10"
          fill="none"
          stroke={gold}
          strokeWidth="2"
          opacity="0.7"
        />
      ))}
      <rect x="288" y="505" width="1024" height="37" rx="9" fill={gold} />
      <Plant x={175} y={790} scale={1.9} />
      <Plant x={1425} y={790} scale={1.9} />
    </svg>
  );
}
