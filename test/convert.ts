import { describe, expect, it } from 'vitest';
import type { Contour } from '@open-patterns/opf';
import { convertDxf } from '@open-patterns/dxf2opf';
import { accumark, clo, profiles } from '../src/index.js';
import {
  at,
  convert as convertToBytes,
  document,
  fixture,
  piece,
  points,
  resolved,
  roundTrip,
  snapshot,
  SQUARE,
  type Pt,
} from './helpers.js';

const texts = (dxf: string): string[] => [...dxf.matchAll(/^ {2}1\r\n(.*)\r$/gm)].map((m) => m[1]);
const count = (dxf: string, entity: string, layer: number): number =>
  dxf.split(`  0\r\n${entity}\r\n  8\r\n${layer}\r\n`).length - 1;
/** Converts, with the file as text: one character per byte. */
const convert = (...args: Parameters<typeof convertToBytes>) => {
  const { dxf, diagnostics } = convertToBytes(...args);
  return { dxf: Buffer.from(dxf).toString('latin1'), diagnostics };
};
const codes = (r: { diagnostics: Array<{ code: string }> }): string[] => r.diagnostics.map((d) => d.code);

const line = (from: number, to: number): Contour => ({
  start: from,
  closed: false,
  segments: [{ type: 'lines', to: [to] }],
});
const loop = (...[start, ...to]: number[]): Contour => ({ start, closed: true, segments: [{ type: 'lines', to }] });

/** Everything DXF can carry. Vertices 4 to 7 are a square inside the boundary. */
const full = snapshot({
  vertices: [...SQUARE.flat(), 10, 10, 20, 10, 20, 20, 10, 20, 50, 0],
  internalLines: [line(4, 5), loop(4, 5, 6, 7), loop(4, 6)],
  internalCutouts: [loop(4, 5, 6)],
  sewLines: [loop(4, 5, 6, 7)],
  stripeReferences: [line(5, 6)],
  plaidReferences: [line(6, 7)],
  gradeReferences: [line(7, 4)],
  grainLine: line(4, 7),
  mirrorLine: line(0, 3),
  turnPoints: [0, 1, 2, 3],
  curvePoints: [8],
  drillHoles: [6],
  notches: (['v-slit', 't', 'castle', 'check', 'u'] as const).map((type) => ({ vertex: 8, type })),
  annotations: [
    { text: 'Cut 2', position: { x: 5, y: 6 }, height: 3, rotation: 90 },
    { text: 'Quantity: 2', position: { x: 5, y: 6 }, height: 3, source: 'boundary' },
    { text: '# 136', position: { x: 0, y: 0 }, height: 3, source: 'turnPoints' },
    { text: 'NM', position: { x: 0, y: 0 }, height: 3, source: 'qualityValidation' },
  ],
  qualityValidation: { boundary: [loop(0, 1, 2, 3)], sewLines: [loop(4, 5, 6, 7)] },
});

describe.each(Object.values(profiles))('profile $name', (profile) => {
  const clean = (s: typeof full) => resolved(s, profile.decimals, profile.textHeight);

  it('keeps everything DXF can carry', () => {
    const doc = document([piece('A', full, { id: 'A' })]);
    const back = roundTrip(doc, { profile });
    expect(clean(back.pieces[0].sizes.M)).toEqual(clean(full));
    expect({ ...back, pieces: [] }).toEqual({ ...doc, pieces: [] });
  });

  it('keeps pieces, sizes and corners of the T-shirt', () => {
    const tee = fixture('tee.opf.json');
    const back = roundTrip(tee, { profile });
    expect(back.sizes).toEqual(tee.sizes);
    expect(back.pieces.map((p) => p.name)).toEqual(tee.pieces.map((p) => p.name));
    for (const [i, p] of back.pieces.entries()) {
      const lengths = new Set<number>();
      for (const [size, s] of Object.entries(p.sizes)) {
        const original = tee.pieces[i].sizes[size];
        const outline = points(s, s.boundary);
        lengths.add(outline.length);
        const has = new Set(outline.map(String));
        for (const corner of points(original, original.boundary)) expect(has).toContain(String(corner));
        expect(outline[0]).toEqual(points(original, original.boundary)[0]);
      }
      expect(lengths.size).toBe(1); // sizes correspond point by point
    }
  });

  it('is one line per value with CRLF, and an EOF', () => {
    const { dxf } = convert(document([piece('A\n0\r\nEOF\u0085B')]), { profile });
    expect(dxf).toMatch(/^[\x20-\x7e\r\n]*$/);
    expect(dxf.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/);
    expect(dxf.endsWith('  0\r\nEOF\r\n')).toBe(true);
    expect(convertDxf(dxf).document.pieces[0].name).toBe('A 0 EOF B');
  });

  it('keeps names in every script when dxf2opf reads them back', () => {
    const name = 'Rücken Größe 5€ 앞 😀';
    expect(roundTrip(document([piece(name)]), { profile }).pieces[0].name).toBe(name);
  });

  it('reads 0.4 documents', () => {
    expect(roundTrip(document([piece('A')], { version: '0.4.0' }), { profile }).pieces).toHaveLength(1);
  });

  it('keeps the true size of inch documents', () => {
    const doc = document([piece('A', full)]);
    doc.asset.unit = 'inch';
    const back = roundTrip(doc, { profile });
    expect(back.asset.unit).toBe(profile.millimetresOnly ? 'mm' : 'inch');
    const scale = profile.millimetresOnly ? 25.4 : 1;
    expect(clean(back.pieces[0].sizes.M)).toEqual(resolved(full, profile.decimals, profile.textHeight, scale));
    expect(codes(convert(doc, { profile }))).toEqual(profile.millimetresOnly ? ['unit-converted'] : []);
  });
});

describe('style of the profiles', () => {
  const doc = document([piece('A', snapshot({ internalLines: [line(0, 2)] }))]);

  it('writes CLO files with one closed boundary as it is', () => {
    const { dxf } = convert(doc);
    expect(dxf).toBe(convert(doc, { profile: clo }).dxf); // the default
    expect([count(dxf, 'POLYLINE', 1), count(dxf, 'POLYLINE', 8), count(dxf, 'LINE', 8)]).toEqual([1, 1, 0]);
    expect(texts(dxf)).toEqual([
      'AC1009',
      'PIECE NAME: A',
      'SIZE: M',
      'STYLE NAME: TEST',
      'CREATION DATE: 01-02-2026',
      'CREATION TIME: 9:30',
      'AUTHOR: Vendor',
      'PRODUCT: Tool',
      'VERSION: 1.2',
      'SAMPLE SIZE: M',
      'UNITS: METRIC',
    ]);
    expect(dxf).toContain(' 10\r\n100.000000\r\n');
  });

  it('writes CLO texts in Windows-1252, as verified in CLO', () => {
    const { dxf, diagnostics } = convert(document([piece('Rücken 5€')]));
    expect(dxf).toContain('PIECE NAME: R\xfccken 5\x80\r\n');
    expect(diagnostics).toEqual([]);
    expect(convert(document([piece('앞')])).dxf).toContain('PIECE NAME: \\U+C55E\r\n');
  });

  it('writes AccuMark files with one clockwise fragment per edge', () => {
    const { dxf } = convert(doc, { profile: accumark });
    expect([count(dxf, 'POLYLINE', 1), count(dxf, 'POLYLINE', 8), count(dxf, 'LINE', 8)]).toEqual([4, 0, 1]);
    const vertices = [...dxf.matchAll(/VERTEX\r\n {2}8\r\n1\r\n 10\r\n(.*)\r\n 20\r\n(.*)\r\n/g)].map((m) => [
      +m[1],
      +m[2],
    ]);
    const [a, b, c, d] = SQUARE;
    expect(vertices).toEqual([a, d, d, c, c, b, b, a]);
  });

  it('splits at turn points, in the other sizes like in the base size', () => {
    const base = snapshot({ turnPoints: [0, 2] });
    const sizes = { M: base, L: snapshot() };
    const { dxf } = convert(document([{ name: 'A', sizes }], { sizes: ['M', 'L'] }), { profile: accumark });
    expect(count(dxf, 'POLYLINE', 1)).toBe(4);
  });

  it('reverses all sizes alike, even one that crosses itself', () => {
    const eight = snapshot({ vertices: [0, 0, 100, 102, 100, 0, 0, 100] }); // runs clockwise by its area
    const doc = document([{ name: 'A', sizes: { M: snapshot(), L: eight } }], { sizes: ['M', 'L'] });
    const { dxf } = convert(doc, { profile: { ...clo, direction: 'clockwise' } });
    const starts = [...dxf.matchAll(/POLYLINE[^]*?VERTEX[^]*?VERTEX\r\n {2}8\r\n1\r\n 10\r\n(.*)\r\n 20\r\n(.*)\r/g)];
    expect(starts.map((m) => [+m[1], +m[2]])).toEqual([SQUARE[3], [0, 100]]);
  });

  it('takes a profile of your own', () => {
    const { dxf } = convert(doc, { profile: { ...clo, name: 'mine', decimals: 2, acadVersion: undefined } });
    expect(dxf).toContain(' 10\r\n100.00\r\n');
    expect(dxf).not.toContain('$ACADVER');
  });
});

describe('curves', () => {
  // A quarter circle of radius 100 from (100, 0) to (0, 100), and two straight edges.
  const K = 55.228475;
  const quarter = (scale: number) =>
    snapshot({
      vertices: [0, 0, 100, 0, 100, K, K, 100, 0, 100].map((v) => v * scale),
      boundary: {
        start: 0,
        closed: true,
        segments: [
          { type: 'lines', to: [1] },
          { type: 'cubic', c1: 2, c2: 3, to: 4 },
        ],
      },
    });
  const doc = document([{ name: 'A', sizes: { S: quarter(1), M: quarter(5) } }], { sizes: ['S', 'M'] });

  it('stay within the tolerance and get the same points in every size', () => {
    for (const tolerance of [0.05, 1]) {
      const { S, M } = roundTrip(doc, { tolerance }).pieces[0].sizes;
      expect(points(S, S.boundary)).toHaveLength(points(M, M.boundary).length);
      const arc = points(M, M.boundary).slice(1);
      for (const [i, [x, y]] of arc.slice(1).entries()) {
        const middle = Math.hypot((x + arc[i][0]) / 2, (y + arc[i][1]) / 2);
        expect(500 - middle).toBeLessThan(tolerance + 0.15); // the cubic itself is up to 0.14 off the circle
      }
    }
    expect(convert(doc, { tolerance: 1 }).dxf.length).toBeLessThan(convert(doc).dxf.length);
  });

  it('get curve points along them and turn points at the corners', () => {
    const s = roundTrip(doc).pieces[0].sizes.S;
    expect(s.turnPoints.map((i) => at(s, i))).toEqual([
      [0, 0],
      [100, 0],
      [0, 100],
    ] satisfies Pt[]);
    expect(s.curvePoints).toHaveLength(points(s, s.boundary).length - 3);
  });

  it('do not add points to documents without curves', () => {
    const s = roundTrip(document([piece('A')])).pieces[0].sizes.M;
    expect([s.turnPoints, s.curvePoints]).toEqual([[], []]);
  });

  it('are reported, and the tolerance must make sense', () => {
    expect(codes(convert(doc))).toEqual(['curves-flattened']);
    expect(() => convert(doc, { tolerance: 0 })).toThrow(RangeError);
  });
});

describe('what DXF cannot express', () => {
  it('is reported', () => {
    expect(codes(convert(fixture('minimal.opf.json')))).toEqual([
      'sewing-lost',
      'topstitching-lost',
      'classification-lost',
    ]);
    expect(codes(convert(document([piece('앞')])))).toEqual(['escaped-text']);
    expect(codes(convert(document([piece('Rücken')]), { profile: accumark }))).toEqual(['escaped-text']);
    expect(codes(convert(document([piece('A')])))).toEqual([]);
  });

  it('gives pieces that share a name their own', () => {
    const pieces = [piece('A', undefined, { id: '1' }), piece('A', undefined, { id: '2' }), piece('A'), piece('A-2')];
    const doc = document(pieces);
    expect(roundTrip(doc).pieces.map((p) => p.name)).toEqual(['A', '2', 'A-3', 'A-2']);
    expect(convert(doc).diagnostics).toMatchObject([{ code: 'renamed-piece' }, { code: 'renamed-piece' }]);
  });

  it('keeps block names unique', () => {
    const sizes = { M: snapshot() };
    const doc = document(
      [
        { name: 'A', sizes: { M: snapshot(), B_M: snapshot() } },
        { name: 'A_B', sizes },
      ],
      { sizes: ['M', 'B_M'] },
    );
    expect(roundTrip(doc).pieces.map((p) => [p.name, Object.keys(p.sizes)])).toEqual([
      ['A', ['B_M', 'M']],
      ['A_B', ['M']],
    ]);
    expect(convert(doc).dxf).toContain('\r\nA_B_M-2\r\n');
  });
});

describe('options', () => {
  it('converts only some sizes', () => {
    const doc = fixture('tee.opf.json');
    expect(convertDxf(convert(doc, { sizes: ['M', 'L'] }).dxf).document.sizes).toEqual(['M', 'L']);
    expect(codes(convert(doc, { sizes: ['L'] }))).toContain('base-size-left-out');
  });

  it('reports pieces that do not exist in the chosen sizes', () => {
    const doc = document([piece('A'), { name: 'B', sizes: { L: snapshot() } }], { sizes: ['M', 'L'] });
    expect(convert(doc, { sizes: ['M'] }).diagnostics).toMatchObject([{ code: 'piece-left-out', piece: 'B' }]);
  });

  it('leaves out the validation layers', () => {
    const doc = document([piece('A', full)]);
    expect(roundTrip(doc).pieces[0].sizes.M.qualityValidation).toBeDefined();
    const { dxf } = convert(doc, { validationLayers: false });
    expect(count(dxf, 'POLYLINE', 84)).toBe(0);
  });
});
