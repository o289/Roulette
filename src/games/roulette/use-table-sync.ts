import { useEffect, type RefObject } from "react";
import type { RouletteViewSnapshot } from "../../../shared/games/roulette/roulette-protocol.ts";
import type { RouletteVariant } from "../../../shared/games/common/roulette.ts";
import type { IntegratedTableScene } from "./scene/integrated-scene.ts";
import type { PlacedBetChip } from "../../../shared/games/common/state/board-bets.ts";
import type { ChipDenomination, ChipOwner } from "../../../shared/games/common/state/chip-model.ts";
import { secretPocket } from "./state/secret-pocket.ts";

const EMPTY_SELECTION: readonly ChipDenomination[] = [];

/**
 * サーバーの状態(BET、置けるマス、選んだコイン、嘘の光、盤の初期化)を、3D卓へ反映する。
 * 待機に戻った時は、盤を初期化して音を閉じる。
 *
 * 使う部品:
 * - secretPocket: BLUFF の嘘つきだけに光らせる番号を決める
 */
export function useTableSync({
  scene,
  room,
  variant,
  sceneReady,
  settling,
  presentedSettlement,
  bets,
  owner,
  selection,
  open,
  practiceConfirmed,
  waiting,
  betCloseAudio,
  closeAudio,
}: {
  scene: RefObject<IntegratedTableScene | null>;
  room: RouletteViewSnapshot | undefined;
  variant: RouletteVariant;
  sceneReady: boolean;
  settling: boolean;
  presentedSettlement: RefObject<number | undefined>;
  bets: readonly PlacedBetChip[];
  owner: ChipOwner;
  selection: readonly ChipDenomination[];
  open: boolean;
  practiceConfirmed: boolean;
  waiting: boolean;
  betCloseAudio: RefObject<AudioContext | null>;
  closeAudio(): void;
}) {
  const roomRoundId = room?.round.id;
  const roomPhase = room?.round.phase;
  const roomLifecycle = room?.room?.phase;
  const match = room?.deathmatch;
  const matchPlayer = room && match?.players[room.owner];
  const startingRanked = Boolean(
    match?.competition &&
    match.roundNumber === 1 &&
    roomPhase === (room?.room?.settings.mode === "bluff" ? "bluffPreparing" : "open") &&
    !room?.wheel,
  );
  const liarPocket = secretPocket(room?.bluff);
  const npcRoster = match?.npcs;
  useEffect(() => {
    if (roomLifecycle !== "waiting") return;
    scene.current?.reset();
    closeAudio();
  }, [roomLifecycle, variant]);
  useEffect(() => {
    if (roomPhase === "open") scene.current?.clearBetHighlight();
  }, [roomPhase, roomRoundId]);
  useEffect(() => {
    if (startingRanked) scene.current?.reset();
  }, [startingRanked, roomRoundId, variant]);
  useEffect(() => {
    // 3Dの画面が作り直された時も、光らせ直す。
    scene.current?.setSecretPocket(liarPocket);
  }, [liarPocket, variant, sceneReady]);
  useEffect(() => {
    if (!settling && !(roomPhase === "settling" && presentedSettlement.current === roomRoundId)) {
      const animateNpc =
        npcRoster && roomRoundId !== undefined && (roomPhase === "open" || roomPhase === "closed");
      scene.current?.setBets(bets, animateNpc ? { id: roomRoundId, roster: npcRoster } : undefined);
    }
    scene.current?.setBetAvailability(owner, bets);
  }, [bets, npcRoster, owner, settling, roomPhase, roomRoundId, variant]);
  useEffect(() => {
    const visible =
      open &&
      !practiceConfirmed &&
      !matchPlayer?.confirmed &&
      !matchPlayer?.eliminated &&
      roomPhase === "open" &&
      !waiting;
    scene.current?.showSelectedChips(
      owner,
      visible ? selection : EMPTY_SELECTION,
      betCloseAudio.current,
    );
  }, [
    owner,
    selection,
    open,
    practiceConfirmed,
    matchPlayer?.confirmed,
    matchPlayer?.eliminated,
    roomPhase,
    waiting,
    variant,
  ]);
}
