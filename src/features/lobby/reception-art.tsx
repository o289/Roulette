import { GlowGradient, GoldGradient, Plant } from "./casino-decor.tsx";
import { Lamp, Sign } from "./entrance-art.tsx";

const gold = "url(#casino-gold)";

/** 正面から見た受付。押せるものは、この絵の上に重ねる札だけ。 */
export function ReceptionArt() {
  return (
    <svg className="casino-entry-art" viewBox="0 0 1600 900" aria-hidden="true">
      <defs>
        <GoldGradient />
        <GlowGradient />
        <pattern id="casino-reception-wall" width="90" height="90" patternUnits="userSpaceOnUse">
          <rect width="90" height="90" fill="#49101f" />
          <path d="M45 10Q75 45 45 80Q15 45 45 10Z" fill="none" stroke="#6e3128" strokeWidth="3" />
        </pattern>
        <pattern id="casino-reception-rug" width="72" height="72" patternUnits="userSpaceOnUse">
          <rect width="72" height="72" fill="#7d1526" />
          <path d="M36 4 68 36 36 68 4 36Z" fill="#8c1b2d" stroke="#b9773c" />
          <circle cx="36" cy="36" r="7" fill="none" stroke="#b9773c" strokeWidth="3" />
        </pattern>
      </defs>
      <rect x="-800" y="-600" width="3200" height="710" fill="#1b050b" />
      <rect x="-800" y="108" width="3200" height="480" fill="url(#casino-reception-wall)" />
      <rect x="-800" y="108" width="3200" height="6" fill={gold} />
      <rect x="-800" y="587" width="3200" height="900" fill="url(#casino-reception-rug)" />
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
        fill="#4a1f0d"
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
