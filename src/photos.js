import { readdir } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

const TYPES = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif', '.gif']);
const MAX_PX = 1200;

// Both folders are optional, so a missing one is just empty.
async function listFolder(dir) {
  try { return await readdir(dir, { recursive: true, withFileTypes: true }); } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

/** Any image, turned upright, at most MAX_PX each way, as JPEG without its metadata. */
export const resizeForBoard = (input) => sharp(input).rotate()
  .resize(MAX_PX, MAX_PX, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();

/** Photos from local folders, plus an optional remote source such as Immich (`ids`, `owns`, `render`). */
export class Photos {
  #byId = new Map();

  constructor(dirs, remote = null) {
    this.dirs = [dirs].flat().filter(Boolean);
    this.remote = remote;
  }

  /** IDs are hashes of known files, so a request can never name a path. */
  async scan() {
    const lists = await Promise.all(this.dirs.map(listFolder));
    const entries = lists.flat();
    this.#byId = new Map(entries
      .filter((e) => e.isFile() && !e.name.startsWith('.') && TYPES.has(extname(e.name).toLowerCase()))
      .map((e) => join(e.parentPath, e.name))
      .map((path) => [createHash('sha256').update(path).digest('hex').slice(0, 16), path]));
    return [...this.#byId.keys()];
  }
  ids() { return [...this.#byId.keys(), ...(this.remote?.ids() ?? [])]; }

  /** A photo for the board, or null if unknown. A remote source that cannot be reached throws. */
  async render(id) {
    if (this.remote?.owns(id)) return this.remote.render(id);
    const path = this.#byId.get(id);
    if (!path) return null;
    try {
      return await resizeForBoard(path);
    } catch (err) {
      console.warn(`photo ${path}: ${err.message}`);
      return null;
    }
  }
}
