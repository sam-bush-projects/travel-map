/** How long a replay lasts, whatever the journey's length. */
export const REPLAY_SECONDS = 60;
/**
 * How far the path reaches, in km. Ground within `clear` of it is fully clear and fades to
 * dark at `edge`. A landmark within `landmark` lights up.
 */
export type Distances = { clear: number; edge: number; landmark: number };
export const UTAH_KM: Distances = { clear: 15, edge: 25, landmark: 15 };
/** Japan is far longer than Utah: Utah's distances would be a few pixels on a phone. */
export const JAPAN_KM: Distances = { clear: 40, edge: 65, landmark: 40 };
/** A longer leg than this is a jump, such as a flight: it clears nothing. */
export const JUMP_KM = 50;
/** Points this close to where a stay began are part of it. */
export const STAY_KM = 0.5;
/** A shorter stay than this is ordinary travel: only days with no travel are shortened. */
export const STAY_HOURS = 24;
/** A stay, a jump or a leg as long as a stay takes at most this long in the replay. */
export const STAY_SECONDS = 1;
/** A point is a GPS error when both its legs are faster than this, */
export const ERROR_KMH = 1000;
/** and the points on either side are no further apart than this. */
export const ERROR_KM = 50;
/** Thinning drops a point only if the path stays this close to it. */
export const THIN_KM = 0.5;
/** A visit this long gives its place an icon. */
export const STOP_HOURS = 3;
/** Places this close share one icon. */
export const STOP_KM = 1;
