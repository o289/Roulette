import { LabStage } from "./lab-stage.tsx";
import { CARD_SCENARIOS } from "./sample.ts";

/** 「札の演出」の確認画面。出来事ごとに、本番の部品で再生する。 */
export default function CardEffectsDemo() {
  return <LabStage title="札の演出" scenarios={CARD_SCENARIOS} />;
}
