import { modKeyFor } from './logic';

/** The command key's name on this computer, for tooltips and the menu: "Ctrl", or "⌘" on a Mac. */
export const MOD = modKeyFor(typeof navigator === 'undefined' ? '' : (navigator.platform || navigator.userAgent));
