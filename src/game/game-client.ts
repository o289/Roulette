import type { ComponentType, ReactNode } from "react";
import type { CasinoGameId } from "../../shared/casino-games.ts";
import type { RoomSnapshot } from "../../shared/protocol.ts";
import type { MatchPresentation } from "../games/roulette/presentation/deathmatch/match-results.tsx";
import type { TableDebugApi } from "../games/roulette/table-debug.ts";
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

export type GameViewProps = {
  session: RoomSession;
  lobby?: Lobby;
  reportScene(report: SceneReport): void;
  /** 視点の選択など、フロアとの往復で画面が作り直されても残すもの。 */
  memory: { focus?: string };
  /** devlab(開発パネル)だけが渡す。開発時のみ、シーンを操作する入口を受け取る。 */
  onDebugApi?: (api: TableDebugApi | null) => void;
  onSceneReady?: () => void;
  onSceneFailure?: () => void;
  outcomePreview?: MatchPresentation;
};

/** ゲームの画面の型。ゲームを足す時は、これを満たす画面を対応表に登録する。 */
export type GameClient = {
  View: ComponentType<GameViewProps>;
};

export type GameClients = Partial<Record<CasinoGameId, GameClient>>;
