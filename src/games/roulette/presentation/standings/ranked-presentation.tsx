import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type {
  Standing,
  StandingsPresentation,
} from "../../../../../shared/games/roulette/modes/standings.ts";
import type { DeathmatchState } from "../../../../../shared/games/roulette/public-room-state.ts";
import {
  CHIP_AMOUNT_UNIT,
  CHIP_OWNERS,
  type ChipOwner,
} from "../../../../../shared/games/common/state/chip-model.ts";
import { playerLabel } from "../../../common/player-label.ts";
import "../../../../styles/ranked-presentation.css";
import { serverNow } from "../../../../network/server-clock.ts";

const format = new Intl.NumberFormat("ja-JP");
const signed = new Intl.NumberFormat("ja-JP", {
  signDisplay: "exceptZero",
  maximumFractionDigits: 1,
});

function cue(audio: AudioContext | null | undefined, theme: "leader" | "finalRound") {
  if (!audio || audio.state !== "running" || document.hidden) return;
  const pitches = theme === "leader" ? [523.25, 659.25, 783.99] : [196, 293.66, 392, 587.33];
  const now = audio.currentTime;
  const voices = pitches.map((pitch, index) => {
    const start = now + index * 0.09;
    const note = audio.createOscillator();
    const gain = audio.createGain();
    note.type = "triangle";
    note.frequency.value = pitch;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.041, start + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.42);
    note.connect(gain).connect(audio.destination);
    note.start(start);
    note.stop(start + 0.43);
    note.onended = () => {
      note.disconnect();
      gain.disconnect();
    };
    return { note, gain };
  });
  return () =>
    voices.forEach(({ note, gain }) => {
      note.disconnect();
      gain.disconnect();
    });
}

function useCue(event: StandingsPresentation | undefined, audio: AudioContext | null | undefined) {
  const played = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (
      !event ||
      (event.kind === "standings" && !event.newLeader) ||
      serverNow() - event.startsAt > 500
    )
      return;
    const key = event.kind + ":" + event.id;
    if (played.current === key) return;
    played.current = key;
    let stop: (() => void) | undefined;
    try {
      stop = cue(audio, event.kind === "standings" ? "leader" : "finalRound");
    } catch {
      return;
    }
    const silence = () => {
      if (document.hidden) stop?.();
    };
    document.addEventListener("visibilitychange", silence);
    return () => {
      document.removeEventListener("visibilitychange", silence);
      stop?.();
    };
  }, [event, audio]);
}

export function FinalRoundBanner({
  event,
  audio,
}: {
  event: Extract<StandingsPresentation, { kind: "finalRound" }>;
  audio?: AudioContext | null;
}) {
  useCue(event, audio);
  return (
    <aside className="ranked-round-banner" role="status" aria-label="FINAL ROUND">
      <strong>FINAL ROUND</strong>
    </aside>
  );
}

export function RankedLeaderboard({
  match,
  owner,
  visible,
  audio,
}: {
  match: DeathmatchState;
  owner: ChipOwner;
  visible: boolean;
  audio?: AudioContext | null;
}) {
  const [expanded, setExpanded] = useState(true);
  const [progress, setProgress] = useState(1);
  const rows = useRef(new Map<ChipOwner, HTMLLIElement>());
  const competition = match.competition!;
  const { standings, presentation } = competition;
  const event = visible && presentation?.kind === "standings" ? presentation : undefined;
  useCue(event, audio);

  useLayoutEffect(() => {
    if (!event || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setProgress(1);
      return;
    }
    const duration = 650;
    const sync = () => Math.max(0, Math.min(1, (serverNow() - event.startsAt) / duration));
    const first = sync();
    setProgress(first);
    if (first >= 1) return;
    const animations: Animation[] = [];
    if (expanded) {
      standings.forEach(({ owner: seat }, index) => {
        const before = event.previous.findIndex((row) => row.owner === seat);
        const row = rows.current.get(seat);
        if (row && before !== -1 && before !== index) {
          const distance = (before - index) * (row.offsetHeight + 5);
          animations.push(
            row.animate([{ transform: "translateY(" + distance + "px)" }, { transform: "none" }], {
              easing: "ease-out",
              duration: duration * (1 - first),
            }),
          );
        }
      });
    }
    let frame = 0;
    const update = () => {
      const fraction = sync();
      setProgress(fraction);
      if (fraction < 1) frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    return () => {
      cancelAnimationFrame(frame);
      animations.forEach((animation) => animation.cancel());
    };
  }, [event, expanded, standings]);

  if (!visible) return null;
  const own = standings.find((entry) => entry.owner === owner);
  const leader = standings[0];
  const maximum = Math.max(1, leader?.assets ?? 0);
  const delta = leader && own ? Math.max(0, leader.assets - own.assets) : undefined;
  return (
    <aside className="ranked-leaderboard" aria-label="順位表">
      <header>
        <strong>LEADERBOARD</strong>
        <span>
          ROUND {match.roundNumber}
          {competition.roundLimit !== undefined && " / " + competition.roundLimit}
        </span>
      </header>
      <button
        className="ranked-toggle"
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? "順位表を折りたたむ" : "順位表を展開する"}
      </button>
      {expanded ? (
        <ol>
          {standings.map((row) => {
            const previous = event?.previous.find((before) => before.owner === row.owner);
            // 増減する途中の値は2.5単位にし、最後は実際の金額にする。
            const amount =
              previous && progress < 1
                ? Math.round(
                    (previous.assets + (row.assets - previous.assets) * progress) /
                      CHIP_AMOUNT_UNIT,
                  ) * CHIP_AMOUNT_UNIT
                : row.assets;
            const movement = previous ? previous.rank - row.rank : 0;
            const lead = event?.newLeader === row.owner;
            return (
              <li
                key={row.owner}
                className={row.eliminated ? "is-eliminated" : lead ? "is-new-leader" : undefined}
                ref={(node) => {
                  if (node) rows.current.set(row.owner, node);
                  else rows.current.delete(row.owner);
                }}
                style={{ "--player-color": CHIP_OWNERS[row.owner].color } as CSSProperties}
              >
                <div>
                  <span>{row.rank}</span>
                  <i />
                  <span>
                    {playerLabel(row.owner, match.npcs?.[row.owner], false)}
                    {row.owner === owner && "（自分）"}
                  </span>
                  {movement !== 0 && (
                    <em aria-label={movement > 0 ? "順位上昇" : "順位下降"}>
                      {movement > 0 ? "↑" : "↓"}
                      {Math.abs(movement)}
                    </em>
                  )}
                  {lead && <small role="status">NEW LEADER</small>}
                  <b>{format.format(amount)}</b>
                </div>
                {row.eliminated ? (
                  <small>ELIMINATED</small>
                ) : (
                  <span className="ranked-assets-bar">
                    <i style={{ width: Math.min(100, (amount / maximum) * 100) + "%" }} />
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      ) : (
        own && (
          <p>
            {own.rank}位{own.eliminated && " · ELIMINATED"}
          </p>
        )
      )}
      {delta !== undefined && <p>首位との差 {format.format(delta)}</p>}
    </aside>
  );
}

export function RankedResultDetails({
  match,
  statistics,
}: {
  match: DeathmatchState;
  statistics?: { maxPayout: number };
}) {
  const competition = match.competition!;
  const { standings, initialFunds, settledRounds, roundLimit, jewels, targetAssets } = competition;
  const totalBet = standings.reduce((total, row) => total + row.totalBet, 0);
  const label = (row: Standing) => playerLabel(row.owner, match.npcs?.[row.owner], false);
  return (
    <>
      <p className="ranked-result-rounds">
        {settledRounds}
        {roundLimit !== undefined && " / " + roundLimit} ROUNDS
      </p>
      {targetAssets !== undefined && (
        <p className="ranked-result-rounds">目標資産額 {format.format(targetAssets)}</p>
      )}
      {jewels && (
        <p className="ranked-result-rounds">
          宝石の出現 {jewels.count} / {jewels.target}
        </p>
      )}
      <table className="match-results-table ranked-results-table" aria-label="最終順位">
        <thead>
          <tr>
            <th scope="col">順位</th>
            <th scope="col">プレイヤー</th>
            <th scope="col">最終資産</th>
            <th scope="col">増減額</th>
            <th scope="col">増減率</th>
            <th scope="col">累計BET</th>
          </tr>
        </thead>
        <tbody>
          {standings.map((row) => {
            const change = row.assets - initialFunds;
            return (
              <tr key={row.owner} className={row.eliminated ? "is-eliminated" : undefined}>
                <td>{row.rank}</td>
                <th scope="row">
                  <i style={{ background: CHIP_OWNERS[row.owner].color }} />
                  {label(row)}
                </th>
                <td>
                  <strong>{format.format(row.assets)}</strong>
                </td>
                <td>{signed.format(change)}</td>
                <td>{signed.format((change / initialFunds) * 100)}%</td>
                <td>{format.format(row.totalBet)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <dl className="match-summary ranked-result-summary">
        <div>
          <dt>全員の累計BET</dt>
          <dd>{format.format(totalBet)}</dd>
        </div>
        <div>
          <dt>最大配当</dt>
          <dd>{statistics ? format.format(statistics.maxPayout) : "—"}</dd>
        </div>
      </dl>
    </>
  );
}
