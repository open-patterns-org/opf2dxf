import { readFileSync } from 'node:fs';
import type { Contour, OpfDocument, Piece, SizeSnapshot } from '@open-patterns/opf';
import { validate } from '@open-patterns/opf/validate';
import { convertDxf } from '@open-patterns/dxf2opf';
import { convertOpf, type ConvertOptions, type ConvertResult } from '../src/index.js';

export type Pt = [number, number];

/** Counter-clockwise, 100 wide. */
export const SQUARE: Pt[] = [
  [0, 0],
  [100, 0],
  [100, 100],
  [0, 100],
];

export function snapshot(extra: Partial<SizeSnapshot> = {}): SizeSnapshot {
  return {
    vertices: SQUARE.flat(),
    boundary: { start: 0, closed: true, segments: [{ type: 'lines', to: [1, 2, 3] }] },
    internalLines: [],
    internalCutouts: [],
    sewLines: [],
    stripeReferences: [],
    plaidReferences: [],
    gradeReferences: [],
    turnPoints: [],
    curvePoints: [],
    drillHoles: [],
    notches: [],
    annotations: [],
    ...extra,
  };
}

export function document(pieces: Piece[], extra: Partial<OpfDocument> = {}): OpfDocument {
  return {
    version: '0.5.0',
    asset: {
      authoringTool: 'Tool',
      authoringToolVersion: '1.2',
      authoringVendor: 'Vendor',
      creationDate: '01-02-2026',
      creationTime: '9:30',
      unit: 'mm',
    },
    style: { name: 'TEST', baseSize: 'M' },
    sizes: ['M'],
    pieces,
    ...extra,
  };
}

export const piece = (name: string, s: SizeSnapshot = snapshot(), extra: Partial<Piece> = {}): Piece => ({
  name,
  sizes: { M: s },
  ...extra,
});

export const fixture = (name: string): OpfDocument =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')) as OpfDocument;

/** Converts a valid document. */
export function convert(doc: OpfDocument, options?: ConvertOptions): ConvertResult {
  const { errors } = validate(JSON.parse(JSON.stringify(doc)));
  if (errors.length) throw new Error(errors.join('\n'));
  return convertOpf(doc, options);
}

/** Converts to DXF and back with dxf2opf, which must have nothing to report. */
export function roundTrip(doc: OpfDocument, options?: ConvertOptions): OpfDocument {
  const { document: back, diagnostics } = convertDxf(convert(doc, options).dxf);
  if (diagnostics.length) throw new Error(JSON.stringify(diagnostics.slice(0, 3)));
  return back;
}

export const at = (s: SizeSnapshot, i: number): Pt => [s.vertices[2 * i], s.vertices[2 * i + 1]];
export const points = (s: SizeSnapshot, c: Contour): Pt[] =>
  [c.start, ...c.segments.flatMap((x) => (x.type === 'lines' ? x.to : [x.to]))].map((i) => at(s, i));

/**
 * A snapshot with coordinates in place of vertex indices, rounded to the decimals of a profile, so
 * that snapshots with differently ordered vertices compare equal.
 */
export function resolved(s: SizeSnapshot, decimals: number, textHeight: number, scale = 1) {
  const n = (v: number): number => Number(v.toFixed(decimals)) + 0;
  const p = ([x, y]: Pt): Pt => [n(x * scale), n(y * scale)];
  const contour = (c: Contour) => ({ closed: c.closed, points: points(s, c).map(p) });
  const contours = (cs: Contour[] = []) => cs.map(contour);
  const indices = (is: number[]) => is.map((i) => p(at(s, i)));
  return {
    boundary: contour(s.boundary),
    internalLines: contours(s.internalLines),
    internalCutouts: contours(s.internalCutouts),
    sewLines: contours(s.sewLines),
    stripeReferences: contours(s.stripeReferences),
    plaidReferences: contours(s.plaidReferences),
    gradeReferences: contours(s.gradeReferences),
    grainLine: s.grainLine && contour(s.grainLine),
    mirrorLine: s.mirrorLine && contour(s.mirrorLine),
    turnPoints: indices(s.turnPoints),
    curvePoints: indices(s.curvePoints),
    drillHoles: indices(s.drillHoles),
    // DXF groups notches by layer
    notches: s.notches.map((x) => `${x.type} ${p(at(s, x.vertex))}`).sort(),
    annotations: s.annotations.map((a) => ({
      text: a.text,
      position: a.position && p([a.position.x, a.position.y]),
      height: n(a.height === undefined ? textHeight : a.height * scale),
      rotation: n(a.rotation ?? 0),
      source: a.source,
    })),
    // The order of the keys depends on the order in the DXF file
    qualityValidation: Object.fromEntries(
      Object.entries(s.qualityValidation ?? {})
        .map(([k, v]) => [k, contours(v as Contour[])] as const)
        .sort(([a], [b]) => (a < b ? -1 : 1)),
    ),
  };
}
