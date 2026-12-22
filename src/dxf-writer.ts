/** Writes text DXF: groups of a numeric code and a value, two lines each. */

export type Pt = readonly [x: number, y: number];

/**
 * The characters of the bytes 80 to 9F in Windows-1252; the bytes above are as in Unicode. Written
 * out because TextDecoder gets them wrong in Node 20 and 22.
 */
const BYTES_80_TO_9F = '€\x81‚ƒ„…†‡ˆ‰Š‹Œ\x8dŽ\x8f\x90‘’“”•–—˜™š›œ\x9džŸ';

/** The byte of every character that Windows-1252 has beyond ASCII. */
const WINDOWS_1252 = new Map(
  Array.from({ length: 128 }, (_, i) => [BYTES_80_TO_9F[i] ?? String.fromCharCode(i + 128), i + 128]),
);

export class DxfWriter {
  readonly #lines: string[] = [];
  readonly #decimals: number;
  readonly #extended: ReadonlyMap<string, number>;
  /** A text had characters that the encoding lacks. */
  escaped = false;

  constructor(decimals: number, encoding: 'ascii' | 'windows-1252') {
    this.#decimals = decimals;
    this.#extended = encoding === 'windows-1252' ? WINDOWS_1252 : new Map();
  }

  group(code: number, value: string | number): void {
    this.#lines.push(String(code).padStart(3), String(value));
  }

  section(name: string, content: () => void): void {
    this.group(0, 'SECTION');
    this.group(2, name);
    content();
    this.group(0, 'ENDSEC');
  }

  block(name: string, content: () => void): void {
    this.group(0, 'BLOCK');
    this.group(8, 0);
    this.group(2, this.#encodable(name));
    this.group(70, 64);
    this.#at([0, 0]);
    content();
    this.group(0, 'ENDBLK');
  }

  insert(block: string): void {
    this.#entity('INSERT', 1);
    this.group(2, this.#encodable(block));
    this.#at([0, 0]);
  }

  text(layer: number, text: string, at: Pt, height: number, rotation = 0): void {
    this.#entity('TEXT', layer);
    this.#at(at);
    this.group(40, this.#number(height));
    this.group(50, this.#number(rotation));
    this.group(1, this.#encodable(text));
    this.group(7, 'STANDARD');
  }

  point(layer: number, at: Pt): void {
    this.#entity('POINT', layer);
    this.#at(at);
  }

  line(layer: number, from: Pt, to: Pt): void {
    this.#entity('LINE', layer);
    this.#at(from);
    this.#at(to, 11);
  }

  polyline(layer: number, points: Pt[], closed: boolean): void {
    this.#entity('POLYLINE', layer);
    this.group(66, 1);
    this.group(70, closed ? 1 : 0);
    for (const p of points) {
      this.#entity('VERTEX', layer);
      this.#at(p);
    }
    this.#entity('SEQEND', layer);
  }

  /** True when two points are the same once they are written. */
  same(a: Pt, b: Pt): boolean {
    return this.#number(a[0]) === this.#number(b[0]) && this.#number(a[1]) === this.#number(b[1]);
  }

  toBytes(): Uint8Array {
    const text = this.#lines.join('\r\n') + '\r\n';
    // #encodable() has left only characters that are one byte.
    return Uint8Array.from({ length: text.length }, (_, i) => this.#extended.get(text[i]) ?? text.charCodeAt(i));
  }

  #entity(type: string, layer: number): void {
    this.group(0, type);
    this.group(8, layer);
  }

  #at([x, y]: Pt, codeX = 10): void {
    this.group(codeX, this.#number(x));
    this.group(codeX + 10, this.#number(y));
  }

  #number(v: number): string {
    const text = v.toFixed(this.#decimals);
    return Number(text) === 0 ? (0).toFixed(this.#decimals) : text; // no -0.0000
  }

  /** A value is one line, so line breaks and other control characters become spaces. */
  #encodable(text: string): string {
    const line = text.replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ');
    return line.replace(/[^\x20-\x7e]/g, (c) => {
      if (this.#extended.has(c) && c > '\x9f') return c;
      this.escaped = true;
      return `\\U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
    });
  }
}
