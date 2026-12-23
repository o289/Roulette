import { LabControls } from "../../../../game/presentation/lab-controls.tsx";

/** 「discount-upgrade」の確認画面。ここに、本番と同じ部品を表示する。 */
export default function DiscountUpgradeDemo() {
  return (
    <>
      <LabControls>
        {/* 再生のボタンには data-lab-play を付ける(押すと開発パネルが閉じる)。 */}
        <p>discount-upgrade の再生・設定を、ここに置く。</p>
      </LabControls>
      <main>
        <h2>discount-upgrade</h2>
      </main>
    </>
  );
}
