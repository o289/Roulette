import { actionSoundParts, type ActionSound, type ActionSoundPart } from "./action-sound.ts";

const MASTER_VOLUME = 0.5;
/** 音色ごとの倍音。[高さの倍率, 音量の倍率, 長さの倍率]。 */
const TIMBRES = {
  bell: [
    [1, 1, 1],
    [2.76, 0.3, 0.5],
    [5.4, 0.1, 0.3],
  ],
  soft: [
    [1, 1, 1],
    [2, 0.35, 0.7],
    [3, 0.15, 0.5],
  ],
  plain: [[1, 1, 1]],
} as const;

function scheduleTone(
  context: BaseAudioContext,
  output: AudioNode,
  part: ActionSoundPart & { type: "tone" },
  start: number,
) {
  for (const [pitch, level, stretch] of TIMBRES[part.timbre]) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const at = start + part.at;
    const end = at + part.length * stretch;
    oscillator.frequency.value = part.freq * pitch;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(part.volume * level, at + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    oscillator.connect(gain).connect(output);
    oscillator.start(at);
    oscillator.stop(end + 0.01);
  }
}

function scheduleNoise(
  context: BaseAudioContext,
  output: AudioNode,
  part: ActionSoundPart & { type: "noise" },
  start: number,
) {
  const length = Math.ceil(part.length * context.sampleRate);
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let index = 0; index < length; index++) samples[index] = Math.random() * 2 - 1;
  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const gain = context.createGain();
  const at = start + part.at;
  source.buffer = buffer;
  filter.type = "bandpass";
  filter.Q.value = part.q;
  filter.frequency.setValueAtTime(part.from, at);
  filter.frequency.exponentialRampToValueAtTime(part.to, at + part.length);
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(part.volume, at + part.length * part.peak);
  gain.gain.linearRampToValueAtTime(0, at + part.length);
  source.connect(filter).connect(gain).connect(output);
  source.start(at);
}

/** 行動の効果音を予約して鳴らす。返す関数で止める。音が使えない時は、何もしない。 */
export function playActionSound(context: AudioContext | null, kind: ActionSound) {
  if (!context || context.state !== "running" || document.hidden) return () => {};
  try {
    const master = context.createGain();
    master.gain.value = MASTER_VOLUME;
    master.connect(context.destination);
    for (const part of actionSoundParts(kind))
      if (part.type === "tone") scheduleTone(context, master, part, context.currentTime);
      else scheduleNoise(context, master, part, context.currentTime);
    return () => master.disconnect();
  } catch {
    // 音声の再生に失敗しても、ゲームは進める。
    return () => {};
  }
}
