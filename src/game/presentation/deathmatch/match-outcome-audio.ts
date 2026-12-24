export function playMatchOutcome(
  context: AudioContext,
  win: boolean,
  elapsed: number,
  volume = 0.35,
) {
  if (context.state !== "running" || volume <= 0) return undefined;
  const master = context.createGain();
  master.gain.value = Math.min(volume, 1);
  master.connect(context.destination);
  const start = context.currentTime + 0.025 - elapsed / 1000;
  const voices: OscillatorNode[] = [];

  function note(
    time: number,
    frequency: number,
    length: number,
    volume: number,
    type: OscillatorType,
    end = frequency,
  ) {
    const when = time === 0 && elapsed < 180 ? context.currentTime + 0.013 : start + time;
    if (when < context.currentTime) return;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, when);
    oscillator.frequency.exponentialRampToValueAtTime(end, when + length);
    gain.gain.setValueAtTime(0.001, when);
    gain.gain.exponentialRampToValueAtTime(volume, when + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.001, when + length);
    oscillator.connect(gain);
    gain.connect(master);
    oscillator.onended = () => {
      oscillator.disconnect();
      gain.disconnect();
    };
    oscillator.start(when);
    oscillator.stop(when + length);
    voices.push(oscillator);
  }

  note(0, win ? 104 : 76, 0.46, 0.76, "sine", 31);
  for (const frequency of [183, 327, 679])
    note(0, frequency, 0.25, 0.16, "triangle", frequency * 0.7);
  if (win) {
    [261.63, 329.63, 392, 523.25, 659.25].forEach((frequency, index) => {
      note(0.1 + index * 0.19, frequency, 0.46, 0.33, "triangle");
      note(0.1 + index * 0.19, frequency * 2, 0.32, 0.09, "sine");
    });
    for (let index = 0; index < 12; index++) {
      const frequency = 1160 + (index % 4) * 183;
      note(0.45 + index * 0.23, frequency, 0.14, 0.16, "sine", frequency * 0.79);
    }
  } else {
    [220, 185, 155.56, 110].forEach((frequency, index) => {
      note(0.34 + index * 0.35, frequency, 0.58, 0.32, "triangle", frequency * 0.94);
    });
  }

  return () => {
    for (const voice of voices) {
      try {
        voice.stop();
      } catch {
        /* 音声は再生を終えている */
      }
    }
    master.disconnect();
  };
}
