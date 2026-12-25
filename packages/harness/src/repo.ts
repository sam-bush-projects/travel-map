import { resolve } from "node:path";

/** Absolute path of the repository root. */
export const repoRoot = resolve(import.meta.dirname, "../../..");
