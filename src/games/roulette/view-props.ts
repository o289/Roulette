import type { GameViewProps } from "../../game/game-client.ts";
import type { MatchPresentation } from "./presentation/deathmatch/match-results.tsx";
import type { TableDebugApi } from "./table-debug.ts";

/** ROULETTE の画面だけが使う値。開発パネルだけが渡す。 */
export type RouletteViewExtras = {
  /** 開発時のみ、シーンを操作する入口を受け取る。 */
  onDebugApi?: (api: TableDebugApi | null) => void;
  outcomePreview?: MatchPresentation;
};

export type RouletteViewProps = GameViewProps & RouletteViewExtras;
