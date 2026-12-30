// How a frame's time is cut into physics steps.
//
// Steps are as close to 1/120 s as a whole number per frame allows, and up to a tenth of a
// second is caught up in one frame. A frame used to be cut to 50 ms and always split in two,
// so below 20 fps the whole game ran in slow motion (at 10 fps you covered half the distance).
export const STEP = 1 / 120;
export const MAX_FRAME = 0.1;

/** Number of equal physics steps for a frame of `dt` seconds. */
export function substeps(dt) { return Math.max(1, Math.round(dt / STEP)); }
