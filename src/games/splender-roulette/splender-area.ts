/** SPLENDER ROULETTE の部屋の景色。3つを、部屋に入った時刻で使い分ける。 */
export type SplenderArea = "day" | "dusk" | "night";

type Rgb = readonly [number, number, number];

/** 景色ごとの名前、部屋のモデル、卓を照らす光の色(卓の上の灯りと、全体の光の上の色)。 */
export const SPLENDER_AREAS: Readonly<
  Record<SplenderArea, { label: string; file: string; lamp: Rgb; sky: Rgb }>
> = {
  day: {
    label: "昼の市場通り",
    file: "/splender-roulette/room/day.glb",
    lamp: [1, 0.93, 0.8],
    sky: [0.65, 0.76, 0.95],
  },
  dusk: {
    label: "夕暮れの隊商宿",
    file: "/splender-roulette/room/dusk.glb",
    lamp: [1, 0.66, 0.42],
    sky: [0.5, 0.42, 0.75],
  },
  night: {
    label: "夜のランタン市",
    file: "/splender-roulette/room/night.glb",
    lamp: [1, 0.78, 0.5],
    sky: [0.35, 0.45, 0.9],
  },
};

/** 端末の時計の時刻に合う景色。6時から昼、17時から夕暮れ、19時から翌6時までは夜。 */
export function splenderAreaAt(time: Date): SplenderArea {
  const hour = time.getHours();
  if (hour >= 6 && hour < 17) return "day";
  return hour >= 17 && hour < 19 ? "dusk" : "night";
}
