import { accumark } from './accumark.js';
import { clo } from './clo.js';
import type { Profile } from './profile.js';

export { accumark, clo };
export type { Profile };

/** The built-in profiles by name. The first is the default. */
export const profiles: Readonly<Record<string, Profile>> = { clo, accumark };
