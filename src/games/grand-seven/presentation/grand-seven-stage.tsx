import { useEffect, useEffectEvent, useRef, useState, type ReactNode, type RefObject } from "react";
import type { GrandSevenSeat } from "../../../../shared/games/grand-seven/events.ts";
import type { GrandSevenPublicState } from "../../../../shared/games/grand-seven/protocol.ts";
import { bootScene } from "../../common/scene/scene-boot.ts";
import { GrandSevenTableScene } from "../scene/table-scene.ts";
import { useEffectSounds } from "../sound/use-effect-sounds.ts";
import { EffectOverlay } from "./effect-overlay.tsx";
import { useCuePlayback } from "./use-cue-playback.ts";
import "../../../styles/grand-seven-stage.css";

/** 表示領域に対する割合 0〜1。 */
export type GrandSevenSeatAnchors = Partial<Record<GrandSevenSeat, { x: number; y: number }>>;

/** GRAND SEVEN の画面と3Dの境目。卓を描き、出来事を1回ずつ再生して、音を鳴らし、演出の文字を重ねる。 */
export function GrandSevenStage(props: {
  /** null は、状態が届く前(待機画面)。卓と部屋だけを描く。 */
  state: GrandSevenPublicState | null;
  /** 音の出力。渡さない場合は、音を鳴らさない。 */
  audio?: RefObject<AudioContext | null>;
  onSeatAnchors(anchors: GrandSevenSeatAnchors): void;
  onReady(): void;
  onFailure(): void;
}): ReactNode {
  const { state } = props;
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<GrandSevenTableScene | null>(null);
  /** 3D画面に渡した、直前の状態と出来事。 */
  const shown = useRef<{ key: string | null; state: GrandSevenPublicState | null }>({
    key: null,
    state: null,
  });
  const playingKey = useRef<string | null>(null);
  const [ready, setReady] = useState(false);
  const [anchors, setAnchors] = useState<GrandSevenSeatAnchors>({});
  const { key, playing } = useCuePlayback(state?.gameId ?? "", state?.step ?? null);
  const active = playing !== null;
  useEffectSounds(state, key, playing, props.audio);

  const boot = useEffectEvent(() =>
    bootScene(
      () =>
        new GrandSevenTableScene(host.current!, {
          onAnchors: (next) => {
            setAnchors(next);
            props.onSeatAnchors(next);
          },
        }),
      {
        onReady: (created) => {
          if (scene.current !== created) return;
          setReady(true);
          props.onReady();
        },
        onFailure: (failed) => {
          if (failed && scene.current !== failed) return;
          failed?.dispose();
          scene.current = null;
          props.onFailure();
        },
      },
    ),
  );
  useEffect(() => {
    scene.current = boot();
    return () => {
      scene.current?.dispose();
      scene.current = null;
      shown.current = { key: null, state: null };
      playingKey.current = null;
      setReady(false);
    };
  }, []);

  useEffect(() => {
    const table = scene.current;
    if (!ready || !table || !state) return;
    const previous = shown.current;
    shown.current = { key, state };
    if (playing && key !== previous.key) {
      // 前の演出は、直前の状態の形にそろえて終える。
      // 再戦の最初の出来事では、前の試合の形に戻さない。
      if (previous.state?.gameId === state.gameId) table.setView(previous.state);
      table.play(state, playing);
      playingKey.current = key;
    } else if (!playing || playingKey.current !== key) {
      // 再生中に同じ出来事の状態が届き直しても、動きは止めない。
      playingKey.current = null;
      table.setView(state);
    }
  }, [ready, state, key, active]);

  return (
    <div className="grand-seven-stage">
      <div className="grand-seven-canvas" ref={host} />
      {state && playing && <EffectOverlay state={state} step={playing} anchors={anchors} />}
    </div>
  );
}
