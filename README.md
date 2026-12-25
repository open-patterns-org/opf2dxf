# opf2dxf

**Take open patterns back to pattern CAD.** opf2dxf converts [Open Pattern Format (OPF)](https://open-patterns.org/) documents to ASTM D6673 / AAMA-292 DXF, the pattern files that garment CAD systems import. It is the counterpart of [dxf2opf](https://github.com/open-patterns-org/dxf2opf).

[![OPF 0.5.0](https://img.shields.io/badge/OPF-0.5.0-1f7a8c)](https://open-patterns.org/spec/)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-555)](LICENSE)

```bash
npx @open-patterns/opf2dxf tee.opf.json -o tee.dxf
```

## Command line

| Option | |
| --- | --- |
| `-o, --output <file>` | Write to a file instead of standard output |
| `-p, --profile <name>` | CAD system to write for: `clo` (default) or `accumark` |
| `-s, --size <size>` | Convert only this size; repeat for several |
| `--tolerance <length>` | Largest distance between a curve and its polyline, in document units; default 0.05 mm |
| `--no-validation-layers` | Leave out the quality validation copies (layers 84 to 87) |
| `-q, --quiet` | Do not print warnings |

Use `-` to read from standard input. Messages go to standard error. The command checks the document with [`@open-patterns/opf`](https://www.npmjs.com/package/@open-patterns/opf) first and refuses an invalid one. It exits with 0 on success, 1 when the document cannot be converted and 2 for wrong usage.

## Library

```bash
npm install @open-patterns/opf2dxf
```

```ts
import { accumark, convertOpf } from '@open-patterns/opf2dxf';

const { dxf, diagnostics } = convertOpf(document, { profile: accumark });
await writeFile('tee.dxf', dxf);
```

`dxf` is a `Uint8Array`: write the bytes as they are, because CAD systems do not read UTF-8. The options are `profile`, `sizes`, `tolerance` and `validationLayers`. `convertOpf` uses nothing from Node. It expects a valid document: check one that you did not write yourself with `validate` from `@open-patterns/opf/validate`.

`diagnostics` lists what was lost or changed, each with a stable `code`. The codes are described in [`src/diagnostics.ts`](src/diagnostics.ts).

## What DXF can carry

| OPF | In the DXF |
| --- | --- |
| Pieces and sizes | One block per piece and size |
| Boundary, internal lines, cutouts, sew lines, references, grain and mirror line | Kept, on their ASTM layers |
| Turn and curve points, notches with type, drill holes | Kept |
| Annotations | Kept, on the layer of their `source` |
| Style, base size, units, authoring tool and date | Kept, as `Key: value` texts |
| Cubic curves | Polylines within the tolerance, with curve points along them. If the piece has no turn points, corners get them. Every size gets the same number of points, so that the grading still lines up |
| Piece ids | **Lost**, but dxf2opf gives each piece its name as id. References by id need to be mapped |
| Coordinates | Rounded to the decimals of the profile: 6 for `clo`, 4 for `accumark` |
| Pieces with the same name | Later ones are named by their `id`, because CAD systems tell pieces apart by name |
| Texts | In the encoding of the profile: Windows-1252 for `clo`, ASCII for `accumark`. Other characters are written as `\U+XXXX`, with a warning |
| Inches | `clo` converts them to millimetres at the same true size; `accumark` keeps them |
| Seams, topstitching, garments, classification | **Lost.** DXF has no place for them |

## Profiles

CAD systems write the same standard in different ways. A profile sets the style of the file: one closed outline or a fragment per edge, its direction, the spelling of the metadata, unit, encoding, decimals and header. It never changes layers or true size.

| Profile | Modelled on | Import tested |
| --- | --- | --- |
| `clo` | Exports of CLO 4 and CLO 2025 | In CLO 2025.2, through its API |
| `accumark` | AAMA exports of Gerber AccuMark 10 | Not in AccuMark yet, reports are welcome. CLO imports it too |

### Importing into CLO

CLO 2025.2 imports the sizes as one graded pattern, opens it in the base size and recognises the curves, corners, notches and grain lines. Good to know:

- Internal lines arrive as *base lines*, which do not fold or affect the simulation.
- CLO reads texts in the ANSI code page of Windows. Names with characters outside Windows-1252, such as Korean ones, show up as `\U+XXXX`. On a Windows with another code page, use ASCII names.
- Use the default profile. Inch files of other profiles come in 25.4 times too small unless the option *auto scale* is on.

### Your own profile

You can adapt a profile in code:

```ts
convertOpf(document, { profile: { ...clo, name: 'mine', decimals: 4 } });
```

To add a profile, put it in a file in [`src/profiles/`](src/profiles), list it in `src/profiles/index.ts` and import a converted file into the CAD system. The tests run for every listed profile.

## Versions

opf2dxf reads OPF 0.5.0 and 0.4.0 documents. Its major and minor version follow the OPF version: 0.5.x reads OPF 0.5. The patch number belongs to the package.

## Development

```bash
npm install
npm test          # builds, then runs the tests
```

The tests convert documents to DXF and back with dxf2opf. To run real patterns that cannot be published through DXF → OPF → DXF → OPF, point `DXF_CORPUS` to a folder of DXF files:

```bash
DXF_CORPUS=/path/to/patterns npm test
```

## License

[Apache 2.0](LICENSE). Copyright PixaScale GmbH.

opf2dxf is part of [Open Patterns](https://open-patterns.org/), with the [specification](https://github.com/open-patterns-org/open-pattern-format), [`@open-patterns/opf`](https://www.npmjs.com/package/@open-patterns/opf), [opf-cli](https://github.com/open-patterns-org/opf-cli), [dxf2opf](https://github.com/open-patterns-org/dxf2opf), [opf2svg](https://github.com/open-patterns-org/opf2svg) and [opf-react](https://github.com/open-patterns-org/opf-react).
