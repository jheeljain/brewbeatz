import { buildPalate } from './src/palate.js';

/**
 * One listener's taste. Pure: no I/O; the caller stores toJSON() and passes it back as `state`.
 * Bad or old state starts fresh. choose() throws only if `songs` has no usable song.
 * @param {{ state?: unknown, rng?: () => number }} [options]
 */
export const createPalate = ({ state, rng } = {}) => buildPalate({ state, rng });

/** The Mixer: targets + song profile + brew recipe -> { recipe, changes }. Pure. See src/mixer.js. */
export { CHANGE_KINDS, MIX_BOUNDS, mix } from './src/mixer.js';
