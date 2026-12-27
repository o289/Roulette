import type { ComponentType, ReactNode } from "react";
import type { CasinoGameId, EnterableGameId } from "../../shared/casino-games.ts";
import type { RoomSnapshot } from "../../shared/protocol.ts";
import type { RoomSession } from "./use-room-session.ts";

/** ゲームの画面が、枠へ知らせる 3D の準備の状況。 */
export type SceneReport = {
  ready: boolean;
  failed: boolean;
  /** 枠が出す、3D のエラーの案内。ゲームの画面が自分で出す場合は指定しない。 */
  errorScreen?: "unavailable" | "interrupted";
  /** 準備中のフロアで「退出」を押した時の処理。省略すると、通常の退出。 */
  leaveFloor?: () => void;
};

/** 部屋の招待と退出、カジノフロア。本番の部屋だけが渡し、開発用の卓にはない。 */
export type Lobby = {
  roomId: string;
  inviteUrl: string;
  inviteStatus?: "copied" | "manual";
  leaveError: boolean;
  onInvite(): void;
  onLeave(roundId?: number): void;
  renderFloor(state: RoomSnapshot, session: RoomSession, scene: SceneReport): ReactNode;
};

/**
 * ゲームの画面へ渡すもの。
 * DebugApi(開発パネルへ渡す操作の入口)と Preview(試合結果の見本)の型は、ゲームの画面が決める。
 */
export type GameViewProps<DebugApi = unknown, Preview = unknown> = {
  session: RoomSession;
  lobby?: Lobby;
  reportScene(report: SceneReport): void;
  /** 視点の選択など、フロアとの往復で画面が作り直されても残すもの。 */
  memory: { focus?: string };
  /** devlab(開発パネル)だけが渡す。開発時のみ、シーンを操作する入口を受け取る。 */
  onDebugApi?: (api: DebugApi | null) => void;
  onSceneReady?: () => void;
  onSceneFailure?: () => void;
  outcomePreview?: Preview;
};

/** ゲームの画面の型。ゲームを足す時は、これを満たす画面を対応表に登録する。 */
export type GameClient = {
  // 開発用の値の型はゲームごとに違い、枠は中身を見ずに渡すだけなので、ここでは決めない。
  View: ComponentType<GameViewProps<any, any>>;
};

/** 入れるゲームは、必ず書く。準備中のゲームは、書かなくてよい。 */
export type GameClients = Record<EnterableGameId, GameClient> &
  Partial<Record<CasinoGameId, GameClient>>;
