import { useEffect, useState, type CSSProperties } from "react";
import { npcLabel, npcPersonalityLabel, type NpcSeat } from "../../../../shared/game-modes/npc.ts";
import type { DeathmatchState, EliminationEvent } from "../../../../shared/public-room-state.ts";
import { ELIMINATION_MS } from "../../../../shared/round-timing.ts";
import { CHIP_OWNERS, CHIP_PLAYER_NUMBERS, type ChipOwner } from "../../state/chip-model.ts";
import { playEliminationCue } from "./elimination-audio.ts";
import "../../../styles/elimination.css";
import { serverNow } from "../../../network/server-clock.ts";

const format = new Intl.NumberFormat("ja-JP");
export function playerLabel(owner: ChipOwner, npc?: NpcSeat, showPersonality = true): string {
  if (!npc) return "PLAYER " + String(CHIP_PLAYER_NUMBERS[owner]).padStart(2, "0");
  return showPersonality ? npcLabel(npc) + " · " + npcPersonalityLabel(npc) : npcLabel(npc);
}

function Emblem({ owner }: { owner?: ChipOwner }) {
  return (
    <span
      className="elimination-emblem"
      aria-hidden="true"
      style={owner ? ({ "--emblem-color": CHIP_OWNERS[owner].color } as CSSProperties) : undefined}
    >
      <i />
    </span>
  );
}

function Showdown({ match, event }: { match: DeathmatchState; event: EliminationEvent }) {
  const winners = match.result?.winners ?? [];
  return (
    <section className="elimination-showdown" aria-label="FINAL SHOWDOWN">
      <h2>FINAL SHOWDOWN</h2>
      <div className="elimination-standing">
        {event.eliminated.map((owner) => {
          const player = match.players[owner];
          if (!player) return null;
          return (
            <article key={owner} className={winners.includes(owner) ? "is-winner" : ""}>
              <h3>{playerLabel(owner, match.npcs?.[owner])}</h3>
              <dl>
                <dt>残存資産</dt>
                <dd>{format.format(player.assets)}</dd>
                <dt>累計BET額</dt>
                <dd>{format.format(player.totalBet)}</dd>
              </dl>
            </article>
          );
        })}
      </div>
      {match.result && (
        <p>
          {match.result.kind === "draw"
            ? `引き分け · ${winners.map((seat) => playerLabel(seat, match.npcs?.[seat])).join(" / ")}`
            : `${winners.map((seat) => playerLabel(seat, match.npcs?.[seat])).join(" / ")} WINS`}
        </p>
      )}
    </section>
  );
}

export function EliminationOverlay({
  event,
  match,
  owner,
  audio,
  volume,
}: {
  event: EliminationEvent;
  match: DeathmatchState;
  owner: ChipOwner;
  audio?: AudioContext | null;
  volume?: number;
}) {
  const [elapsed] = useState(() => Math.max(0, serverNow() - event.startsAt));
  const [showdown, setShowdown] = useState(() => elapsed >= ELIMINATION_MS);
  const allOut = event.survivors === 0;
  const lost = !allOut && event.eliminated.includes(owner);
  const count = event.eliminated.length;
  const opponents = count > 1 || !lost ? event.eliminated : [];
  const groupHeading =
    {
      1: "ELIMINATED",
      2: "DOUBLE ELIMINATION",
      3: "TRIPLE ELIMINATION",
    }[count] ?? `${count} PLAYER ELIMINATION`;
  const heading = allOut ? "NO SURVIVORS" : lost ? "YOU LOSE" : groupHeading;

  useEffect(() => {
    const timestamp = event.startsAt + ELIMINATION_MS;
    const timer =
      allOut && !showdown
        ? window.setTimeout(() => setShowdown(true), Math.max(0, timestamp - serverNow()))
        : undefined;
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [allOut, event.startsAt, showdown]);

  useEffect(() => {
    if (!audio || document.hidden || elapsed >= ELIMINATION_MS) return;
    let stop: (() => void) | undefined;
    try {
      stop = playEliminationCue(audio, elapsed, volume);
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
  }, [audio, elapsed, volume]);

  if (allOut && showdown) return <Showdown match={match} event={event} />;
  return (
    <section
      className="elimination-overlay"
      role="status"
      aria-label={heading}
      style={
        {
          "--elimination-offset": `-${elapsed}ms`,
          "--elimination-length": `${ELIMINATION_MS}ms`,
        } as CSSProperties
      }
    >
      <div className="elimination-message">
        <p className="elimination-brand">
          {match.competition?.jewels ? "JEWEL RACE" : match.competition ? "SIMPLE" : "DEATH MATCH"}
        </p>
        {(count === 1 || allOut || lost) && (
          <Emblem owner={allOut ? undefined : lost ? owner : event.eliminated[0]} />
        )}
        <h2>{heading}</h2>
        {allOut && <p>全プレイヤー脱落</p>}
        {lost && <p>{playerLabel(owner, match.npcs?.[owner])} · あなたは脱落しました</p>}
        {lost && count > 1 && <p>{groupHeading}</p>}
        {!allOut && opponents.length > 0 && (
          <ul>
            {opponents.map((seat) => (
              <li key={seat}>
                {count > 1 && <Emblem owner={seat} />}
                <span>
                  {playerLabel(seat, match.npcs?.[seat])}
                  {seat === owner ? "（自分）" : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="elimination-caption">
          {allOut
            ? "最終勝敗判定へ移行"
            : lost && event.survivors > 1
              ? `観戦モードへ移行 · 残り${event.survivors}人`
              : `残り${event.survivors}人`}
        </p>
      </div>
    </section>
  );
}

export function SpectatorPanel({
  match,
  onLeave,
}: {
  match: DeathmatchState;
  onLeave?: () => void;
}) {
  const survivors = Object.entries(match.players).filter(([, player]) => !player.eliminated);
  return (
    <section className="spectator-panel" aria-label="観戦パネル">
      <header>
        <h2>観戦中</h2>
        <p>
          ラウンド {match.roundNumber} · 生存 {survivors.length}人
        </p>
        <p>
          最低BET {format.format(match.minimumBet)} · 次回 {format.format(match.nextMinimumBet)}
        </p>
        {onLeave && (
          <button type="button" onClick={onLeave}>
            ロビーに戻る
          </button>
        )}
      </header>
      <table>
        <thead>
          <tr>
            <th scope="col">プレイヤー</th>
            <th scope="col">手持ち資産</th>
            <th scope="col">今回のBET</th>
            <th scope="col">累計BET</th>
            <th scope="col">状態</th>
          </tr>
        </thead>
        <tbody>
          {survivors.map(([key, player]) => {
            const owner = key as ChipOwner;
            return (
              <tr key={owner}>
                <th scope="row">
                  <i style={{ background: CHIP_OWNERS[owner].color }} />
                  {playerLabel(owner, match.npcs?.[owner])}
                </th>
                <td>{format.format(player.assets - player.stake)}</td>
                <td>{format.format(player.stake)}</td>
                <td>{format.format(player.totalBet)}</td>
                <td>{player.confirmed ? "確定済み" : "未確定"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
