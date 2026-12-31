import { useState } from "react";
import type { NpcRoster } from "../../../../../shared/games/common/npc.ts";
import type {
  AssetPoint,
  DeathmatchStatistics,
} from "../../../../../shared/games/roulette/public-room-state.ts";
import {
  CHIP_OWNERS,
  type ChipOwner,
} from "../../../../../shared/games/common/state/chip-model.ts";
import { playerLabel } from "../../../common/player-label.ts";

const format = new Intl.NumberFormat("ja-JP");
const width = 750;
const height = 230;
const left = 108;
const right = 720;
const top = 16;
const bottom = 195;
const paths = ["none", "9 4", "2 4", "8 3 2 3", "4 4", "11 3 2 3"];
const lineColors: Record<ChipOwner, string> = {
  red: "#ed7775",
  blue: "#7cb1ed",
  green: "#6fcb91",
  black: "#c7c2b6",
  gold: "#f3c96f",
  purple: "#c895ea",
};

export function AssetHistory({
  statistics,
  rounds,
  npcs,
}: {
  statistics: DeathmatchStatistics;
  rounds: number;
  npcs?: NpcRoster;
}) {
  const [focused, setFocused] = useState<{ owner: ChipOwner; point: AssetPoint }>();
  const rows = Object.entries(statistics.series) as [ChipOwner, readonly AssetPoint[]][];
  const maximum = rows.reduce(
    (largest, [, points]) => points.reduce((max, point) => Math.max(max, point.assets), largest),
    1,
  );
  const step = 10 ** Math.floor(Math.log10(maximum));
  const yMax = Math.ceil(maximum / step) * step;
  const xMax = Math.max(1, rounds);
  const x = (round: number) => left + (round / xMax) * (right - left);
  const y = (assets: number) => bottom - (assets / yMax) * (bottom - top);
  const labels = [
    ...new Set([0, Math.round(xMax * 0.25), Math.round(xMax * 0.5), Math.round(xMax * 0.75), xMax]),
  ];

  return (
    <section className="match-history" aria-label="資産推移">
      <h3>資産推移</h3>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="group"
        aria-label="プレイヤー別資産推移の折れ線グラフ"
      >
        {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
          const value = Math.round(yMax * fraction);
          return (
            <g key={fraction}>
              <line x1={left} x2={right} y1={y(value)} y2={y(value)} />
              <text x={left - 10} y={y(value) + 4} textAnchor="end">
                {format.format(value)}
              </text>
            </g>
          );
        })}
        {labels.map((round) => (
          <text key={round} x={x(round)} y={bottom + 23} textAnchor="middle">
            {round === 0 ? "開始" : `R${round}`}
          </text>
        ))}
        {rows.map(([owner, points], index) => (
          <g key={owner} style={{ color: lineColors[owner] }}>
            <path
              d={points
                .map((point, position) => {
                  const connected = position > 0 && points[position - 1].round === point.round - 1;
                  return `${connected ? "L" : "M"}${x(point.round)},${y(point.assets)}`;
                })
                .join(" ")}
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeDasharray={paths[index]}
            />
            {points.map((point) => {
              const label = `${playerLabel(owner, npcs?.[owner])} · ${point.round === 0 ? "開始時" : `ラウンド ${point.round}`} · ${format.format(point.assets)}`;
              return (
                <circle
                  key={point.round}
                  cx={x(point.round)}
                  cy={y(point.assets)}
                  r="4"
                  fill="currentColor"
                  tabIndex={0}
                  aria-label={label}
                  onPointerEnter={() => setFocused({ owner, point })}
                  onPointerLeave={() => setFocused(undefined)}
                  onFocus={() => setFocused({ owner, point })}
                  onBlur={() => setFocused(undefined)}
                >
                  <title>{label}</title>
                </circle>
              );
            })}
          </g>
        ))}
      </svg>
      <p className="match-history-point" aria-live="polite">
        {focused
          ? `${playerLabel(focused.owner, npcs?.[focused.owner])} · ${focused.point.round ? `ラウンド ${focused.point.round}` : "開始時"} · ${format.format(focused.point.assets)}`
          : "グラフの点を選ぶと資産額を表示します"}
      </p>
      <ul>
        {rows.map(([owner]) => (
          <li key={owner}>
            <i style={{ background: lineColors[owner], borderColor: CHIP_OWNERS[owner].color }} />
            {playerLabel(owner, npcs?.[owner])}
          </li>
        ))}
      </ul>
    </section>
  );
}
