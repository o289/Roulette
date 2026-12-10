export function playMatchOutcome(context: AudioContext, win: boolean, elapsed: number, volume = .35) {
  if (context.state !== 'running' || volume <= 0) return undefined;
  const master = context.createGain();
  master.gain.value = Math.min(volume, 1);
  master.connect(context.destination);
  const start = context.currentTime + .025 - elapsed / 1000;
  const voices: OscillatorNode[] = [];

  function note(time: number, frequency: number, length: number, volume: number, type: OscillatorType, end = frequency) {
    const when = time === 0 && elapsed < 180 ? context.currentTime + .013 : start + time;
    if (when < context.currentTime) return;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, when);
    oscillator.frequency.exponentialRampToValueAtTime(end, when + length);
    gain.gain.setValueAtTime(.001, when);
    gain.gain.exponentialRampToValueAtTime(volume, when + .018);
    gain.gain.exponentialRampToValueAtTime(.001, when + length);
    oscillator.connect(gain);
    gain.connect(master);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    oscillator.start(when);
    oscillator.stop(when + length);
    voices.push(oscillator);
  }

  note(0, win ? 104 : 76, .46, .76, 'sine', 31);
  for (const frequency of [183, 327, 679]) note(0, frequency, .25, .16, 'triangle', frequency * .7);
  if (win) {
    [261.63, 329.63, 392, 523.25, 659.25].forEach((frequency, index) => {
      note(.1 + index * .19, frequency, .46, .33, 'triangle');
      note(.1 + index * .19, frequency * 2, .32, .09, 'sine');
    });
    for (let index = 0; index < 12; index++) {
      const frequency = 1160 + (index % 4) * 183;
      note(.45 + index * .23, frequency, .14, .16, 'sine', frequency * .79);
    }
  } else {
    [220, 185, 155.56, 110].forEach((frequency, index) => {
      note(.34 + index * .35, frequency, .58, .32, 'triangle', frequency * .94);
    });
  }

  return () => {
    for (const voice of voices) { try { voice.stop(); } catch { /* the voice ended */ } }
    master.disconnect();
  };
}
