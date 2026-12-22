/**
 * What the conversion changed or could not express. The codes are stable; the messages are for
 * people and may change.
 */
export type DiagnosticCode =
  /** DXF has no seams. */
  | 'sewing-lost'
  /** DXF has no topstitching. */
  | 'topstitching-lost'
  /** DXF has no garments and no classification. */
  | 'classification-lost'
  /** Curves became polylines, within the tolerance. */
  | 'curves-flattened'
  /** An inch document was converted to millimetres, at the same true size. */
  | 'unit-converted'
  /** A name that several pieces share would merge them; the later ones got another name. */
  | 'renamed-piece'
  /** Characters that the encoding of the profile lacks are written as `\U+XXXX`, which CLO shows as is. */
  | 'escaped-text'
  /** The piece exists in none of the chosen sizes. */
  | 'piece-left-out'
  /** The base size is not among the converted sizes. */
  | 'base-size-left-out';

export interface Diagnostic {
  /**
   * - `warning`: something was lost or renamed.
   * - `info`: something to know that loses nothing of substance.
   */
  severity: 'warning' | 'info';
  code: DiagnosticCode;
  message: string;
  /** Name of the piece in the document. */
  piece?: string;
}
