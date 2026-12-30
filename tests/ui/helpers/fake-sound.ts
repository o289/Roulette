// ブラウザの音(Web Audio API)の代わり。鳴らした音を控え、何がいつ鳴ったかを答える。
// 音の時計は、テストの時計と同じ速さで進む(予約しても、時刻を待って鳴らしても、同じ結果になる)。

const round = (value: number) => Math.round(value * 10_000) / 10_000;

class Param {
  private current: number;
  readonly events: { value: number; time: number }[] = [];
  constructor(initial = 0) {
    this.current = initial;
  }
  get value() {
    return this.current;
  }
  set value(next: number) {
    this.current = next;
  }
  setValueAtTime(value: number, time: number) {
    if (this.events.length === 0) this.current = value;
    this.events.push({ value, time });
    return this;
  }
  exponentialRampToValueAtTime(value: number, time: number) {
    this.events.push({ value, time });
    return this;
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.events.push({ value, time });
    return this;
  }
  setTargetAtTime() {
    return this;
  }
  cancelScheduledValues() {
    return this;
  }
}

class Node {
  outputs: Node[] = [];
  connect(next: Node) {
    this.outputs.push(next);
    return next;
  }
  disconnect() {
    snapshot();
    this.outputs = [];
    drop();
  }
}
class Gain extends Node {
  gain = new Param(1);
}
class Filter extends Node {
  type = "lowpass";
  frequency = new Param(350);
  Q = new Param(1);
}
class Compressor extends Node {
  threshold = new Param(-24);
  ratio = new Param(12);
  knee = new Param(30);
  attack = new Param(0.003);
  release = new Param(0.25);
}

type Route = { gains: Gain[]; compressor: Compressor | null };

class Source extends Node {
  startAt: number | null = null;
  stopAt = Infinity;
  /** 出力につながっていた時の経路。 */
  route: Route | null = null;
  /** 鳴る前に止められた。 */
  cancelled = false;
  onended: (() => void) | null = null;
  constructor(readonly context: FakeAudioContext) {
    super();
    sources.push(this);
  }
  start(at = 0) {
    this.startAt = Math.max(at, this.context.currentTime);
  }
  stop(at = 0) {
    snapshot();
    this.stopAt = Math.max(at, this.context.currentTime);
    drop();
  }
}
class Oscillator extends Source {
  type = "sine";
  frequency = new Param(440);
}
class BufferSource extends Source {
  buffer: unknown = null;
  loop = false;
  playbackRate = new Param(1);
}

let sources: Source[] = [];

function routeOf(source: Source): Route | null {
  const walk = (node: Node, route: Route): Route | null => {
    if (node === source.context.destination) return route;
    const next: Route = {
      gains: node instanceof Gain ? [...route.gains, node] : route.gains,
      compressor: node instanceof Compressor ? node : route.compressor,
    };
    for (const output of node.outputs) {
      const found = walk(output, next);
      if (found) return found;
    }
    return null;
  };
  return source.context.state === "closed" ? null : walk(source, { gains: [], compressor: null });
}

function snapshot() {
  for (const source of sources) source.route = routeOf(source) ?? source.route;
}

/** 鳴り始める前に、出力から外されたか止められた音は、鳴らなかったことにする。 */
function drop() {
  for (const source of sources) {
    if (source.startAt === null || source.startAt <= source.context.currentTime) continue;
    if (!routeOf(source) || source.stopAt <= source.startAt) source.cancelled = true;
  }
}

export class FakeAudioContext {
  readonly sampleRate = 8_000;
  readonly destination = new Node();
  state: "running" | "suspended" | "closed" = "running";
  get currentTime() {
    return Date.now() / 1000;
  }
  resume() {
    if (this.state === "suspended") this.state = "running";
    return Promise.resolve();
  }
  suspend() {
    snapshot();
    this.state = "suspended";
    return Promise.resolve();
  }
  close() {
    snapshot();
    this.state = "closed";
    drop();
    return Promise.resolve();
  }
  createGain() {
    return new Gain();
  }
  createBiquadFilter() {
    return new Filter();
  }
  createDynamicsCompressor() {
    return new Compressor();
  }
  createOscillator() {
    return new Oscillator(this);
  }
  createBufferSource() {
    return new BufferSource(this);
  }
  createBuffer(_channels: number, length: number) {
    const data = new Float32Array(length);
    return { length, getChannelData: () => data };
  }
}

/** 押してもブラウザが音を許さない状態。 */
export class SuspendedAudioContext extends FakeAudioContext {
  override state: "running" | "suspended" | "closed" = "suspended";
  override resume() {
    return Promise.resolve();
  }
}

export const resetSounds = () => void (sources = []);

/** 音の部品1つの、外から聞こえる中身。`at` は鳴り始め(ミリ秒)。 */
export type HeardPart = {
  at: number;
  sound: string;
  volume: number;
  length: number;
  master: string;
};

const sorted = (parts: HeardPart[]) =>
  parts.sort((a, b) => a.at - b.at || a.sound.localeCompare(b.sound) || a.volume - b.volume);

function describe(source: Source, origin: number): HeardPart | null {
  const route = source.route;
  if (source.startAt === null || source.cancelled || !route) return null;
  const [envelope, ...rest] = route.gains;
  if (!envelope) return null;
  const events = envelope.gain.events;
  const volume = Math.max(...events.map(({ value }) => value));
  const peakAt = events.find(({ value }) => value === volume)!.time;
  const end = Math.max(...events.map(({ time }) => time));
  const begin = events[0]!.time;
  let sound: string;
  if (source instanceof Oscillator)
    sound = `${source.type} ${Math.round(source.frequency.value * 10) / 10}`;
  else {
    const filter = source.outputs.find((node) => node instanceof Filter) as Filter;
    const [from, to] = filter.frequency.events.map(({ value }) => value);
    const peak = Math.round(((peakAt - begin) / (end - begin)) * 100) / 100;
    sound = `noise ${filter.type} ${from}>${to} q${filter.Q.value} peak${peak}`;
  }
  const master = round(rest.reduce((total, node) => total * node.gain.value, 1));
  const compressor = route.compressor;
  return {
    at: Math.round((source.startAt - origin / 1000) * 1000),
    sound,
    volume: round(volume),
    length: Math.round((end - begin) * 1000),
    master: compressor
      ? `${master} compressor ${compressor.threshold.value}/${compressor.ratio.value}`
      : `${master}`,
  };
}

/** `origin`(テストの時計のミリ秒)を0として、鳴った音と、鳴る予約がある音。 */
export function heard(origin: number): HeardPart[] {
  snapshot();
  return sorted(
    sources.flatMap((source) => {
      const part = describe(source, origin);
      return part && part.at >= 0 ? [part] : [];
    }),
  );
}

/** 今鳴っているか、これから鳴る音の数。 */
export function sounding(): number {
  return sources.filter((source) => {
    if (source.startAt === null || source.cancelled) return false;
    const route = routeOf(source);
    if (!route || route.gains.some((node) => node.gain.value === 0)) return false;
    const end = Math.max(...route.gains[0]!.gain.events.map(({ time }) => time));
    const now = source.context.currentTime;
    return end > now && source.stopAt > now;
  }).length;
}

/** 途中で切られずに、最後まで鳴る(鳴った)音の数。 */
export function uncut(): number {
  snapshot();
  return sources.filter((source) => {
    if (source.startAt === null || source.cancelled || !source.route) return false;
    const end = Math.max(...source.route.gains[0]!.gain.events.map(({ time }) => time));
    if (source.stopAt < end) return false;
    return end <= source.context.currentTime || routeOf(source) !== null;
  }).length;
}

// 以下は、仕様の音の中身(GRAND SEVEN の効果音の Issue の表)。

const CARD = "0.5";
const EFFECT = "0.45 compressor -10/8";

const tone = (at: number, wave: string, freq: number, volume: number, length: number) => ({
  at: Math.round(at * 1000),
  sound: `${wave} ${Math.round(freq * 10) / 10}`,
  volume: round(volume),
  length: Math.round(length * 1000),
  master: EFFECT,
});
/** 鐘は、高さの 1、2.76、5.4 倍を重ねる(音量は 1、0.3、0.1 倍、長さは 1、0.5、0.3 倍)。 */
const bell = (at: number, freq: number, volume: number, length: number) => [
  tone(at, "sine", freq, volume, length),
  tone(at, "sine", freq * 2.76, volume * 0.3, length * 0.5),
  tone(at, "sine", freq * 5.4, volume * 0.1, length * 0.3),
];
const bells = (freqs: number[], gap: number, volume: number, length: number, at = 0) =>
  freqs.flatMap((freq, index) => bell(at + index * gap, freq, volume, length));
const noise = (
  at: number,
  length: number,
  from: number,
  to: number,
  q: number,
  volume: number,
  peak: number,
  master = EFFECT,
) => ({
  at: Math.round(at * 1000),
  sound: `noise bandpass ${from}>${to} q${q} peak${peak}`,
  volume,
  length: Math.round(length * 1000),
  master,
});

export const SOUNDS = {
  card: [
    noise(0, 0.22, 900, 6000, 1.6, 0.5, 0.6, CARD),
    noise(0.2, 0.05, 5000, 3000, 1, 0.4, 0.05, CARD),
  ],
  bonus: bells([1319, 1976], 0.12, 0.25, 0.8),
  double: [...bells([659, 988], 0.08, 0.22, 0.5), ...bells([1319, 1976], 0.08, 0.24, 1.1, 0.34)],
  freeze: [...bells([3136, 2637, 2093], 0.09, 0.13, 1.2), noise(0, 0.9, 9000, 5000, 3, 0.18, 0.15)],
  flipThree: [0, 1, 2].flatMap((i) => [
    noise(i * 0.18, 0.14, 900, 5500 + 600 * i, 1.6, 0.5, 0.7),
    tone(i * 0.18 + 0.13, "triangle", 880 * (1 + 0.26 * i), 0.2, 0.14),
  ]),
  secondChance: [
    tone(0, "sine", 523, 0.3, 0.15),
    tone(0.14, "sine", 784, 0.3, 0.15),
    ...bell(0.28, 1568, 0.3, 1),
  ],
  grandSeven: [
    ...bells([523, 587, 659, 784, 880, 988, 1047], 0.11, 0.17, 0.5),
    ...[523, 659, 784, 1047].map((freq) => tone(0.85, "triangle", freq, 0.13, 2)),
    ...bells([2093, 2637, 3136, 4186], 0.06, 0.1, 1.2, 0.9),
  ],
} satisfies Record<string, HeardPart[]>;

/** 出来事の始めから `ms` 後に、それぞれの音が鳴る時に聞こえる中身。 */
export const expected = (...cues: [keyof typeof SOUNDS, number][]) =>
  sorted(cues.flatMap(([name, ms]) => SOUNDS[name].map((part) => ({ ...part, at: part.at + ms }))));
