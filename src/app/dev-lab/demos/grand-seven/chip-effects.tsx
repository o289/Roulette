import { LabStage } from "./lab-stage.tsx";
import { CHIP_SCENARIOS } from "./sample.ts";

/** 「チップの演出」の確認画面。BET、回収、支払い、返却、勝利を本番の部品で再生する。 */
export default function ChipEffectsDemo() {
  return <LabStage title="チップの演出" scenarios={CHIP_SCENARIOS} />;
}
