import { announceBells, type PhaseAnnouncement } from "./phase-announce.ts";

const MASTER_VOLUME = 0.5;
/** 1音を作るサイン波(高さの倍率と、音量の倍率)。 */
const PARTIALS = [
  [1, 1],
  [2.76, 0.35],
  [5.4, 0.12],
] as const;

/** ベルの音を予約して鳴らす。返す関数で止める。音が使えない時は、何もしない。 */
export function playAnnounceBells(context: AudioContext | null, kind: PhaseAnnouncement) {
  if (!context || context.state !== "running" || document.hidden) return () => {};
  try {
    const master = context.createGain();
    master.gain.value = MASTER_VOLUME;
    master.connect(context.destination);
    const start = context.currentTime;
    for (const bell of announceBells(kind))
      for (const [pitch, level] of PARTIALS) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const at = start + bell.at;
        const end = at + 0.9 / Math.sqrt(pitch);
        oscillator.frequency.value = bell.freq * pitch;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(bell.volume * level, at + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, end);
        oscillator.connect(gain).connect(master);
        oscillator.start(at);
        oscillator.stop(end + 0.02);
      }
    return () => master.disconnect();
  } catch {
    // 音声の再生に失敗しても、演出とゲームは進める。
    return () => {};
  }
}
