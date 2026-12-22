import type { Profile } from './profile.js';

/** Modelled on exports of CLO 4 and CLO 2025. */
export const clo: Profile = {
  name: 'clo',
  outline: 'closed',
  direction: 'keep',
  lineEntities: false,
  // CLO reads inches as millimetres unless the import option "auto scale" is on.
  millimetresOnly: true,
  // CLO reads the ANSI code page of Windows, which is 1252 in Western Europe and the Americas. It
  // decodes neither UTF-8 nor \U+XXXX.
  encoding: 'windows-1252',
  decimals: 6,
  acadVersion: 'AC1009',
  textHeight: 0.25,
  keys: {
    pieceName: 'PIECE NAME',
    size: 'SIZE',
    styleName: 'STYLE NAME',
    creationDate: 'CREATION DATE',
    creationTime: 'CREATION TIME',
    author: 'AUTHOR',
    product: 'PRODUCT',
    version: 'VERSION',
    sampleSize: 'SAMPLE SIZE',
    units: 'UNITS',
  },
};
