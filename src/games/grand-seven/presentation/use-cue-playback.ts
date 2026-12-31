import { useEffect, useReducer } from "react";
import { grandSevenStepPlaying } from "../../../../shared/games/grand-seven/effect-timing.ts";
import type { GrandSevenStep } from "../../../../shared/games/grand-seven/events.ts";
import { serverNow } from "../../../network/server-clock.ts";

/** 端末の時計の合わせ直し(確認画面の停止や速さの変更も同じ)に追いつくための、確かめる間隔。 */
const CHECK_MS = 100;

/** `step` の再生中はその出来事、長さを過ぎたら null。同じ出来事は `gameId` と `seq` で見分ける。 */
export function useCuePlayback(gameId: string, step: GrandSevenStep | null) {
  const [, finished] = useReducer((count: number) => count + 1, 0);
  const key = step ? `${gameId}:${step.seq}` : null;
  const playing = step && grandSevenStepPlaying(step, serverNow()) ? step : null;
  const active = playing !== null;
  useEffect(() => {
    if (!step || !active) return;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      if (!grandSevenStepPlaying(step, serverNow())) return finished();
      timer = setTimeout(check, CHECK_MS);
    };
    check();
    return () => clearTimeout(timer);
    // 通知が届き直すと `step` は新しいオブジェクトになるので、出来事の番号で見分ける。
  }, [key, active]);
  return { key, playing };
}
