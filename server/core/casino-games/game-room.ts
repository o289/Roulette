import type { NpcRoster } from "../../../shared/games/common/npc.ts";
import type { ChipOwner } from "../../../shared/games/common/state/chip-model.ts";
import type { OutgoingMessage, RoomConnection } from "../ports/connection.ts";

export type CasinoGameMember = { owner: ChipOwner; token: string };

export type CasinoGameStart = {
  host: ChipOwner;
  members: readonly CasinoGameMember[];
  npcs: NpcRoster | undefined;
  settings: unknown;
  replay: boolean;
};

export type CasinoGameRoom = {
  start(context: CasinoGameStart): boolean | Promise<boolean>;
  afterStart?(): void;
  tracksExternalMatch?: boolean;
  parseSettings?(settings: unknown): object | undefined;
  closeAdmissionDuringTransition?: boolean;
  canReturn?(): boolean | Promise<boolean>;
  reset?(): void | Promise<void>;
};

/** 共通の部屋から、ゲーム専用の部屋へ、開始、終了、状況の確認を頼む。 */
export type DedicatedRoomTransport<Seed> = {
  start(seed: Seed): void | Promise<void>;
  canReturn(): boolean | Promise<boolean>;
  reset(): void | Promise<void>;
};

/** ゲーム専用の部屋。開発と本番のサーバーは、この形だけを使う。 */
export type DedicatedRoom<Reply extends OutgoingMessage = OutgoingMessage> = {
  connect(send: (reply: Reply) => void): RoomConnection;
  startFromCommon(): boolean;
  getPhase(): string;
  dispose(): void;
};

/** 専用の部屋がこの段階なら、共通の部屋へ戻れる。部屋がなければ戻れない。 */
export const canReturnFromPhase = (phase: string | null | undefined) =>
  phase === "waiting" || phase === "finished" || phase === "invalid";
