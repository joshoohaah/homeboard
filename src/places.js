import { fetchJson } from './http.js';

const API = 'https://geocoding-api.open-meteo.com/v1/search';
const MAX_RESULTS = 5;
const MAX_QUERY = 100;
const MAX_NAME = 100; // location.name's limit
// "Springfield, TN": the geocoder gives the state's name, not its code.
const US_STATES = {
  al: 'alabama', ak: 'alaska', az: 'arizona', ar: 'arkansas', ca: 'california', co: 'colorado', ct: 'connecticut',
  de: 'delaware', dc: 'district of columbia', fl: 'florida', ga: 'georgia', hi: 'hawaii', id: 'idaho', il: 'illinois',
  in: 'indiana', ia: 'iowa', ks: 'kansas', ky: 'kentucky', la: 'louisiana', me: 'maine', md: 'maryland',
  ma: 'massachusetts', mi: 'michigan', mn: 'minnesota', ms: 'mississippi', mo: 'missouri', mt: 'montana',
  ne: 'nebraska', nv: 'nevada', nh: 'new hampshire', nj: 'new jersey', nm: 'new mexico', ny: 'new york',
  nc: 'north carolina', nd: 'north dakota', oh: 'ohio', ok: 'oklahoma', or: 'oregon', pa: 'pennsylvania',
  ri: 'rhode island', sc: 'south carolina', sd: 'south dakota', tn: 'tennessee', tx: 'texas', ut: 'utah',
  vt: 'vermont', va: 'virginia', wa: 'washington', wv: 'west virginia', wi: 'wisconsin', wy: 'wyoming',
};

/** Whether a result is in the region the owner typed: a state code, or the start of a region or country name. */
function inRegion(r, qualifier) {
  if (!qualifier) return true;
  const region = r.admin1?.toLowerCase();
  if (r.country_code === 'US' && US_STATES[qualifier]) return region === US_STATES[qualifier];
  return [r.admin1, r.country, r.country_code].some((s) => s?.toLowerCase().startsWith(qualifier));
}

/**
 * Places matching what the owner typed, for the weather location (spec 007). The geocoder matches the town name
 * only, so "Springfield, IL" searches "Springfield" and puts places whose region or country matches "IL" first.
 * @returns {Promise<{ name: string, latitude: number, longitude: number }[]>}
 */
export async function searchPlaces(query) {
  const [town, ...rest] = String(query ?? '').slice(0, MAX_QUERY).split(',').map((s) => s.trim());
  if (!town) return [];
  const qualifier = rest.join(' ').toLowerCase();
  const { results = [] } = await fetchJson(`${API}?${new URLSearchParams({ name: town, count: 20, language: 'en', format: 'json' })}`);
  return results.filter((r) => Number.isFinite(r.latitude) && Number.isFinite(r.longitude))
    .toSorted((a, b) => Number(inRegion(b, qualifier)) - Number(inRegion(a, qualifier)))
    .slice(0, MAX_RESULTS)
    .map((r) => ({
      name: [r.name, r.admin1, r.country].filter(Boolean).join(', ').slice(0, MAX_NAME),
      latitude: Math.round(r.latitude * 1e4) / 1e4, longitude: Math.round(r.longitude * 1e4) / 1e4,
    }));
}
