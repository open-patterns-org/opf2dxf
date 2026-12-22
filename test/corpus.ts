/**
 * Converts every DXF file in the folder DXF_CORPUS to OPF, back to DXF and to OPF again, and
 * expects the same pattern. For checking against real patterns that cannot be published; skipped
 * when it is not set.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { convertDxf } from '@open-patterns/dxf2opf';
import { describe, expect, it } from 'vitest';
import { profiles } from '../src/index.js';
import { convert, resolved } from './helpers.js';

const dir = process.env.DXF_CORPUS;
const files = dir ? readdirSync(dir).filter((f) => /\.dxf$/i.test(f)) : [];

describe.skipIf(!dir)('corpus', () => {
  it('has files', () => expect(files.length).toBeGreaterThan(0));

  describe.each(Object.values(profiles))('profile $name', (profile) => {
    it.each(files)('%s', (file) => {
      const { document } = convertDxf(readFileSync(join(dir!, file)));
      const { dxf, diagnostics } = convert(document, { profile });
      const back = convertDxf(dxf).document;
      const toMm = profile.millimetresOnly && document.asset.unit === 'inch';
      expect(diagnostics.map((d) => d.code)).toEqual(toMm ? ['unit-converted'] : []);
      expect({ ...back, pieces: back.pieces.map((p) => p.name) }).toEqual({
        ...document,
        asset: { ...document.asset, unit: toMm ? 'mm' : document.asset.unit },
        pieces: document.pieces.map((p) => p.name),
      });
      const clean = (doc: typeof document, scale = 1) =>
        doc.pieces.map((p) =>
          Object.entries(p.sizes).map(([size, s]) => [size, resolved(s, profile.decimals, profile.textHeight, scale)]),
        );
      // Compared as text: a failing deep comparison of this much data takes minutes to print.
      const [a, b] = [clean(back), clean(document, toMm ? 25.4 : 1)].map((x) => x.flat().map((y) => JSON.stringify(y)));
      expect(b.filter((x, i) => x !== a[i]).map((x) => x.slice(0, 80))).toEqual([]);
    });
  });
});
