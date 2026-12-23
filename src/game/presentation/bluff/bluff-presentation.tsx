import { useEffect, useState, type ReactNode } from "react";
import {
  BLUFF_TIMING,
  type BluffView,
  type BluffVote,
} from "../../../../shared/game-modes/bluff.ts";
import type { NpcRoster } from "../../../../shared/game-modes/npc.ts";
import { pocketLabel } from "../../../../shared/roulette.ts";
import type { RoomCommand } from "../../../../shared/protocol.ts";
import { CHIP_OWNERS, type ChipOwner } from "../../state/chip-model.ts";
import { playerLabel } from "../deathmatch/elimination.tsx";
import { BluffBreakdown } from "./bluff-breakdown-panel.tsx";
import "../../../styles/bluff.css";

type Props = {
  view: BluffView;
  owner: ChipOwner;
  npcs?: NpcRoster;
  round: number;
  pocket?: number;
  active?: boolean;
  host?: boolean;
  pending?: boolean;
  error?: string;
  send?(command: RoomCommand): boolean;
  audio?: AudioContext | null;
};
const amount = new Intl.NumberFormat("ja-JP");
const voteRevealDelay = 950;

function useClock(since: number, interval: number) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const update = () => setNow(Date.now());
    update();
    const timer = window.setInterval(update, interval);
    return () => window.clearInterval(timer);
  }, [since, interval]);
  return Math.max(0, now - since);
}

function Cue({
  audio,
  since,
  stage,
}: {
  audio: Props["audio"];
  since: number;
  stage: BluffView["stage"];
}) {
  useEffect(() => {
    if (!audio || audio.state !== "running") return;
    const delay =
      (stage === "votes" ? voteRevealDelay : 0) - (Date.now() - since);
    if (delay < -350) return;
    const voices: OscillatorNode[] = [];
    const timer = window.setTimeout(
      () => {
        try {
          const notes =
            stage === "identity"
              ? [164.8, 246.9, 329.6]
              : stage === "discussion"
                ? [293.7, 220]
                : [220, 329.6];
          notes.forEach((note, index) => {
            const oscillator = audio.createOscillator();
            const gain = audio.createGain();
            const start = audio.currentTime + index * 0.1;
            oscillator.frequency.value = note;
            gain.gain.setValueAtTime(0.001, start);
            gain.gain.exponentialRampToValueAtTime(0.075, start + 0.025);
            gain.gain.exponentialRampToValueAtTime(0.001, start + 0.45);
            oscillator.connect(gain).connect(audio.destination);
            oscillator.onended = () => {
              oscillator.disconnect();
              gain.disconnect();
            };
            oscillator.start(start);
            oscillator.stop(start + 0.46);
            voices.push(oscillator);
          });
        } catch {
          /* 音声なしでもサーバーの進行を継続する。 */
        }
      },
      Math.max(0, delay),
    );
    return () => {
      clearTimeout(timer);
      for (const voice of voices) {
        try {
          voice.stop();
        } catch {
          /* 終了済み */
        }
      }
    };
  }, [audio, since, stage]);
  return null;
}

function Player({ owner, npcs }: { owner: ChipOwner; npcs?: NpcRoster }) {
  return (
    <span className="bluff-player">
      <i style={{ background: CHIP_OWNERS[owner].color }} />
      {playerLabel(owner, npcs?.[owner], false)}
    </span>
  );
}
function Card({
  header,
  title,
  crimson,
  children,
  footer,
  wide,
}: {
  wide?: boolean;
  header: string;
  title: string;
  crimson?: boolean;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <section
      className={"bluff-overlay" + (crimson ? " bluff-crimson" : "")}
      aria-label={title}
    >
      <div className={"bluff-card" + (wide ? " bluff-wide" : "")}>
        <header>{header}</header>
        <div className="bluff-card-body">
          <h2>{title}</h2>
          {children}
        </div>
        {footer && <footer>{footer}</footer>}
      </div>
    </section>
  );
}

function VotePanel({
  view,
  owner,
  npcs,
  round,
  pocket,
  active,
  host,
  pending,
  error,
  send,
}: Props & {
  view: Extract<BluffView, { stage: "voting" }>;
}) {
  const elapsed = Math.floor(useClock(view.since, 250) / 1000);
  const confirmed = view.confirmed.includes(owner);
  const canVote = Boolean(active) && !confirmed && !pending;
  const select = (choice: BluffVote) =>
    send?.({ type: "selectBluffVote", choice });
  return (
    <section className="bluff-overlay" aria-label="BLUFF 投票">
      <div className="bluff-card bluff-voting">
        <header>
          ROUND {round} · 当選{" "}
          {pocket === undefined ? "—" : pocketLabel(pocket)}
        </header>
        <h2>WHO IS THE LIAR?</h2>
        <p>
          {view.confirmed.length} / {view.evidence.length} 人が投票確定 ·{" "}
          {elapsed}秒
        </p>
        <div className="bluff-evidence">
          {view.evidence.map((row) => (
            <article key={row.owner}>
              <div>
                <Player owner={row.owner} npcs={npcs} />
                {row.owner === owner && "（自分）"}
                <small>
                  {view.confirmed.includes(row.owner) ? "確定済み" : "未確定"}
                </small>
              </div>
              <p>
                BET {amount.format(row.stake)} · 通常配当{" "}
                {amount.format(row.payout)}
              </p>
              <ul>
                {row.bets.map((bet) => (
                  <li
                    key={bet.id}
                    className={bet.payout ? "bluff-hit" : undefined}
                  >
                    {bet.label} · {amount.format(bet.stake)}
                    {bet.payout > 0 && " → " + amount.format(bet.payout)}
                  </li>
                ))}
              </ul>
              {active && row.owner !== owner && (
                <button
                  type="button"
                  aria-pressed={view.choice === row.owner}
                  disabled={!canVote}
                  onClick={() => select(row.owner)}
                >
                  {playerLabel(row.owner, npcs?.[row.owner], false)}に投票
                </button>
              )}
            </article>
          ))}
        </div>
        <footer>
          {active && (
            <button
              type="button"
              disabled={!canVote}
              aria-pressed={view.choice === null}
              onClick={() => select(null)}
            >
              うそつきなし
            </button>
          )}
          {active && (
            <button
              type="button"
              disabled={!canVote || view.choice === undefined}
              onClick={() => send?.({ type: "confirmBluffVote" })}
            >
              {confirmed ? "投票確定済み" : "投票を確定"}
            </button>
          )}
          {host && (
            <button
              type="button"
              disabled={elapsed * 1000 < BLUFF_TIMING.hostClose || pending}
              onClick={() => send?.({ type: "closeBluffVote" })}
            >
              投票受付を終了
            </button>
          )}
          {error && <p role="alert">{error}</p>}
        </footer>
      </div>
    </section>
  );
}
function Votes({
  view,
  npcs,
}: {
  view: Extract<BluffView, { stage: "votes" }>;
  npcs?: NpcRoster;
}) {
  const revealed = useClock(view.since, 80) >= voteRevealDelay;
  return (
    <Card title="VOTING RESULTS" header="BLUFF">
      <ul className="bluff-votes">
        {view.votes.map(({ owner, choice }) => (
          <li key={owner}>
            <Player owner={owner} npcs={npcs} />
            <span aria-hidden="true">→</span>
            <b className={revealed ? "bluff-vote-visible" : ""}>
              {!revealed ? (
                "?"
              ) : choice ? (
                <Player owner={choice} npcs={npcs} />
              ) : (
                "うそつきなし"
              )}
            </b>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function BluffPresentation(props: Props) {
  const { view, npcs, audio } = props;
  if (view.stage === "betting")
    return (
      <aside className="bluff-secret">
        THE LIAR · 当選 {pocketLabel(view.pocket)}
      </aside>
    );
  const cue =
    view.stage !== "voting" && (view.stage !== "role" || view.role) ? (
      <Cue
        key={view.stage + view.since}
        audio={audio}
        since={view.since}
        stage={view.stage}
      />
    ) : null;
  let content;
  switch (view.stage) {
    case "role":
      content =
        view.role === "liar" ? (
          <Card
            header="YOUR ROLE"
            title="THE LIAR"
            crimson
            footer="正体を隠してBETしてください"
          >
            <p>うそつき</p>
            {view.pocket !== undefined && (
              <strong>今回の当選 {pocketLabel(view.pocket)}</strong>
            )}
          </Card>
        ) : view.role === "innocent" ? (
          <Card
            header="YOUR ROLE"
            title="INNOCENT"
            footer="うそつきの正体を見抜け"
          >
            <p>通常プレイヤー</p>
          </Card>
        ) : (
          <Card title="次のラウンドを準備中" header="BLUFF" />
        );
      break;
    case "discussion":
      content = (
        <Card
          header="BLUFF · DISCUSSION PHASE"
          title="WHO IS THE LIAR?"
          footer="他のプレイヤーのBETを分析して投票してください"
        >
          <p>うそつきは誰だ？</p>
        </Card>
      );
      break;
    case "voting":
      content = <VotePanel {...props} view={view} />;
      break;
    case "votes":
      content = <Votes view={view} npcs={npcs} />;
      break;
    case "identity":
      content = (
        <Card
          header={
            props.pocket === undefined
              ? "BLUFF"
              : "BLUFF · 当選 " + pocketLabel(props.pocket)
          }
          title={view.liar ? "THE LIAR" : "NO LIAR"}
          wide
          crimson={Boolean(view.liar)}
          footer={
            <div className="bluff-judgments">
              <div>
                推理成功 {view.correct.length}人
                {view.correct.map((owner) => (
                  <Player key={owner} owner={owner} npcs={npcs} />
                ))}
              </div>
              <div>
                推理失敗 {view.wrong.length}人
                {view.wrong.map((owner) => (
                  <Player key={owner} owner={owner} npcs={npcs} />
                ))}
              </div>
            </div>
          }
        >
          {view.liar ? (
            <strong>
              <Player owner={view.liar} npcs={npcs} />
            </strong>
          ) : (
            <strong>うそつきはいませんでした</strong>
          )}
          <BluffBreakdown view={view} owner={props.owner} npcs={npcs} />
        </Card>
      );
      break;
  }
  return (
    <>
      {cue}
      {content}
    </>
  );
}
