#!/usr/bin/env node
/**
 * opf2dxf: convert an OPF document to an ASTM/AAMA DXF pattern.
 *
 *   opf2dxf pattern.opf.json [-o pattern.dxf] [--profile accumark] [--size M] [--tolerance 0.1]
 *
 * The DXF goes to standard output or a file; messages always go to standard error.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { validate } from '@open-patterns/opf/validate';
import { convertOpf, profiles, type AnyOpfDocument, type Diagnostic } from './index.js';

const usage = `Usage: opf2dxf <file.opf.json> [options]

Use - as the file to read from standard input.

Options:
  -o, --output <file>         Write the DXF to a file instead of standard output
  -p, --profile <name>        CAD system to write for: ${Object.keys(profiles).join(', ')} (default: ${Object.keys(profiles)[0]})
  -s, --size <size>           Convert only this size (repeatable)
      --tolerance <length>    Largest distance between a curve and its polyline (default: 0.05 mm)
      --no-validation-layers  Leave out the quality validation copies (layers 84 to 87)
  -q, --quiet                 Do not print warnings
  -h, --help                  Show this help
`;

class UsageError extends Error {}

function readArguments() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        output: { type: 'string', short: 'o' },
        profile: { type: 'string', short: 'p' },
        size: { type: 'string', short: 's', multiple: true },
        tolerance: { type: 'string' },
        'no-validation-layers': { type: 'boolean' },
        quiet: { type: 'boolean', short: 'q' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
}

/** One line per message, however many pieces it is about. */
function formatDiagnostics(diagnostics: Diagnostic[]): string {
  const lines = new Map<string, string[]>();
  for (const { severity, message, piece } of diagnostics) {
    const line = `${severity}: ${message}`;
    lines.set(line, [...(lines.get(line) ?? []), ...(piece === undefined ? [] : [piece])]);
  }
  return [...lines]
    .map(([line, pieces]) => {
      const more = pieces.length > 5 ? ` and ${pieces.length - 5} more` : '';
      return `${line}${pieces.length ? ` [${pieces.slice(0, 5).join('; ')}${more}]` : ''}\n`;
    })
    .join('');
}

function main(): number {
  const { values, positionals } = readArguments();
  if (values.help) {
    process.stdout.write(usage);
    return 0;
  }
  if (positionals.length !== 1) throw new UsageError('expected one OPF document');
  const profile = Object.values(profiles).find((p) => p.name === values.profile);
  if (values.profile !== undefined && !profile) {
    throw new UsageError(`unknown profile "${values.profile}"; available: ${Object.keys(profiles).join(', ')}`);
  }
  const tolerance = values.tolerance === undefined ? undefined : Number(values.tolerance);
  if (tolerance !== undefined && !(Number.isFinite(tolerance) && tolerance > 0)) {
    throw new UsageError('--tolerance must be a positive number');
  }

  const [file] = positionals;
  const document: unknown = JSON.parse(readFileSync(file === '-' ? 0 : file, 'utf8'));
  const { valid, errors } = validate(document);
  if (!valid) {
    for (const e of errors.slice(0, 20)) process.stderr.write(`error: ${e}\n`);
    process.stderr.write('error: not a valid OPF document; nothing was converted\n');
    return 1;
  }
  const doc = document as AnyOpfDocument;
  const unknown = (values.size ?? []).filter((s) => !doc.sizes.includes(s));
  if (unknown.length > 0) {
    throw new UsageError(`unknown size ${unknown.join(', ')}; available: ${doc.sizes.join(', ')}`);
  }

  const { dxf, diagnostics } = convertOpf(doc, {
    profile,
    sizes: values.size,
    tolerance,
    validationLayers: !values['no-validation-layers'],
  });
  if (!values.quiet) process.stderr.write(formatDiagnostics(diagnostics));
  if (values.output) writeFileSync(values.output, dxf);
  else process.stdout.write(dxf);
  return 0;
}

try {
  process.exitCode = main();
} catch (error) {
  process.stderr.write(`error: ${(error as Error).message}\n`);
  if (error instanceof UsageError) process.stderr.write(`\n${usage}`);
  process.exitCode = error instanceof UsageError ? 2 : 1;
}
