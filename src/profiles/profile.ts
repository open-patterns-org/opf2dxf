/**
 * How one CAD system writes pattern DXF. A profile changes the style of the file, never its
 * meaning: layers and true size are the same in every profile.
 */
export interface Profile {
  name: string;
  /** The boundary as one closed polyline, or as one open polyline per edge between corners. */
  outline: 'closed' | 'fragments';
  /** Direction of the boundary; `keep` leaves it as it is in the document. */
  direction: 'keep' | 'clockwise' | 'counterclockwise';
  /** Lines with two points as LINE instead of POLYLINE. Grain and mirror lines are always LINE. */
  lineEntities: boolean;
  /** Convert inch documents to millimetres, for systems that ignore the unit a file states. */
  millimetresOnly: boolean;
  /** Encoding of texts. Characters it does not have are written as `\U+XXXX`. */
  encoding: 'ascii' | 'windows-1252';
  /** Decimals of coordinates and lengths. */
  decimals: number;
  /** Value of `$ACADVER` in the file header; without it, the header is empty. */
  acadVersion?: string;
  /** Height of texts that have none in the document. */
  textHeight: number;
  /** How the keys of metadata texts are spelled. */
  keys: Record<
    | 'pieceName'
    | 'size'
    | 'styleName'
    | 'creationDate'
    | 'creationTime'
    | 'author'
    | 'product'
    | 'version'
    | 'sampleSize'
    | 'units',
    string
  >;
}
