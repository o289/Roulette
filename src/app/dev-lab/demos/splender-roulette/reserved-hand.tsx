import { LabControls } from "../../../../game/presentation/lab-controls.tsx";

/** 「reserved-hand」の確認画面。ここに、本番と同じ部品を表示する。 */
export default function ReservedHandDemo() {
  return (
    <>
      <LabControls>
        {/* 再生のボタンには data-lab-play を付ける(押すと開発パネルが閉じる)。 */}
        <p>reserved-hand の再生・設定を、ここに置く。</p>
      </LabControls>
      <main>
        <h2>reserved-hand</h2>
      </main>
    </>
  );
}
