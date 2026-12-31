import type { RouletteWheel } from "./wheel-component.ts";
import type { WheelPhysicsState } from "../../../../shared/games/common/wheel/wheel-physics.ts";

/** 回転の流れが、ホイールに求める操作。 */
export type FlowWheel = Pick<
  RouletteWheel,
  "prepareAudio" | "receiveRoomFrame" | "pauseRoomPlayback" | "reset"
>;

/** 届いたコマに、補間せずにすぐ位置を合わせるか。`first` は、今の回転で最初のコマ。 */
export type SnapRule = (frame: WheelPhysicsState, first: boolean) => boolean;

/** ROULETTE: 回転の始まりのコマだけ、すぐ合わせる。 */
export const snapAtStart: SnapRule = (frame) => frame.elapsed === 0;
/** SPLENDER ROULETTE: 最初のコマと、止まったコマ(結果の視点が球の位置を使う)。 */
export const snapFirstAndStopped: SnapRule = (frame, first) => first || frame.finished;

/**
 * ROULETTE と SPLENDER ROULETTE が共通で使う、サーバーから届く回転の流れ。
 * 音の準備、コマの受け取り、次のラウンド、通信切断を、卓ごとに書かない。
 */
export function createWheelFlow(wheel: FlowWheel, snap: SnapRule) {
  let first = true;
  let spinning = false;
  return {
    /** BETなどの操作で、ホイールの音を使えるようにする(ブラウザの自動再生制限のため)。 */
    prepareAudio() {
      wheel.prepareAudio();
    },
    /** 回転中のコマを受け取る。回転が始まる時は、操作がなくても音を準備する。 */
    receive(frame: WheelPhysicsState) {
      if (frame.spinning && !spinning) wheel.prepareAudio();
      spinning = frame.spinning;
      wheel.receiveRoomFrame(frame, snap(frame, first));
      first = false;
    },
    /** 保存されていた状態を、そのまま表示する(入室、画面の作り直し)。 */
    show(frame: WheelPhysicsState) {
      wheel.receiveRoomFrame(frame, true);
    },
    newRound() {
      first = true;
      spinning = false;
      wheel.reset();
    },
    /** 通信が切れた時に、再生と回転音を止める。次のコマが届くと再開する。 */
    pause() {
      wheel.pauseRoomPlayback();
    },
  };
}
