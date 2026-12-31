import { useEffect, useRef, useState } from "react";
import { BOARD_TEXTURE_SIZE } from "../../../../../shared/games/common/board/board-model.ts";
import { createBoardTextureCanvas } from "../../../../games/common/board/board-texture.ts";
import { drawLiarGlow } from "../../../../games/roulette/board/liar-glow.ts";
import { LabControls } from "../../../../games/common/presentation/lab-controls.tsx";
import {
  pocketLabel,
  pocketOrder,
  type RouletteVariant,
} from "../../../../../shared/games/common/roulette.ts";

const VARIANTS: ReadonlyArray<readonly [RouletteVariant, string]> = [
  ["european", "ヨーロピアン"],
  ["american", "アメリカン"],
  ["jewelry", "ジュエリー"],
];

/** 「当選番号の光」の確認画面。本番と同じ盤の絵に、本番と同じ光を重ねる。 */
export default function LiarGlowDemo() {
  const [variant, setVariant] = useState<RouletteVariant>("european");
  const [pocket, setPocket] = useState(17);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const target = canvas.current;
    if (!target) return;
    const ctx = target.getContext("2d")!;
    ctx.fillStyle = "#0b3b2b";
    ctx.fillRect(0, 0, target.width, target.height);
    ctx.drawImage(createBoardTextureCanvas({ variant }), 0, 0);
    drawLiarGlow(target, pocket, variant);
  }, [variant, pocket]);
  return (
    <>
      <LabControls>
        {VARIANTS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            data-lab-play
            onClick={() => {
              setVariant(id);
              setPocket(17);
            }}
          >
            {label}
          </button>
        ))}
        <label>
          当選番号
          <select value={pocket} onChange={(event) => setPocket(Number(event.target.value))}>
            {pocketOrder(variant).map((id) => (
              <option key={id} value={id}>
                {pocketLabel(id)}
              </option>
            ))}
          </select>
        </label>
      </LabControls>
      <main className="integrated-demo">
        <canvas
          ref={canvas}
          width={BOARD_TEXTURE_SIZE.width}
          height={BOARD_TEXTURE_SIZE.height}
          aria-label={`当選番号 ${pocketLabel(pocket)} が光る盤`}
          style={{ width: "100%", height: "100%", objectFit: "contain" }}
        />
      </main>
    </>
  );
}
