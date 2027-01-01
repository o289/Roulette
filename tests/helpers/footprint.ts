// 上から見た範囲の重なりを調べる部品。

export type Point = readonly [x: number, z: number];

/** 点の集まりを囲む、いちばん外側の凸の形(反時計回り)。 */
export function convexHull(points: Point[]) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Point[]) => {
    const hull: Point[] = [];
    for (const p of list) {
      while (hull.length > 1) {
        const [a, b] = [hull.at(-2)!, hull.at(-1)!];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        hull.pop();
      }
      hull.push(p);
    }
    return hull.slice(0, -1);
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

/** 2つの凸の形の内側が重なるか(どちらかの辺の向きで離せれば、重ならない。接するだけは含めない)。 */
export function overlaps(a: readonly Point[], b: readonly Point[]) {
  return [a, b].every((shape) =>
    shape.every((start, i) => {
      const end = shape[(i + 1) % shape.length]!;
      const [x, z] = [start[1] - end[1], end[0] - start[0]];
      const length = Math.hypot(x, z);
      if (length < 1e-9) return true;
      const range = (points: readonly Point[]) => {
        const values = points.map((p) => (p[0] * x + p[1] * z) / length);
        return [Math.min(...values), Math.max(...values)] as const;
      };
      const [aMin, aMax] = range(a);
      const [bMin, bMax] = range(b);
      return aMin < bMax - 1e-6 && bMin < aMax - 1e-6;
    }),
  );
}
