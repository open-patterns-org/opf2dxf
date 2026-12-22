import type { Profile } from './profile.js';

/** Modelled on AAMA exports of Gerber AccuMark 10. */
export const accumark: Profile = {
  name: 'accumark',
  outline: 'fragments',
  direction: 'clockwise',
  lineEntities: true,
  millimetresOnly: false,
  encoding: 'ascii',
  decimals: 4,
  textHeight: 0.25,
  keys: {
    pieceName: 'Piece Name',
    size: 'SIZE',
    styleName: 'Style Name',
    creationDate: 'Creation Date',
    creationTime: 'Creation Time',
    author: 'Author',
    product: 'PRODUCT',
    version: 'VERSION',
    sampleSize: 'Sample Size',
    units: 'Units',
  },
};
