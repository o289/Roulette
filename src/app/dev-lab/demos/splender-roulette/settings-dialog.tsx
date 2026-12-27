import { useState } from "react";
import { LabControls } from "../../../../games/common/presentation/lab-controls.tsx";
import { SplenderSettingsDialog } from "../../../../games/splender-roulette/splender-settings-dialog.tsx";
import { defaultSplenderSettings } from "../../../../../shared/games/splender-roulette/modes/simple.ts";

/** SPLENDER ROULETTE のルール設定の確認画面。確定した値は、この画面の中だけで保持する。 */
export default function SettingsDialogDemo() {
  const [settings, setSettings] = useState(defaultSplenderSettings);
  const [open, setOpen] = useState<"host" | "participant">();
  return (
    <>
      <LabControls>
        <button data-lab-play type="button" onClick={() => setOpen("host")}>
          ホストで開く
        </button>
        <button data-lab-play type="button" onClick={() => setOpen("participant")}>
          参加者で開く
        </button>
      </LabControls>
      <main>
        <h2>ルール設定</h2>
      </main>
      {open && (
        <SplenderSettingsDialog
          settings={settings}
          editable={open === "host"}
          feedback=""
          confirmDisabled={false}
          onDismiss={() => setOpen(undefined)}
          onSettings={(next) => {
            setSettings(next);
            return true;
          }}
        />
      )}
    </>
  );
}
