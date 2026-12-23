import { useState } from "react";
import { BluffPresentation } from "../../../../game/presentation/bluff/bluff-presentation.tsx";
import { LabControls } from "../../../../game/presentation/lab-controls.tsx";
import { sampleIdentity } from "../../../../game/presentation/bluff/bluff-sample.ts";

/** 「bluff-breakdown」の確認画面。本番の正体発表を、見本の数値で表示する。 */
export default function BluffBreakdownDemo() {
  const [withLiar, setWithLiar] = useState(true);
  return (
    <>
      <LabControls>
        <button type="button" data-lab-play onClick={() => setWithLiar(true)}>
          うそつきあり
        </button>
        <button type="button" data-lab-play onClick={() => setWithLiar(false)}>
          うそつきなし
        </button>
      </LabControls>
      <main className="integrated-stage">
        <BluffPresentation
          view={sampleIdentity(withLiar)}
          owner="red"
          round={3}
          pocket={14}
        />
      </main>
    </>
  );
}
