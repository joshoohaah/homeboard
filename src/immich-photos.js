import { readFile, writeFile, rename, rm, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { ImmichClient, isUuid } from './immich.js';
import { resizeForBoard } from './photos.js';

const MAX_KEY_LENGTH = 200;
const ADMIN_TIMEOUT_MS = 3_000; // the admin page waits for Immich's lists, so it must not wait long
// Never sent to Immich with a key: photo IDs the board shows are hashes, so the page cannot name an Immich asset.
const photoId = (assetId) => createHash('sha256').update(`immich:${assetId}`).digest('hex').slice(0, 16);

/** Photos streamed from Immich (spec 006): the API key, the current list, and previews on request. */
export class ImmichPhotos {
  #assets = new Map(); // photo ID -> Immich asset ID
  #adminKey = '';
  keyVersion = 0; // changes with the key, so the board fetches the list again

  /**
   * @param {{ dataDir: string, settings: () => { url: string, publicUrl: string, albums: string[], people: string[] },
   *   envKey?: string, fetch?: typeof fetch }} options `settings` reads the current `immich` settings
   */
  constructor({ dataDir, settings, envKey = '', fetch = globalThis.fetch }) {
    Object.assign(this, { file: join(dataDir, 'immich-key'), dataDir, settings, envKey: envKey.trim(), fetch });
  }

  /** Reads the key the admin page saved. Compose's key, when set, always wins. */
  async load() {
    try { this.#adminKey = (await readFile(this.file, 'utf8')).trim(); } catch (err) {
      if (err.code !== 'ENOENT') throw new Error(`${this.file} could not be read (${err.code})`);
    }
  }

  get key() { return this.envKey || this.#adminKey; }
  /** @returns {'compose' | 'admin' | null} */
  get keyFrom() { return this.envKey ? 'compose' : this.#adminKey ? 'admin' : null; }

  /** Throws unless `text` can be saved as the key; check before saving anything else with it. */
  checkKey(text) {
    if (this.envKey) throw new Error('The Immich API key is set in compose (HOMEBOARD_IMMICH_API_KEY)');
    const key = String(text ?? '').trim();
    if (key.length > MAX_KEY_LENGTH || /\s/.test(key)) throw new Error('That does not look like an Immich API key');
    return key;
  }

  /** Saves the key from the admin page; an empty one removes it. */
  async saveKey(text) {
    const key = this.checkKey(text);
    if (!key) await rm(this.file, { force: true });
    else {
      await mkdir(this.dataDir, { recursive: true });
      await writeFile(`${this.file}.tmp`, key, { mode: 0o600 });
      await rename(`${this.file}.tmp`, this.file);
    }
    this.#adminKey = key;
    this.keyVersion += 1;
  }

  client({ forAdmin = false } = {}) {
    const { url, publicUrl } = this.settings();
    return new ImmichClient({ url, publicUrl, key: this.key, fetch: this.fetch, ...(forAdmin && { timeoutMs: ADMIN_TIMEOUT_MS }) });
  }

  /** Whether the board should ask Immich for photos now. */
  wanted() {
    const { albums, people } = this.settings();
    return this.client().configured && (albums.length > 0 || people.length > 0);
  }

  /** What the list depends on: when it changes, the list is fetched again at once. */
  signature() {
    const { url, publicUrl, albums, people } = this.settings();
    return JSON.stringify([url, publicUrl, albums, people, this.keyVersion]);
  }

  /** The newest photos of the chosen albums and people. */
  fetchList() { return this.client().photoIds(this.settings()); }

  /** Uses a list from `fetchList` (or none); unknown IDs then answer 404. */
  use(assetIds) {
    this.#assets = new Map(assetIds.filter(isUuid).map((id) => [photoId(id), id]));
  }

  ids() { return [...this.#assets.keys()]; }
  owns(id) { return this.#assets.has(id); }

  /** The photo sized for the board, or null if unknown. Throws when Immich cannot be reached. */
  async render(id) {
    const assetId = this.#assets.get(id);
    if (!assetId) return null;
    return resizeForBoard(await this.client().preview(assetId));
  }
}
