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

/** 次の試合の開始。`request` は、頼むたびに進む番号。 */
export type CasinoGameNext = CasinoGameStart & { request: number };

export type MaybePromise<T> = T | Promise<T>;

/** 退出の返事。`keepRoom` なら、ホストが抜けても部屋を残す。 */
export type LeaveReply = { allowed: boolean; keepRoom: boolean };

/** 専用の部屋の段階と、最後に始まった「次の試合」の番号。 */
export type MatchStatus = { phase: string | null; request?: number };

export type CasinoGameRoom = {
  start(context: CasinoGameStart): MaybePromise<boolean>;
  afterStart?(): void;
  parseSettings?(settings: unknown): object | undefined;
  /** 形の違う設定への返事。省略した場合は、操作を断る返事(rejected)。 */
  invalidSettingsCode?: "invalid";
  /** この設定で NPC を足せるか。省略した場合は足せる。 */
  allowsNpcs?(settings: unknown): boolean;
  /** NPC の性格を、開始の時に共通の部屋で引くか。 */
  drawsNpcPersonalities?: boolean;
  closeAdmissionDuringTransition?: boolean;
  canReturn?(): MaybePromise<boolean>;
  reset?(): MaybePromise<void>;
  /** 試合中の退出を、認めるか確かめて反映する。省略した場合は、共通の部屋の決まりだけ。 */
  leave?(owner: ChipOwner, nextHost: ChipOwner | undefined): MaybePromise<LeaveReply>;
  /** 試合を中止する。認めたら、戻った後の設定を返す。省略した場合は、中止できない。 */
  abort?(settings: unknown): MaybePromise<{ settings: unknown } | false>;
  /**
   * 終わった試合の状態を残して、次の試合を始める。省略した場合は、開始の印がある部屋では始められず、
   * 待機に戻る操作(returnToWaiting、returnToSettings)もできない。
   */
  next?(context: CasinoGameNext): MaybePromise<boolean>;
  /** 次の試合の返事が届かなかった時に、聞き直す。 */
  status?(): MaybePromise<MatchStatus>;
};

/** 共通の部屋から、ゲーム専用の部屋へ、開始、終了、状況の確認を頼む。 */
export type DedicatedRoomTransport<Seed> = {
  start(seed: Seed): void | Promise<void>;
  canReturn(): MaybePromise<boolean>;
  reset(): MaybePromise<void>;
  leave?(owner: ChipOwner, nextHost: ChipOwner | undefined): MaybePromise<LeaveReply>;
  abort?(): MaybePromise<boolean>;
  next?(seed: Seed & { request: number }): MaybePromise<boolean>;
  status?(): MaybePromise<MatchStatus>;
};

/** ゲーム専用の部屋。開発と本番のサーバーは、この形だけを使う。 */
export type DedicatedRoom<Reply extends OutgoingMessage = OutgoingMessage> = {
  connect(send: (reply: Reply) => void): RoomConnection;
  startFromCommon(): boolean;
  getPhase(): string;
  dispose(): void;
  leave?(owner: ChipOwner, nextHost: ChipOwner | undefined): LeaveReply;
  abort?(): boolean;
  next?(seed: never): boolean;
  /** 最後に始まった「次の試合」の番号。 */
  getRequest?(): number | undefined;
};

/** 専用の部屋がこの段階なら、共通の部屋へ戻れる。部屋がなければ戻れない。 */
export const canReturnFromPhase = (phase: string | null | undefined) =>
  phase === "waiting" || phase === "finished" || phase === "invalid";
