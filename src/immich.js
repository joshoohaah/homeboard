// Immich API client (spec 006), written against Immich v3.3.5; v3.2 is the first with the search filter used here.
// Every Immich path lives in this file.

const TIMEOUT_MS = 8_000; // internal then public must both fit in the screen's 20-second photo request
const PAGE_SIZE = 1000; // the most Immich returns per page
const MAX_PEOPLE_PAGES = 10;
export const MAX_PHOTOS = 5000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s) => typeof s === 'string' && UUID.test(s);

const hostOf = (base) => new URL(base).host;
// Down or overloaded: worth trying the other address. Anything else is an answer.
const serverDown = (status) => status >= 500;
// A redirect usually means a login proxy in front of Immich; it is never followed, so the key never leaves for it.
const redirected = (status) => status >= 300 && status < 400;

export class ImmichClient {
  /** @param {{ url?: string, publicUrl?: string, key?: string, fetch?: typeof fetch, timeoutMs?: number }} options */
  constructor({ url = '', publicUrl = '', key = '', fetch = globalThis.fetch, timeoutMs = TIMEOUT_MS }) {
    this.bases = [url, publicUrl].filter(Boolean).map((u) => u.replace(/\/+$/, ''));
    Object.assign(this, { key, fetch, timeoutMs });
  }

  get configured() { return Boolean(this.bases.length && this.key); }

  /** Tries the internal address, then the public one when the first cannot be reached or fails on its side. */
  async request(path, init = {}) {
    if (!this.configured) throw new Error('Immich is not set up');
    let failure;
    for (const base of this.bases) {
      let res;
      try {
        res = await this.fetch(`${base}/api${path}`, {
          ...init, headers: { 'x-api-key': this.key, ...init.headers }, redirect: 'manual', signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (err) {
        failure = new Error(`Immich at ${hostOf(base)} could not be reached (${err.name === 'TimeoutError' ? 'timed out' : err.message})`);
        continue;
      }
      if (serverDown(res.status) || redirected(res.status)) {
        await res.body?.cancel();
        failure = new Error(redirected(res.status)
          ? `Immich at ${hostOf(base)} redirected elsewhere (a login page?); use an address that reaches Immich directly`
          : `HTTP ${res.status} from Immich at ${hostOf(base)}`);
        continue;
      }
      if (res.ok) return res;
      const hint = [401, 403].includes(res.status) ? ': check the API key and its permissions' : '';
      throw new Error(`HTTP ${res.status} from Immich at ${hostOf(base)}${hint}`);
    }
    throw failure;
  }

  async #json(path, init) {
    const res = await this.request(path, init);
    if (!res.headers.get('content-type')?.includes('json')) {
      await res.body?.cancel();
      throw new Error(`Immich at ${hostOf(res.url || this.bases[0])} did not answer like Immich (a login page?)`);
    }
    return res.json();
  }

  /** @returns {Promise<{ text: string, supported: boolean }>} e.g. "v3.3.5"; v3.2 is the oldest that works */
  async version() {
    const { major, minor, patch } = await this.#json('/server/version');
    return { text: `v${major}.${minor}.${patch}`, supported: major > 3 || (major === 3 && minor >= 2) };
  }

  /** @returns {Promise<{ id: string, name: string, count: number }[]>} owned and shared albums, by name */
  async albums() {
    const list = await this.#json('/albums');
    return list.filter((a) => isUuid(a.id))
      .map((a) => ({ id: a.id, name: String(a.albumName ?? ''), count: Number(a.assetCount) || 0 }))
      .toSorted((a, b) => a.name.localeCompare(b.name));
  }

  /** @returns {Promise<{ id: string, name: string }[]>} named, visible people, by name */
  async people() {
    const found = [];
    for (let page = 1; page <= MAX_PEOPLE_PAGES; page += 1) {
      const res = await this.#json(`/people?${new URLSearchParams({ page, size: PAGE_SIZE, withHidden: false })}`);
      found.push(...(res.people ?? []));
      if (!res.hasNextPage) break;
    }
    return found.filter((p) => isUuid(p.id) && p.name?.trim())
      .map((p) => ({ id: p.id, name: p.name.trim() }))
      .toSorted((a, b) => a.name.localeCompare(b.name));
  }

  /** Photos (newest first) in any of `ids` for one kind of filter, `albumIds` or `personIds`. */
  async #search(kind, ids, cap) {
    const items = [];
    const maxPages = Math.ceil(cap / PAGE_SIZE) + 1;
    let cursor;
    let pages = 0;
    do {
      const body = {
        filter: { [kind]: { any: ids }, type: { eq: 'IMAGE' }, visibility: { eq: 'timeline' } },
        orderBy: { field: 'fileCreatedAt', direction: 'desc' },
        size: Math.min(PAGE_SIZE, cap - items.length),
        ...(cursor && { cursor }),
      };
      const res = await this.#json('/search/metadata', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      });
      const page = res.assets?.items ?? [];
      items.push(...page);
      // An empty page ends it too, so a server that always offers more cannot keep the board asking.
      cursor = page.length ? res.assets?.nextCursor : null;
      pages += 1;
    } while (cursor && items.length < cap && pages < maxPages);
    return items;
  }

  /**
   * IDs of photos in the chosen albums or of the chosen people, each once, newest first, at most `cap`.
   * @returns {Promise<string[]>}
   */
  async photoIds({ albums = [], people = [] }, cap = MAX_PHOTOS) {
    const lists = await Promise.all([
      albums.length ? this.#search('albumIds', albums, cap) : [],
      people.length ? this.#search('personIds', people, cap) : [],
    ]);
    const byId = new Map(lists.flat().filter((a) => isUuid(a.id)).map((a) => [a.id, Date.parse(a.fileCreatedAt) || 0]));
    return [...byId].toSorted((a, b) => b[1] - a[1]).slice(0, cap).map(([id]) => id);
  }

  /** The preview-size image of one photo. */
  async preview(id) {
    if (!isUuid(id)) throw new Error('Not an Immich photo');
    return Buffer.from(await (await this.request(`/assets/${id}/thumbnail?size=preview`)).arrayBuffer());
  }
}
