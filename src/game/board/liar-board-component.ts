import type { RouletteVariant } from "../../../shared/roulette.ts";
import { RouletteBoardComponent } from "./board-component.ts";
import { drawLiarGlow } from "./liar-glow.ts";

/** BLUFF の嘘の光を重ねられる盤。 */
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
