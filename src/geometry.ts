import type { Contour } from '@open-patterns/opf';
import type { Pt } from './dxf-writer.js';

/** A point of a flattened contour. */
export interface PathPoint {
  at: Pt;
  /**
   * - `inside`: a point that flattening added to a curve.
   * - `joint`: a point of the document where a curve starts or ends.
   * - `line`: any other point of the document.
   */
  kind: 'inside' | 'joint' | 'line';
}

export interface Path {
  points: PathPoint[];
  closed: boolean;
}

export const pointAt = (vertices: number[], i: number): Pt => [vertices[2 * i], vertices[2 * i + 1]];

const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** The number of equal steps that keep each cubic of a contour within the tolerance; 0 for lines. */
export function curveSteps(contour: Contour, vertices: number[], tolerance: number): number[] {
  let from = contour.start;
  return contour.segments.map((s) => {
    if (s.type === 'lines') {
      from = s.to.at(-1)!;
      return 0;
    }
    const [p0, p1, p2, p3] = [from, s.c1, s.c2, s.to].map((i) => pointAt(vertices, i));
    from = s.to;
    // The distance from the chord is at most h² / 8 times the largest second derivative.
    const bend = (a: Pt, b: Pt, c: Pt): number => Math.hypot(a[0] - 2 * b[0] + c[0], a[1] - 2 * b[1] + c[1]);
    const second = 6 * Math.max(bend(p0, p1, p2), bend(p1, p2, p3));
    return Math.max(4, Math.ceil(Math.sqrt(second / (8 * tolerance))));
  });
}

/** The points along a contour, with each cubic divided into the given number of steps. */
export function flatten(contour: Contour, vertices: number[], steps: number[]): Path {
  const points: PathPoint[] = [{ at: pointAt(vertices, contour.start), kind: 'line' }];
  contour.segments.forEach((s, k) => {
    if (s.type === 'lines') {
      for (const i of s.to) points.push({ at: pointAt(vertices, i), kind: 'line' });
      return;
    }
    const start = points.at(-1)!;
    start.kind = 'joint';
    const [p0, p1, p2, p3] = [start.at, ...[s.c1, s.c2, s.to].map((i) => pointAt(vertices, i))];
    for (let n = 1; n < steps[k]; n++) {
      const t = n / steps[k];
      const [a, b, c] = [lerp(p0, p1, t), lerp(p1, p2, t), lerp(p2, p3, t)];
      points.push({ at: lerp(lerp(a, b, t), lerp(b, c, t), t), kind: 'inside' });
    }
    points.push({ at: p3, kind: 'joint' });
  });
  return { points, closed: contour.closed };
}

/** Directions that differ by more than this meet in a corner. */
const CORNER = (25 * Math.PI) / 180;

/** Whether the path has a corner at a point. The ends of an open path are corners. */
export function isCorner({ points, closed }: Path, i: number): boolean {
  const here = points[i].at;
  const neighbour = (step: 1 | -1): Pt | undefined => {
    for (let n = 1; n < points.length; n++) {
      const k = i + n * step;
      if (!closed && (k < 0 || k >= points.length)) return undefined;
      const { at } = points[(k + points.length) % points.length];
      if (at[0] !== here[0] || at[1] !== here[1]) return at;
    }
    return undefined;
  };
  const before = neighbour(-1);
  const after = neighbour(1);
  if (!before || !after) return true;
  const turn =
    Math.atan2(after[1] - here[1], after[0] - here[0]) - Math.atan2(here[1] - before[1], here[0] - before[0]);
  return Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > CORNER;
}

/** Positive when the points run counter-clockwise. */
export function signedArea(points: Pt[]): number {
  return points.reduce((sum, [x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length];
    return sum + (x * ny - nx * y) / 2;
  }, 0);
}
