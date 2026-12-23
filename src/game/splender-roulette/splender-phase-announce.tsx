import { useEffect, useRef, useState, type RefObject } from "react";
import {
  PHASE_ANNOUNCE_MS,
  type SplenderPhase,
  type SplenderPublicState,
} from "../../../shared/splender-roulette.ts";
import { playAnnounceBells } from "./phase-announce-audio.ts";
import { phaseAnnouncement, type PhaseAnnouncement } from "./phase-announce.ts";
import "../../styles/splender-phase-announce.css";

export type PhaseAnnounceItem = {
  /** 同じ案内をもう一度出す時に、最初から再生し直すための番号。 */
  id: number;
  kind: PhaseAnnouncement;
  line: string;
};

const TEXT = {
  bet: { title: "BET PHASE", lead: "チップを置いてください" },
  splender: { title: "SPLENDER PHASE", lead: "宝石とカードの時間です" },
} as const;

export function announceItem(
  id: number,
  kind: PhaseAnnouncement,
  round: number,
  actor: string,
): PhaseAnnounceItem {
  const detail = kind === "bet" ? `ROUND ${String(round).padStart(2, "0")}` : `${actor}の手番`;
  return { id, kind, line: `${TEXT[kind].lead}　｜　${detail}` };
}

/** 部屋の状態の移り変わりを見て、出す案内を返す。 */
export function usePhaseAnnouncement(state: SplenderPublicState, connecting: boolean) {
  const [item, setItem] = useState<PhaseAnnounceItem | null>(null);
  const previous = useRef<SplenderPhase | null>(null);
  const count = useRef(0);
  const { phase, round, active, me, players } = state;
  useEffect(() => {
    // 接続し直している間は、前の段階を忘れる。戻った直後に、古い移り変わりを案内しないため。
    if (connecting) {
      previous.current = null;
      return;
    }
    const kind = phaseAnnouncement(previous.current, phase);
    previous.current = phase;
    if (!kind) return;
    const actor = active === me ? "あなた" : (players.find(({ id }) => id === active)?.name ?? "");
    setItem(announceItem(++count.current, kind, round, actor));
  }, [active, connecting, me, phase, players, round]);
  return item;
}

function Emblem({ kind }: { kind: PhaseAnnouncement }) {
  return (
    <svg width="112" height="112" viewBox="0 0 100 100" aria-hidden="true">
      {kind === "bet" ? (
        <>
          <circle cx="50" cy="50" r="42" fill="#8d1f24" stroke="#f4d68f" strokeWidth="4" />
          <circle
            cx="50"
            cy="50"
            r="33"
            fill="none"
            stroke="#f4e7c8"
            strokeWidth="10"
            strokeDasharray="13 12.9"
          />
          <circle cx="50" cy="50" r="20" fill="#8d1f24" stroke="#f4d68f" strokeWidth="3" />
        </>
      ) : (
        <>
          <path d="M26 18h48l20 26-44 44L6 44z" fill="#7a4fb0" stroke="#f0e2ff" strokeWidth="3" />
          <path
            d="M26 18l10 26 14-26 14 26 10-26M6 44h88M36 44l14 44 14-44"
            fill="none"
            stroke="#f0e2ff"
            strokeWidth="2.5"
          />
        </>
      )}
    </svg>
  );
}

function Announcement({
  item,
  audio,
  onDone,
}: {
  item: PhaseAnnounceItem;
  audio: RefObject<AudioContext | null>;
  onDone(): void;
}) {
  useEffect(() => {
    const stop = playAnnounceBells(audio.current, item.kind);
    let finished = false;
    const timer = window.setTimeout(() => {
      finished = true;
      onDone();
    }, PHASE_ANNOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      // 最後まで表示した時は、ベルの余韻を残してから切る。途中で消される時は、すぐに止める。
      if (finished) window.setTimeout(stop, 600);
      else stop();
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- 1回の案内につき1回だけ再生する。
  }, []);
  return (
    <div
      className="splender-announce"
      data-kind={item.kind}
      style={{ animationDuration: `${PHASE_ANNOUNCE_MS}ms` }}
      role="status"
    >
      <div className="splender-announce-veil" />
      <div className="splender-announce-stage">
        <div className="splender-announce-ring" />
        <div className="splender-announce-emblem">
          <Emblem kind={item.kind} />
        </div>
        <div className="splender-announce-text">
          <strong>{TEXT[item.kind].title}</strong>
          <span>{item.line}</span>
        </div>
      </div>
    </div>
  );
}

/** フェーズが切り替わったことを知らせる演出。操作は邪魔せず、ゲームの進行も決めない。 */
export function SplenderPhaseAnnounce({
  item,
  audio,
}: {
  item: PhaseAnnounceItem | null;
  audio: RefObject<AudioContext | null>;
}) {
  const [done, setDone] = useState(0);
  if (!item || item.id === done) return null;
  return <Announcement key={item.id} item={item} audio={audio} onDone={() => setDone(item.id)} />;
}
