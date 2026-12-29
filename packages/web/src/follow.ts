import type { Map } from "maplibre-gl";
import type { View } from "./domain/camera.js";
import { REPLAY_SECONDS } from "./domain/rules.js";

const TOP = 64; // pixels clear of the link to the other region
const GAP = 16; // pixels at the sides, and above the credits

/** Keeps the map on the journey on screen, until the visitor moves the map themselves. */
export function follower(map: Map, second: () => number) {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const minZoom = map.getMinZoom(); // the region's own
  let view: ((second: number) => View) | undefined; // none until a journey is loaded
  let following = false;
  let padding = { top: 0, bottom: 0, left: 0, right: 0 };

  function update() {
    if (!view || !following) return;
    const to = map.cameraForBounds(view(still ? REPLAY_SECONDS : second()), { padding });
    if (to) map.jumpTo(to);
  }

  /** Makes room for the credits, and lets the map go far enough out for all the travel. */
  function fit(all: View) {
    const box = map.getContainer();
    const most = box.clientHeight / 4;
    const credits = box.querySelector<HTMLElement>(".maplibregl-ctrl-attrib")?.offsetHeight ?? 0;
    const [top, bottom] = [Math.min(most, TOP), Math.min(most, credits + GAP)];
    padding = { top, bottom, left: GAP, right: GAP };
    const zoom = map.cameraForBounds(all, { padding })?.zoom ?? minZoom;
    map.setMinZoom(Math.min(minZoom, zoom));
  }

  /** Goes back to the travel, with the room there is now. */
  function resume() {
    if (!view) return;
    following = true;
    map.stop(); // a drag may still be gliding
    fit(view(REPLAY_SECONDS));
    update();
  }

  map.on("movestart", (event) => {
    if (event.originalEvent) following = false;
  });
  // A jump in every frame swallows a wheel's zoom before the map can report it.
  map.getCanvasContainer().addEventListener("wheel", () => (following = false), {
    capture: true,
    passive: true,
  });
  // A view that the visitor chose stays as it is.
  map.on("resize", () => {
    if (following) resume();
  });

  return {
    /** Takes the views of another journey. */
    load(next: (second: number) => View) {
      view = next;
      resume();
    },
    resume,
    update,
  };
}
