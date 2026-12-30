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

// The pace of a visitor's own file: time goes to new ground, not to days.

/** Ground is new when no earlier path is within this part of the region's clearing distance. */
export const NEAR_PART = 2 / 3;
/** The last stretch of path, this many times that distance, doesn't count as earlier. */
export const RECENT_TIMES = 2.5;
/** A km of known ground takes this part of the time of a new one. */
export const KNOWN_PACE = 0.15;
/** A day with less new ground than this is routine, and is not shown. */
export const ROUTINE_KM = 8;
/** The hour, in the region's time zone, at which a day starts. */
export const DAY_START_HOUR = 4;
/** A shown day starts this far before its first new ground, and ends this far after its last. */
export const LEAD_KM = 15;
/** A trip ends where the next shown part begins further off than this, */
export const TRIP_KM = 5;
/** or more than this many hours later. */
export const TRIP_HOURS = 36;
/** A gap longer than a jump is a drive when it is no longer than this, */
export const DRIVE_KM = 150;
/** and its speed is between these. Any other such gap is a break. */
export const DRIVE_MIN_KMH = 25;
export const DRIVE_MAX_KMH = 170;
/** The path rests this long at the end of each trip, */
export const REST_SECONDS = 0.35;
/** but all rests together take at most this long. */
export const RESTS_SECONDS = 12;
/** Legs are judged in pieces no longer than this. */
export const STEP_KM = 2;

// The view that follows the travel.

/** The map's closest zoom. */
export const CLOSEST_ZOOM = 11;
/** The view eases over this many replay seconds, by looking that far ahead. */
export const VIEW_SECONDS = 3;
/** The times in a replay at which the box round the path is worked out. */
export const VIEW_STEPS = 1200;
/** Room round the path, in clearing distances. */
export const VIEW_MARGIN = 1.6;
/** The view is never narrower than this many clearing distances. */
export const VIEW_TIMES = 8;
/** The clearing distance is this part of the longer side of the travel's area, */
export const SPREAD_PART = 1 / 25;
/** and at least this, and at most the region's own. */
export const LEAST_CLEAR_KM = 1;
/** Points in a row further apart than this are in two areas, which the world's view visits in turn. */
export const AREA_KM = 300;
/** A view of the world map is held at least this many replay seconds, */
export const HOLD_SECONDS = 3;
/** a move from one view to the next takes this many, */
export const MOVE_SECONDS = 1;
/** and the view of all the travel is held this many at the end. */
export const END_SECONDS = 3;
/** On the world map, the drawn clearing is never narrower than this to each side, in pixels. */
export const LEAST_CLEAR_PX = 10;
