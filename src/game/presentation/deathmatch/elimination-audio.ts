export function playEliminationCue(context: AudioContext, elapsed: number, volume = 0.3) {
  if (context.state !== "running" || volume <= 0) return undefined;
  const start = context.currentTime - elapsed / 1000;
  const output = context.createGain();
  output.gain.value = Math.min(1, volume);
  output.connect(context.destination);
  const sources: AudioScheduledSourceNode[] = [];

  function tone(time: number, length: number, level: number, from: number, to: number) {
    const when = start + time;
    if (when < context.currentTime) return;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.setValueAtTime(from, when);
    oscillator.frequency.exponentialRampToValueAtTime(to, when + length);
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(level, when + 0.009);
    gain.gain.exponentialRampToValueAtTime(0.001, when + length);
    oscillator.connect(gain);
    gain.connect(output);
    oscillator.onended = () => {
      oscillator.disconnect();
      gain.disconnect();
    };
    oscillator.start(when);
    oscillator.stop(when + length);
    sources.push(oscillator);
  }

  for (const beat of [0.5, 1.02]) {
    tone(beat, 0.19, 0.8, 81, 43);
    tone(beat + 0.13, 0.14, 0.45, 70, 38);
  }
  tone(1.5, 0.56, 0.9, 63, 30);
  for (const partial of [137, 249, 523, 886, 1618]) tone(1.5, 0.27, 0.25, partial, partial * 0.76);

  const impact = start + 1.5;
  if (impact >= context.currentTime) {
    const length = 0.22;
    const buffer = context.createBuffer(
      1,
      Math.ceil(context.sampleRate * length),
      context.sampleRate,
    );
    const data = buffer.getChannelData(0);
    for (let index = 0; index < data.length; index++) {
      data[index] = (Math.random() * 2 - 1) * 0.5 * (1 - index / data.length) ** 4;
    }
    const noise = context.createBufferSource();
    const filter = context.createBiquadFilter();
    noise.buffer = buffer;
    filter.type = "bandpass";
    filter.frequency.value = 920;
    filter.Q.value = 0.8;
    noise.connect(filter);
    filter.connect(output);
    noise.onended = () => {
      noise.disconnect();
      filter.disconnect();
    };
    noise.start(impact);
    sources.push(noise);
  }

  return () => {
    for (const source of sources) {
      try {
        source.stop();
      } catch {
        /* 再生終了済み */
      }
    }
    output.disconnect();
  };
}
