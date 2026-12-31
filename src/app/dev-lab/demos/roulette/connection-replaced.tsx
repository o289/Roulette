import { useEffect, useState } from "react";
import { ConnectionReplacedNotice } from "../../../../game/presentation/connection-replaced/connection-replaced.tsx";
import { LabControls } from "../../../../games/common/presentation/lab-controls.tsx";

/** 引き継がれた画面の表示を確認する。画面全体を止めるので、数秒で自動的に消す。 */
export default function ConnectionReplacedDemo() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!shown) return;
    const timer = window.setTimeout(() => setShown(false), 5_000);
    return () => window.clearTimeout(timer);
  }, [shown]);
  return (
    <>
      <LabControls>
        <button type="button" data-lab-play onClick={() => setShown(true)}>
          通知を5秒間表示
        </button>
      </LabControls>
      <main>{shown && <ConnectionReplacedNotice />}</main>
    </>
  );
}
