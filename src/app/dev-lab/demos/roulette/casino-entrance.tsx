import { useState } from "react";
import { EntryView } from "../../../../features/lobby/entry-view.tsx";
import { LabControls } from "../../../../games/common/presentation/lab-controls.tsx";

/** 入口と受付の確認画面。部屋の作成と参加は、開発サーバーの部屋につながる。 */
export default function CasinoEntranceDemo() {
  const [generation, setGeneration] = useState(0);
  const reset = () => setGeneration((current) => current + 1);
  return (
    <>
      <LabControls>
        <button data-lab-play type="button" onClick={reset}>
          入口からやり直す
        </button>
      </LabControls>
      {/* 開発パネルの確認画面は高さを持たないので、画面いっぱいに広げる。 */}
      <div style={{ position: "fixed", inset: 0 }}>
        <EntryView
          key={generation}
          invitedRoomId={null}
          onEnter={(room) => {
            room.connection.close();
            reset();
          }}
        />
      </div>
    </>
  );
}
