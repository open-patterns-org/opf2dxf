import type { AnyOpfDocument, Contour, Notch, OpfDocument, Piece, SizeSnapshot } from '@open-patterns/opf';
import type { Diagnostic } from './diagnostics.js';
import { DxfWriter, type Pt } from './dxf-writer.js';
import { curveSteps, flatten, isCorner, pointAt, signedArea, type Path } from './geometry.js';
import { clo, type Profile } from './profiles/index.js';

export interface ConvertOptions {
  /** How to write the file, for the CAD system that will read it. Default: `clo`. */
  profile?: Profile;
  /** Sizes to convert. Default: all. */
  sizes?: string[];
  /** Largest distance between a curve and its polyline, in document units. Default: 0.05 mm. */
  tolerance?: number;
  /** Write the quality validation copies (layers 84 to 87) that the document has. Default: true. */
  validationLayers?: boolean;
}

export interface ConvertResult {
  /** The bytes of the DXF file. Its texts are in the encoding of the profile, not in UTF-8. */
  dxf: Uint8Array;
  /** What was lost or changed. */
  diagnostics: Diagnostic[];
}

/** The layers of ASTM D6673 / AAMA-292 (SPEC.md, Appendix B). */
const BOUNDARY = 1;
const ANNOTATIONS = 15;
const LINE_LAYERS = { grainLine: 7, mirrorLine: 6 } as const;
const CONTOUR_LAYERS = {
  gradeReferences: 5,
  internalLines: 8,
  stripeReferences: 9,
  plaidReferences: 10,
  internalCutouts: 11,
  sewLines: 14,
} as const;
const POINT_LAYERS = { turnPoints: 2, curvePoints: 3, drillHoles: 13 } as const;
const NOTCH_LAYERS: Record<Notch['type'], number> = { 'v-slit': 4, t: 80, castle: 81, check: 82, u: 83 };
const VALIDATION_LAYERS = { boundary: 84, internalLines: 85, internalCutouts: 86, sewLines: 87 } as const;
/** Layers of annotations, by their `source`. */
const SOURCE_LAYERS = new Map<string | undefined, number>([
  ['boundary', BOUNDARY],
  ...Object.entries({ ...LINE_LAYERS, ...CONTOUR_LAYERS, ...POINT_LAYERS }),
  ['notches', NOTCH_LAYERS['v-slit']],
  ['qualityValidation', VALIDATION_LAYERS.internalLines],
]);

const keysOf = <T extends object>(o: T): Array<keyof T & string> => Object.keys(o) as Array<keyof T & string>;

/**
 * Converts an OPF document to an ASTM D6673 / AAMA-292 DXF file.
 *
 * The document must be valid; check it with `validate` of `@open-patterns/opf` when you did not
 * write it yourself.
 */
export function convertOpf(document: AnyOpfDocument, options: ConvertOptions = {}): ConvertResult {
  const { profile = clo, validationLayers = true } = options;
  const source = document as OpfDocument; // 0.4 documents have the same fields, but fewer
  const convertUnit = profile.millimetresOnly && source.asset.unit === 'inch';
  const doc = convertUnit ? toMillimetres(source) : source;
  const { tolerance = source.asset.unit === 'mm' ? 0.05 : 0.002 } = options;
  if (!(Number.isFinite(tolerance) && tolerance > 0)) {
    throw new RangeError(`tolerance must be a positive number, not ${tolerance}`);
  }
  const sizes = doc.sizes.filter((s) => options.sizes?.includes(s) ?? true);
  const diagnostics: Diagnostic[] = [];
  if (convertUnit) {
    diagnostics.push({
      severity: 'info',
      code: 'unit-converted',
      message: `Inches became millimetres, which the profile "${profile.name}" needs`,
    });
  }
  const names = assignNames(doc.pieces, diagnostics);
  const dxf = new DxfWriter(profile.decimals, profile.encoding);
  const blocks: string[] = [];

  dxf.section('HEADER', () => {
    if (profile.acadVersion !== undefined) {
      dxf.group(9, '$ACADVER');
      dxf.group(1, profile.acadVersion);
    }
  });

  dxf.section('BLOCKS', () => {
    doc.pieces.forEach((piece, i) => {
      const paths = flattenPiece(piece, sizes, convertUnit ? tolerance * MM_PER_INCH : tolerance);
      if (paths.size === 0) {
        const message = 'The piece exists in none of the chosen sizes; left out';
        diagnostics.push({ severity: 'warning', code: 'piece-left-out', message, piece: piece.name });
        return;
      }
      const splits = profile.outline === 'fragments' ? splitPositions(piece, paths, doc.style.baseSize) : undefined;
      if ([...paths.values()].some((p) => p.curved)) {
        diagnostics.push({
          severity: 'info',
          code: 'curves-flattened',
          message: `Curves became polylines within ${tolerance} ${source.asset.unit}`,
          piece: piece.name,
        });
      }
      const reverse = needsReversal([...paths.values()], profile.direction);
      for (const [size, shape] of paths) {
        const block = unique(`${names[i]}_${size}`, blocks);
        blocks.push(block);
        dxf.block(block, () => {
          const at = middle(shape.boundary.points.map((p) => p.at));
          dxf.text(BOUNDARY, `${profile.keys.pieceName}: ${names[i]}`, at, profile.textHeight);
          dxf.text(BOUNDARY, `${profile.keys.size}: ${size}`, at, profile.textHeight);
          writeSnapshot(dxf, piece.sizes[size], shape, splits?.get(size), at, { profile, validationLayers, reverse });
        });
      }
    });
  });

  dxf.section('ENTITIES', () => {
    for (const block of blocks) dxf.insert(block);
    const { keys } = profile;
    const metadata: Array<[key: string, value: string]> = [
      [keys.styleName, doc.style.name],
      [keys.creationDate, doc.asset.creationDate],
      [keys.creationTime, doc.asset.creationTime],
      [keys.author, doc.asset.authoringVendor],
      [keys.product, doc.asset.authoringTool],
      [keys.version, doc.asset.authoringToolVersion],
      [keys.sampleSize, doc.style.baseSize],
      [keys.units, doc.asset.unit === 'mm' ? 'METRIC' : 'ENGLISH'],
    ];
    for (const [key, value] of metadata) {
      if (value !== '') dxf.text(BOUNDARY, `${key}: ${value}`, [0, 0], profile.textHeight);
    }
  });
  dxf.group(0, 'EOF');

  if (doc.sizes.includes(doc.style.baseSize) && !sizes.includes(doc.style.baseSize)) {
    diagnostics.push({
      severity: 'warning',
      code: 'base-size-left-out',
      message: `The file names "${doc.style.baseSize}" as its base size but does not contain it`,
    });
  }
  diagnostics.push(...losses(doc));
  if (dxf.escaped) {
    diagnostics.push({
      severity: 'warning',
      code: 'escaped-text',
      message: `Characters that ${profile.encoding} lacks are written as \\U+XXXX; the CAD system may show them like that`,
    });
  }
  return { dxf: dxf.toBytes(), diagnostics };
}

const MM_PER_INCH = 25.4;

/** The document in millimetres, as far as DXF carries it. */
function toMillimetres(doc: OpfDocument): OpfDocument {
  const mm = (v: number): number => v * MM_PER_INCH;
  const convert = (s: SizeSnapshot): SizeSnapshot => ({
    ...s,
    vertices: s.vertices.map(mm),
    annotations: s.annotations.map((a) => ({
      ...a,
      ...(a.position && { position: { x: mm(a.position.x), y: mm(a.position.y) } }),
      ...(a.height !== undefined && { height: mm(a.height) }),
    })),
  });
  return {
    ...doc,
    asset: { ...doc.asset, unit: 'mm' },
    pieces: doc.pieces.map((p) => ({
      ...p,
      sizes: Object.fromEntries(Object.entries(p.sizes).map(([size, s]) => [size, convert(s)])),
    })),
  };
}

function losses(doc: OpfDocument): Diagnostic[] {
  const lost: Array<[number, Diagnostic['code'], string]> = [
    [doc.sewing?.length ?? 0, 'sewing-lost', 'seams'],
    [doc.topstitching?.length ?? 0, 'topstitching-lost', 'topstitches'],
    [
      (doc.garments?.length ?? 0) + doc.pieces.filter((p) => p.classification).length,
      'classification-lost',
      'garments and classifications',
    ],
  ];
  return lost
    .filter(([count]) => count > 0)
    .map(([count, code, what]) => ({
      severity: 'warning',
      code,
      message: `DXF cannot express ${what}; ${count} left out`,
    }));
}

/** The first of `name`, `name-2`, `name-3`, … that is not taken. */
function unique(name: string, taken: string[]): string {
  let result = name;
  for (let n = 2; taken.includes(result); n++) result = `${name}-${n}`;
  return result;
}

/** CAD systems tell pieces apart by name, so each needs its own. Later ones use their id. */
function assignNames(pieces: Piece[], diagnostics: Diagnostic[]): string[] {
  const all = pieces.map((p) => p.name);
  const taken: string[] = [];
  return pieces.map((piece, i) => {
    let name = piece.name;
    if (all.indexOf(name) !== i) {
      name = unique(piece.id ?? piece.name, [...taken, ...all]);
      const message = `Several pieces have this name; one is now "${name}"`;
      diagnostics.push({ severity: 'warning', code: 'renamed-piece', message, piece: piece.name });
    }
    taken.push(name);
    return name;
  });
}

/** The flattened geometry of a snapshot. */
interface Shape {
  boundary: Path;
  contours: Record<keyof typeof CONTOUR_LAYERS, Path[]>;
  lines: Partial<Record<keyof typeof LINE_LAYERS, Path>>;
  validation: Partial<Record<keyof typeof VALIDATION_LAYERS, Path[]>>;
  /** The snapshot has cubic segments. */
  curved: boolean;
}

/**
 * Flattens all contours of a piece. A curve gets the same number of points in every size, so that
 * the sizes keep corresponding point by point.
 */
function flattenPiece(piece: Piece, sizes: string[], tolerance: number): Map<string, Shape> {
  const snapshots = Object.entries(piece.sizes);
  const steps = new Map<string, number[]>();
  const visit = <T>(s: SizeSnapshot, use: (key: string, contour: Contour) => T) => {
    const each = (property: string, contours: Contour[]): T[] => contours.map((c, i) => use(`${property}/${i}`, c));
    return {
      boundary: use('boundary', s.boundary),
      contours: Object.fromEntries(keysOf(CONTOUR_LAYERS).map((k) => [k, each(k, s[k])])),
      lines: Object.fromEntries(keysOf(LINE_LAYERS).flatMap((k) => (s[k] ? [[k, use(k, s[k])]] : []))),
      validation: Object.fromEntries(
        keysOf(VALIDATION_LAYERS).map((k) => [k, each(`validation/${k}`, s.qualityValidation?.[k] ?? [])]),
      ),
    };
  };
  for (const [, s] of snapshots) {
    visit(s, (key, contour) => {
      const known = steps.get(key) ?? [];
      const own = curveSteps(contour, s.vertices, tolerance);
      steps.set(
        key,
        Array.from({ length: Math.max(known.length, own.length) }, (_, i) => Math.max(known[i] ?? 0, own[i] ?? 0)),
      );
    });
  }
  return new Map(
    sizes
      .filter((size) => piece.sizes[size])
      .map((size) => {
        const s = piece.sizes[size];
        let curved = false;
        const shape = visit(s, (key, contour) => {
          curved ||= contour.segments.some((x) => x.type === 'cubic');
          return flatten(contour, s.vertices, steps.get(key)!);
        }) as Omit<Shape, 'curved'>;
        return [size, { ...shape, curved }];
      }),
  );
}

/**
 * Where to split the boundary of each size: at its turn points, else at its corners. Exports often
 * have turn points only in the base size, so sizes with as many points as that one split like it.
 */
function splitPositions(piece: Piece, shapes: Map<string, Shape>, baseSize: string): Map<string, Set<number>> {
  const own = (size: string): Set<number> => {
    const { boundary } = shapes.get(size)!;
    const { turnPoints, vertices } = piece.sizes[size];
    const turns = new Set(turnPoints.map((i) => String(pointAt(vertices, i))));
    const positions = boundary.points.map((_, i) => i);
    const atTurns = positions.filter((i) => turns.has(String(boundary.points[i].at)));
    return new Set(atTurns.length > 0 ? atTurns : positions.filter((i) => isCorner(boundary, i)));
  };
  const sizes = [...shapes.keys()];
  const reference = sizes.includes(baseSize)
    ? baseSize
    : (sizes.find((s) => piece.sizes[s].turnPoints.length) ?? sizes[0]);
  const count = (size: string): number => shapes.get(size)!.boundary.points.length;
  return new Map(sizes.map((s) => [s, own(count(s) === count(reference) ? reference : s)]));
}

function writeSnapshot(
  dxf: DxfWriter,
  snapshot: SizeSnapshot,
  shape: Shape,
  splits: Set<number> | undefined,
  textAt: Pt,
  { profile, validationLayers, reverse }: { profile: Profile; validationLayers: boolean; reverse: boolean },
): void {
  const writePath = (layer: number, path: Path): void => {
    const points = path.points.map((p) => p.at);
    if (points.length === 2 && !path.closed && (profile.lineEntities || layer === 6 || layer === 7)) {
      dxf.line(layer, points[0], points[1]);
      return;
    }
    // The closed flag needs an area and no repeated point; other closed contours repeat their start.
    const flag = path.closed && points.length > 2 && !dxf.same(points[0], points.at(-1)!);
    dxf.polyline(layer, path.closed && !flag ? [...points, points[0]] : points, flag);
  };

  writeBoundary(dxf, shape.boundary, splits, reverse, writePath);

  const points = { ...snapshotPoints(snapshot), ...(shape.curved && curveMarkers(snapshot, shape)) };
  for (const k of keysOf(POINT_LAYERS)) for (const p of points[k]) dxf.point(POINT_LAYERS[k], p);
  for (const n of snapshot.notches) dxf.point(NOTCH_LAYERS[n.type], pointAt(snapshot.vertices, n.vertex));

  for (const k of keysOf(LINE_LAYERS)) if (shape.lines[k]) writePath(LINE_LAYERS[k], shape.lines[k]);
  for (const k of keysOf(CONTOUR_LAYERS)) for (const p of shape.contours[k]) writePath(CONTOUR_LAYERS[k], p);
  if (validationLayers) {
    for (const k of keysOf(VALIDATION_LAYERS)) {
      for (const p of shape.validation[k] ?? []) writePath(VALIDATION_LAYERS[k], p);
    }
  }

  for (const { text, position, height, rotation, source } of snapshot.annotations) {
    const layer = SOURCE_LAYERS.get(source) ?? ANNOTATIONS;
    dxf.text(layer, text, position ? [position.x, position.y] : textAt, height ?? profile.textHeight, rotation);
  }
}

function writeBoundary(
  dxf: DxfWriter,
  boundary: Path,
  splits: Set<number> | undefined,
  reverse: boolean,
  writePath: (layer: number, path: Path) => void,
): void {
  let points = boundary.points.map((p, i) => ({ ...p, split: splits?.has(i) ?? false }));
  if (reverse) {
    points = [points[0], ...points.slice(1).reverse()];
  }
  if (!splits) {
    writePath(BOUNDARY, { points, closed: true });
    return;
  }
  // The first fragment starts at the start of the contour, so that readers find it again.
  const loop = [...points, points[0]].map((p) => p.at);
  let from = 0;
  for (let i = 1; i < loop.length; i++) {
    if (i === loop.length - 1 || points[i].split) {
      dxf.polyline(BOUNDARY, loop.slice(from, i + 1), false);
      from = i;
    }
  }
}

/**
 * Whether to reverse the boundaries of a piece to get the direction of a profile. All sizes get the
 * same answer, because the direction of one that broken grading made cross itself is meaningless.
 */
function needsReversal(shapes: Shape[], direction: Profile['direction']): boolean {
  if (direction === 'keep') return false;
  const area = shapes.reduce((sum, s) => sum + signedArea(s.boundary.points.map((p) => p.at)), 0);
  return area < 0 !== (direction === 'clockwise');
}

type Points = Record<keyof typeof POINT_LAYERS, Pt[]>;

function snapshotPoints(s: SizeSnapshot): Points {
  return Object.fromEntries(keysOf(POINT_LAYERS).map((k) => [k, s[k].map((i) => pointAt(s.vertices, i))])) as Points;
}

/**
 * CAD systems rebuild curves from turn and curve points. A document with real curves does not need
 * them, so they are added here: curve points along each curve and, when the snapshot has no turn
 * points of its own, turn points at the corners.
 */
function curveMarkers(snapshot: SizeSnapshot, shape: Shape): Pick<Points, 'turnPoints' | 'curvePoints'> {
  const { turnPoints, curvePoints } = snapshotPoints(snapshot);
  const findCorners = turnPoints.length === 0;
  const marked = new Set([...turnPoints, ...curvePoints].map(String));
  const add = (to: Pt[], at: Pt): void => {
    if (marked.has(String(at))) return;
    marked.add(String(at));
    to.push(at);
  };
  const { internalLines, internalCutouts, sewLines } = shape.contours;
  for (const path of [shape.boundary, ...internalLines, ...internalCutouts, ...sewLines]) {
    path.points.forEach(({ at, kind }, i) => {
      if (kind === 'inside') add(curvePoints, at);
      else if (findCorners && isCorner(path, i)) add(turnPoints, at);
      else if (kind === 'joint') add(curvePoints, at);
    });
  }
  return { turnPoints, curvePoints };
}

/** The middle of the bounding box. */
function middle(points: Pt[]): Pt {
  const mid = (values: number[]): number => (Math.min(...values) + Math.max(...values)) / 2;
  return [mid(points.map((p) => p[0])), mid(points.map((p) => p[1]))];
}
