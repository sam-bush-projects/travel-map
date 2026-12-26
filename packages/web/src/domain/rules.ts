/** How long a replay lasts, whatever the journey's length. */
export const REPLAY_SECONDS = 60;
/** Ground this close to the travelled path is fully clear. */
export const CLEAR_KM = 15;
/** The clearing fades to dark at this distance. */
export const EDGE_KM = 25;
/** A landmark this close to the travelled path lights up. */
export const LANDMARK_KM = 15;
/** A longer leg than this is a jump, such as a flight: it clears nothing. */
export const JUMP_KM = 50;
/** Points this close to where a stay began are part of it. */
export const STAY_KM = 0.5;
/** A shorter stay than this is ordinary travel: only days with no travel are shortened. */
export const STAY_HOURS = 24;
/** A stay or a jump takes at most this long in the replay. */
export const STAY_SECONDS = 1;
