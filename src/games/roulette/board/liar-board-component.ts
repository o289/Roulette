import type { RouletteVariant } from "../../../../shared/games/common/roulette.ts";
import { RouletteBoardComponent } from "../../common/board/board-component.ts";
import { drawLiarGlow } from "./liar-glow.ts";

/**
 * BLUFF の嘘の光を重ねられる盤。
 *
 * 使う部品:
 * - RouletteBoardComponent: 継承する共通の盤
 * - drawLiarGlow: 当選番号の光を描く
 */
export class LiarBoardComponent extends RouletteBoardComponent {
  private secretPocket: number | null = null;

  /** うそつきだけが知っている当選番号を光らせる。null で消す。 */
  setSecretPocket(pocket: number | null) {
    if (pocket === this.secretPocket) return;
    this.secretPocket = pocket;
    this.refreshHighlight();
  }

  protected override drawDecoration(canvas: HTMLCanvasElement, variant: RouletteVariant) {
    if (this.secretPocket !== null) drawLiarGlow(canvas, this.secretPocket, variant);
  }
}
