import { addProtocol } from "maplibre-gl";
import { PMTiles, Protocol } from "pmtiles";

/** The address by which the style asks for the downloaded map. */
export const WORLD_TILES = "pmtiles://world";

/**
 * Serves the whole downloaded map to MapLibre from memory, so that nothing more is asked of the
 * host. Refuses a file that is cut short: its header says where its last part ends.
 */
export async function serveWorld(file: ArrayBuffer) {
  const archive = new PMTiles({
    getKey: () => "world",
    getBytes: async (from, length) => ({ data: file.slice(from, from + length) }),
  });
  const { tileDataOffset, tileDataLength = 0 } = await archive.getHeader();
  if (tileDataOffset + tileDataLength > file.byteLength) throw new Error("The map is cut short.");
  const protocol = new Protocol();
  protocol.add(archive);
  addProtocol("pmtiles", protocol.tile);
}
