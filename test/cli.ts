import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { convertDxf } from '@open-patterns/dxf2opf';
import { afterAll, describe, expect, it } from 'vitest';
import { document, piece } from './helpers.js';

// Runs the built command (npm test builds first).
const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const tee = fileURLToPath(new URL('./fixtures/tee.opf.json', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'opf2dxf-'));
afterAll(() => rmSync(dir, { recursive: true }));

const run = (args: string[], input?: string) =>
  spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', input, maxBuffer: 1e8 });

describe('opf2dxf command', () => {
  it('writes only the DXF to standard output and messages to standard error', () => {
    const { status, stdout, stderr } = run([tee, '--size', 'M', '-s', 'L']);
    expect(status).toBe(0);
    expect(convertDxf(stdout).document.sizes).toEqual(['M', 'L']);
    expect(stderr).toMatch(/^warning: DXF cannot express seams; 13 left out$/m);
  });

  it('writes to a file for a profile, quietly', () => {
    const output = join(dir, 'tee.dxf');
    expect(run([tee, '-o', output, '-p', 'accumark', '-q'])).toMatchObject({ status: 0, stdout: '', stderr: '' });
    expect(readFileSync(output, 'utf8')).toContain('Piece Name: FRONT');
  });

  it('refuses invalid documents', () => {
    const invalid = { ...document([piece('A')]), sizes: ['L'] };
    const { status, stdout, stderr } = run(['-'], JSON.stringify(invalid));
    expect([status, stdout]).toEqual([1, '']);
    expect(stderr).toContain('rule 4');
    expect(run(['-'], 'not json')).toMatchObject({ status: 1, stdout: '' });
  });

  it('explains wrong usage', () => {
    for (const args of [[], [tee, '-p', 'x'], [tee, '-p', 'toString'], [tee, '-s', 'XXL'], [tee, '--tolerance', '0']]) {
      const { status, stderr } = run(args);
      expect(status).toBe(2);
      expect(stderr).toContain('Usage:');
    }
  });
});
