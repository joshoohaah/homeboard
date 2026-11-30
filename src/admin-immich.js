import { esc, hidden, locker, lockNote } from './admin-settings.js';

const DOCS = 'https://github.com/joshoohaah/homeboard/blob/main/docs/DEPLOY.md#photos-from-immich';
const PATHS = ['immich.url', 'immich.publicUrl', 'immich.albums', 'immich.people'];
const checked = (on) => (on ? ' checked' : '');

/** What Immich offers to pick from, or why it could not be asked. */
async function fetchChoices(client) {
  if (!client.configured) return null;
  try {
    const [version, albums, people] = await Promise.all([client.version(), client.albums(), client.people()]);
    return { version, albums, people };
  } catch (err) {
    return { error: err.message };
  }
}

function connectionForm(settings, immich, token, lk) {
  const keyNote = { compose: 'The API key is set in compose.', admin: 'An API key is saved.', null: 'No API key yet.' }[immich.keyFrom];
  const keyLock = immich.keyFrom === 'compose' ? ' disabled title="Set in compose by HOMEBOARD_IMMICH_API_KEY"' : '';
  return `<form method="post" action="/admin/save">${hidden({ token, section: 'immich' })}
<div class="grid">
<label>Address on your network<input type="url" name="url" value="${esc(settings.url)}" placeholder="http://immich-server:2283" autocomplete="off"${lk('immich.url')}></label>
<label>Public address (tried if the first fails)<input type="url" name="publicUrl" value="${esc(settings.publicUrl)}" placeholder="https://photos.example.com" autocomplete="off"${lk('immich.publicUrl')}></label>
<label>API key<input type="password" name="key" placeholder="${immich.key ? 'Leave empty to keep the current key' : 'From Immich: Account settings, API keys'}" autocomplete="off"${keyLock}></label>
</div>
<p><small>${keyNote} The key needs only these permissions: <code>album.read</code>, <code>asset.read</code>,
<code>asset.view</code>, <code>person.read</code>. <a href="${DOCS}" target="_blank" rel="noreferrer">How to set it up</a>.</small></p>
${immich.keyFrom === 'admin' ? '<label><input type="checkbox" name="clear"> Remove the saved key</label>' : ''}
<button name="action" value="immich">Save Immich connection</button></form>`;
}

function boxes(prefix, items, chosen, lock, label) {
  if (!items.length) return '<p><small>None in Immich.</small></p>';
  return `<div class="grid">${items.map((it) => `<label><input type="checkbox" name="${prefix}-${esc(it.id)}"${checked(chosen.includes(it.id))}${lock}> ${esc(label(it))}</label>`).join('')}</div>`;
}

function pickForm(settings, choices, token, lk) {
  return `<form method="post" action="/admin/save">${hidden({ token, section: 'immich' })}
<h3>Albums</h3>${boxes('album', choices.albums, settings.albums, lk('immich.albums'), (a) => `${a.name} (${a.count})`)}
<h3>People</h3>${boxes('person', choices.people, settings.people, lk('immich.people'), (p) => p.name)}
<button name="action" value="immich-pick">Save choices</button></form>`;
}

/** The admin page's Immich section (spec 006). */
export async function immichHtml({ settings, immich, token, compose }) {
  const lk = locker(compose);
  const choices = await fetchChoices(immich.client({ forAdmin: true }));
  const shown = immich.ids().length;
  let state = '<p>Set the address and an API key to choose albums and people.</p>';
  if (choices?.error) state = `<p>Immich could not be asked: ${esc(choices.error)}. The last list of photos is kept.</p>`;
  else if (choices && !choices.version.supported) state = `<p>Immich ${esc(choices.version.text)} is too old: update it to v3.2 or later.</p>`;
  else if (choices) state = `<p>Connected to Immich ${esc(choices.version.text)}. ${shown} photos from Immich on the board; the list refreshes every hour.</p>
${pickForm(settings, choices, token, lk)}`;
  return `<p><small>Photos from the chosen albums and people show with the board's other photos (newest 5000). They stream from
Immich and are not copied here.</small></p>
${lockNote(compose, PATHS)}${connectionForm(settings, immich, token, lk)}${state}`;
}
