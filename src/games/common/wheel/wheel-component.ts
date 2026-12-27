import {
  DEFAULT_ROULETTE_VARIANT,
  type RouletteVariant,
} from "../../../../shared/games/common/roulette.ts";
import * as THREE from "three";
import { disposeMeshes, loadRouletteModel } from "./roulette-model.ts";
import { WheelPlayback } from "./wheel-playback.ts";
import { openingWheelState } from "../../../../shared/games/common/wheel/wheel-launch-pose.ts";
import type {
  WheelPhysics,
  WheelPhysicsState,
} from "../../../../shared/games/common/wheel/wheel-physics.ts";
import {
  createTickCounter,
  enteredPocketRegion,
  rollingSoundSettings,
  writeDropSamples,
  writeRollingSamples,
  writeTickSamples,
} from "./wheel-audio.ts";

const TAU = Math.PI * 2;
const BALL_SOUND_GAIN_MULTIPLIER = 8;

export type SceneSnapshot = {
  state: "読み込み中" | "読込エラー" | "結果" | "回転中" | "再試行" | "静かな卓";
  elapsed: number;
  rotorSpeed: number;
  ballSpeed: number;
  result: number | null;
};
type OnSnapshot = (snapshot: SceneSnapshot) => void;
type RollingAudio = { source: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode };

/** 共有ルーレットモデルとシミュレーション。呼び出し側がrootを配置し、返されるHDRテクスチャを所有する。 */
export class RouletteWheel {
  readonly root = new THREE.Group();
  private rotorVisual = new THREE.Group();
  private ballVisual = new THREE.Group();
  private physics: WheelPhysics | null = null;
  private disposed = false;
  private initialized = false;
  private ready = false;
  private environment: THREE.DataTexture | null = null;
  private lastSnapshotPhase = "";
  private lastReport = 0;
  private audioContext: AudioContext | null = null;
  private rollingAudio: RollingAudio | null = null;
  private readonly ticks = createTickCounter();
  private previousAudioState: ReturnType<WheelPhysics["state"]> | null = null;
  private visibilityListener: (() => void) | null = null;
  private dropPlayed = false;
  private playbackPaused = false;
  private readonly playback: WheelPlayback | null;

  constructor(
    private onSnapshot: OnSnapshot,
    remote = false,
    private readonly variant: RouletteVariant = DEFAULT_ROULETTE_VARIANT,
  ) {
    this.playback = remote ? new WheelPlayback() : null;
    this.root.add(this.rotorVisual, this.ballVisual);
  }

  /** ホイールアセットと物理状態を読み込む。返されたHDRテクスチャは呼び出し側へ引き渡す。 */
  async initialize(): Promise<THREE.DataTexture> {
    if (this.initialized) throw new Error("RouletteWheel.initialize() may only be called once.");
    this.initialized = true;
    const model = await loadRouletteModel(this.variant);
    this.environment = model.environment;
    if (this.disposed) {
      disposeMeshes(model.fixed);
      disposeMeshes(model.rotor);
      disposeMeshes(model.sphere);
      this.environment.dispose();
      this.environment = null;
      throw new Error("RouletteWheel was disposed during initialization.");
    }
    this.root.add(model.fixed);
    this.rotorVisual.add(model.rotor);
    this.ballVisual.add(model.sphere);
    try {
      if (!this.playback) {
        const { WheelPhysics } =
          await import("../../../../shared/games/common/wheel/wheel-physics.ts");
        if (!this.disposed) this.physics = await WheelPhysics.create(this.variant);
      }
    } catch (error) {
      if (!this.disposed) {
        disposeMeshes(this.root);
        this.root.clear();
        this.environment?.dispose();
        this.environment = null;
      }
      throw error;
    }
    if (this.disposed) {
      this.physics?.dispose();
      this.physics = null;
      throw new Error("RouletteWheel was disposed during initialization.");
    }
    this.ready = true;
    const state =
      this.physics?.state() ??
      this.playback?.sample(performance.now()) ??
      openingWheelState(this.variant);
    this.previousAudioState = state;
    this.syncVisuals(state);
    this.publish(state);
    this.environment = null;
    return model.environment;
  }

  advance(dt: number) {
    if (this.disposed || !this.ready) return;
    if (this.playback) {
      const frame = this.playback.sample(performance.now());
      if (frame && !this.playbackPaused) this.renderState(frame);
      return;
    }
    if (this.physics) {
      this.physics.advance(dt);
      this.renderState(this.physics.state());
    }
  }

  receiveRoomFrame(frame: WheelPhysicsState, snap: boolean) {
    if (this.disposed || !this.playback) return;
    this.playbackPaused = false;
    this.playback.push(frame, snap);
    if (snap && this.ready) {
      this.previousAudioState = frame;
      this.dropPlayed = false;
      this.renderState(frame);
    }
  }

  pauseRoomPlayback() {
    if (!this.playback) return;
    this.playbackPaused = true;
    this.stopRollingAudio();
  }

  private renderState(state: WheelPhysicsState) {
    try {
      this.updateAudio(state);
    } catch {
      try {
        this.stopRollingAudio();
      } catch {
        /* 物理演算と表示はそのまま利用できる。 */
      }
    }
    this.syncVisuals(state);
    const phase = state.finished
      ? "finished"
      : state.spinning
        ? "spinning"
        : state.elapsed >= 45
          ? "timeout"
          : "idle";
    if (phase !== this.lastSnapshotPhase || state.elapsed - this.lastReport >= 0.15)
      this.publish(state);
  }

  spin() {
    if (!this.physics || this.physics.state().spinning) return;
    this.prepareAudio();
    this.previousAudioState = this.physics.state();
    this.physics.launch();
    this.dropPlayed = false;
    this.publish(this.physics.state());
  }

  reset() {
    if (this.playback) {
      this.receiveRoomFrame(openingWheelState(this.variant), true);
      this.pauseRoomPlayback();
      return;
    }
    if (!this.physics) return;
    this.physics.reset();
    this.dropPlayed = false;
    const state = this.physics.state();
    this.stopRollingAudio();
    this.previousAudioState = state;
    this.syncVisuals(state);
    this.lastSnapshotPhase = "";
    this.publish(state);
  }

  /** 静止したボールのワールド座標。結果発表カメラから使用する。 */
  resultBallWorldPosition(target = new THREE.Vector3()) {
    this.root.updateMatrixWorld(true);
    return this.root.localToWorld(target.copy(this.ballVisual.position));
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.physics?.dispose();
    this.physics = null;
    this.stopRollingAudio();
    if (this.visibilityListener && typeof document !== "undefined")
      document.removeEventListener("visibilitychange", this.visibilityListener);
    this.visibilityListener = null;
    this.audioContext?.close().catch(() => {});
    this.audioContext = null;
    disposeMeshes(this.root);
    this.root.clear();
    this.environment?.dispose();
    this.environment = null;
  }

  prepareAudio() {
    try {
      const AudioContextConstructor = globalThis.AudioContext;
      if (!AudioContextConstructor) return;
      this.audioContext ??= new AudioContextConstructor();
      if (!this.visibilityListener && typeof document !== "undefined") {
        this.visibilityListener = () => {
          if (document.hidden) this.stopRollingAudio();
        };
        document.addEventListener("visibilitychange", this.visibilityListener);
      }
      void this.audioContext.resume().catch(() => {});
    } catch {
      // 音声は任意機能。ブラウザーに拒否されても物理演算と操作を続ける。
    }
  }

  private updateAudio(state: ReturnType<WheelPhysics["state"]>) {
    const context = this.audioContext;
    if (
      !context ||
      context.state !== "running" ||
      (typeof document !== "undefined" && document.hidden)
    ) {
      this.stopRollingAudio();
      this.previousAudioState = state;
      return;
    }
    if (state.spinning && state.ballSpeed > 0.08) {
      if (!this.rollingAudio) {
        const buffer = context.createBuffer(1, context.sampleRate * 4, context.sampleRate);
        writeRollingSamples(buffer.getChannelData(0), context.sampleRate);
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        const filter = context.createBiquadFilter();
        filter.type = "lowpass";
        filter.Q.value = 0.55;
        const gain = context.createGain();
        gain.gain.value = 0;
        source.connect(filter);
        filter.connect(gain);
        gain.connect(context.destination);
        source.start();
        this.rollingAudio = { source, filter, gain };
      }
      const { filter, gain } = this.rollingAudio;
      const sound = rollingSoundSettings(state.ballSpeed);
      const volume = sound.gain * BALL_SOUND_GAIN_MULTIPLIER;
      const now = context.currentTime;
      this.rollingAudio.source.playbackRate.cancelScheduledValues(now);
      this.rollingAudio.source.playbackRate.setTargetAtTime(sound.playbackRate, now, 0.08);
      filter.frequency.cancelScheduledValues(now);
      filter.frequency.setTargetAtTime(sound.cutoff, now, 0.08);
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(volume, now, 0.09);
      if (this.ticks.push(state.ball)) this.playTickSound(context, volume);
    } else this.stopRollingAudio();

    if (
      state.spinning &&
      !this.dropPlayed &&
      this.previousAudioState &&
      enteredPocketRegion(this.previousAudioState, state, this.variant)
    ) {
      this.dropPlayed = true;
      this.playDropSound(context);
    }
    this.previousAudioState = state;
  }

  private stopRollingAudio() {
    this.ticks.reset();
    const audio = this.rollingAudio;
    const context = this.audioContext;
    if (!audio) return;
    this.rollingAudio = null;
    audio.source.onended = () => {
      audio.source.disconnect();
      audio.filter.disconnect();
      audio.gain.disconnect();
    };
    if (context?.state === "running") {
      const now = context.currentTime;
      audio.gain.gain.cancelScheduledValues(now);
      audio.gain.gain.setTargetAtTime(0, now, 0.045);
      try {
        audio.source.stop(now + 0.2);
      } catch {
        /* 停止済み */
      }
    } else {
      try {
        audio.source.stop();
      } catch {
        /* 停止済み */
      }
    }
  }

  private playTickSound(context: AudioContext, volume: number) {
    try {
      const buffer = context.createBuffer(
        1,
        Math.ceil(context.sampleRate * 0.04),
        context.sampleRate,
      );
      writeTickSamples(buffer.getChannelData(0), context.sampleRate);
      const source = context.createBufferSource();
      source.buffer = buffer;
      const gain = context.createGain();
      gain.gain.value = volume;
      source.connect(gain);
      gain.connect(context.destination);
      source.onended = () => {
        source.disconnect();
        gain.disconnect();
      };
      source.start(context.currentTime);
    } catch {
      /* 音声エラーで回転を中断しない。 */
    }
  }

  private playDropSound(context: AudioContext) {
    try {
      const now = context.currentTime;
      const duration = 0.075;
      const buffer = context.createBuffer(
        1,
        Math.ceil(context.sampleRate * duration),
        context.sampleRate,
      );
      writeDropSamples(buffer.getChannelData(0), context.sampleRate);
      const transient = context.createBufferSource();
      transient.buffer = buffer;
      const transientFilter = context.createBiquadFilter();
      transientFilter.type = "lowpass";
      transientFilter.frequency.value = 4200;
      const transientGain = context.createGain();
      transientGain.gain.value = 0.07 * BALL_SOUND_GAIN_MULTIPLIER;
      transient.connect(transientFilter);
      transientFilter.connect(transientGain);
      transientGain.connect(context.destination);
      transient.onended = () => {
        transient.disconnect();
        transientFilter.disconnect();
        transientGain.disconnect();
      };
      transient.start(now);
      transient.stop(now + duration);
    } catch {
      /* 音声エラーで回転を中断しない。 */
    }
  }

  private syncVisuals(state: ReturnType<WheelPhysics["state"]>) {
    this.rotorVisual.rotation.y = -(state.rotorAngle % TAU);
    this.ballVisual.position.set(state.ball.x, state.ball.y, state.ball.z);
    this.ballVisual.quaternion.set(
      state.ballRotation.x,
      state.ballRotation.y,
      state.ballRotation.z,
      state.ballRotation.w,
    );
  }

  private publish(state: ReturnType<WheelPhysics["state"]>) {
    const phase = state.finished
      ? "finished"
      : state.spinning
        ? "spinning"
        : state.elapsed >= 45
          ? "timeout"
          : "idle";
    this.lastSnapshotPhase = phase;
    this.lastReport = state.elapsed;
    this.onSnapshot({
      state:
        phase === "finished"
          ? "結果"
          : phase === "spinning"
            ? "回転中"
            : phase === "timeout"
              ? "再試行"
              : "静かな卓",
      elapsed: state.elapsed,
      rotorSpeed: Math.abs(state.rotorSpeed),
      ballSpeed: state.ballSpeed,
      result: state.result,
    });
  }
}
