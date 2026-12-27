import { useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import { pocketLabel, type RouletteVariant } from "../../../shared/games/common/roulette.ts";
import { playerLabel } from "../common/player-label.ts";
import { withPayoutSummary } from "../common/presentation/payout-summary/payout-summary-flow.ts";
import {
  roulettePayoutRows,
  showsPayoutSummary,
} from "../common/presentation/payout-summary/payout-summary-model.ts";
import { usePayoutSummary } from "../common/presentation/payout-summary/use-payout-summary.ts";
import { settlementStep } from "./presentation/settlement-report.ts";
import type { SettlementStage } from "../common/scene/chip-settlement-scene.ts";
import type { PlacedBetChip } from "../../../shared/games/common/state/board-bets.ts";
import type { RoomSession } from "../../game/use-room-session.ts";
import type { useTableCamera } from "./use-table-camera.ts";
import type { useTableSceneState } from "./use-table-stage.ts";

const SETTLEMENT_STATUS: Record<SettlementStage, string> = {
  "place-dolly": "ドリー設置中",
  collect: "コイン回収中",
  "pay-outside": "OUTSIDE BET 配当中",
  "pay-inside": "INSIDE BET 配当中",
  "remove-dolly": "ドリー撤去中",
  return: "コイン返却中",
  tidy: "ディーラー在庫整理中",
};

/** 精算の状態(精算中か、表示する文、結果を見せ終えた回、演出を出し終えた回、エラーの文)を持つ。 */
export function useSettlementState() {
  const [settling, setSettling] = useState(false);
  const [settlementStatus, setSettlementStatus] = useState("");
  const [settlementError, setSettlementError] = useState("");
  const presentedSettlement = useRef<number | undefined>(undefined);
  const [revealedRound, setRevealedRound] = useState<number>();
  return {
    settling,
    setSettling,
    settlementStatus,
    setSettlementStatus,
    settlementError,
    setSettlementError,
    presentedSettlement,
    revealedRound,
    setRevealedRound,
  };
}

/**
 * 精算の演出と精算表を再生し、終わりをサーバーへ知らせる。タブが裏に回れば止める。
 *
 * 使う部品:
 * - settlementStep: 演出するか、すぐ終わりを知らせるか、待つかを決める
 * - withPayoutSummary: 演出の後に精算表を出す
 * - usePayoutSummary: 精算表を出し、止める
 * - showsPayoutSummary: 精算表を出すモードかを決める
 * - roulettePayoutRows: 精算表の行を作る
 * - playerLabel: 席の表示名を作る
 * - pocketLabel: 当選番号の表示の文字を作る
 */
export function useRoundSettlement({
  settlement,
  table,
  camera,
  session,
  bets,
  variant,
  betCloseAudio,
}: {
  settlement: Pick<
    ReturnType<typeof useSettlementState>,
    "setSettling" | "setSettlementStatus" | "setSettlementError" | "presentedSettlement"
  >;
  table: Pick<ReturnType<typeof useTableSceneState>, "scene" | "sceneFailure">;
  camera: Pick<ReturnType<typeof useTableCamera>, "chooseFocus">;
  session: Pick<RoomSession, "room" | "connection">;
  bets: readonly PlacedBetChip[];
  variant: RouletteVariant;
  betCloseAudio: RefObject<AudioContext | null>;
}) {
  const { setSettling, setSettlementStatus, setSettlementError, presentedSettlement } = settlement;
  const { scene, sceneFailure } = table;
  const { chooseFocus } = camera;
  const { room, connection: roomConnection } = session;
  const roomRoundId = room?.round.id;
  const roomPhase = room?.round.phase;
  const settlementPlan = room?.settlement;
  const settlementNumber = room?.round.phase === "settling" ? room.round.number : undefined;
  const practicing = Boolean(room?.practice);
  const payoutSummary = usePayoutSummary();
  /** 今回の精算表。出さないモードと、手持ちが届いていない時は null。 */
  const roundSummary = () => {
    const mode = room?.room?.settings.mode;
    if (
      !room?.holdings ||
      !settlementPlan ||
      settlementNumber === undefined ||
      !showsPayoutSummary({ mode, practicing })
    )
      return null;
    const npcs = room.npcs ?? room.deathmatch?.npcs;
    return {
      id: String(room.round.id),
      pocket: pocketLabel(settlementNumber),
      rows: roulettePayoutRows({
        plan: settlementPlan,
        players: room.players ?? [],
        self: room.owner,
        holdings: room.holdings,
        name: (seat) => playerLabel(seat, npcs?.[seat], false),
      }),
    };
  };
  const playRoomSettlement = useEffectEvent(() => {
    const current = scene.current;
    if (
      roomPhase !== "settling" ||
      roomRoundId === undefined ||
      settlementNumber === undefined ||
      !settlementPlan
    )
      return;
    const connection = roomConnection.current;
    const step = settlementStep({
      hasScene: Boolean(current),
      sceneFailed: sceneFailure,
      hidden: document.hidden,
      presented: presentedSettlement.current === roomRoundId,
    });
    if (step === "report") {
      // 裏のタブと3Dを表示できない画面では表を出さず、ほかの人を待たせない。
      connection?.completeSettlement(roomRoundId);
      return;
    }
    if (step === "wait" || !current) return;
    const summary = roundSummary();

    presentedSettlement.current = roomRoundId;
    const controller = new AbortController();
    const { signal } = controller;
    setSettling(true);
    setSettlementStatus("精算準備中");
    payoutSummary.stop();
    chooseFocus("board", () => {
      if (signal.aborted) return;
      void withPayoutSummary(
        () =>
          current.playSettlement(
            bets,
            settlementPlan,
            settlementNumber,
            betCloseAudio.current,
            (stage) => {
              setSettlementStatus(SETTLEMENT_STATUS[stage]);
            },
            practicing,
            signal,
          ),
        () => (signal.aborted || !summary ? Promise.resolve() : payoutSummary.show(summary)),
      )()
        .catch((error: unknown) => {
          if (signal.aborted) return;
          console.error("Roulette settlement playback failed", error);
          setSettlementError("コイン演出を再生できませんでした");
        })
        .finally(() => {
          if (signal.aborted) return;
          setSettling(false);
          setSettlementStatus("");
          connection?.completeSettlement(roomRoundId);
        });
    });
    const stopWhenHidden = () => {
      if (!document.hidden) return;
      controller.abort();
      setSettling(false);
      setSettlementStatus("");
      connection?.completeSettlement(roomRoundId);
    };
    document.addEventListener("visibilitychange", stopWhenHidden);
    return () => {
      document.removeEventListener("visibilitychange", stopWhenHidden);
      controller.abort();
      payoutSummary.stop();
      setSettling(false);
      setSettlementStatus("");
    };
  });
  const hasSettlementPlan = settlementPlan !== null && settlementPlan !== undefined;
  useEffect(
    () => playRoomSettlement(),
    [
      roomPhase,
      roomRoundId,
      hasSettlementPlan,
      settlementNumber,
      practicing,
      variant,
      sceneFailure,
    ],
  );
  const waitingRoom = room?.room?.phase === "waiting";
  const { stop: stopSummary } = payoutSummary;
  useEffect(() => {
    if (waitingRoom) stopSummary();
  }, [waitingRoom, stopSummary]);
  return { payoutData: payoutSummary.data };
}
