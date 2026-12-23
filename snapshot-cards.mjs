// Fetch the live Cloudflare Worker card endpoints and freeze them as static
// SVGs under cards/. Runs hourly via .github/workflows/snapshot-cards.yml.
//
// Two-phase write: every card is downloaded and validated first; files are
// only written when ALL cards pass. Any failure leaves the previous cards
// untouched and exits non-zero, so the workflow goes red instead of
// committing an error card.
import { writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs';

const STATS = 'https://github-readme-stats.thisux1.workers.dev';
const STREAK = 'https://github-readme-streak-stats.thisux1.workers.dev';
const GRAPH = 'https://github-readme-activity-graph.thisux1.workers.dev';

const S = 'username=thisux1&show_icons=true&include_all_commits=true&count_private=true&hide=contribs&theme=editorial_tech&title_color=cbc6ba&bg_color=0000';
const L = 'username=thisux1&langs_count=6&theme=editorial_tech&title_color=cbc6ba&bg_color=0000';
const K = 'user=thisux1&theme=ember&background=0000';
const G = 'username=thisux1&bg_color=0000&color=cbc6ba&line=ff2a5f&point=ece9df&area=true&area_color=3d1420&hide_border=false&border_color=343039&custom_title=contribution%20graph';

const cards = {
  'stats-440': `${STATS}/api?${S}&card_width=440&chamfer=tl&quinas=tl&edge_accent=top%2Cleft`,
  'stats-350': `${STATS}/api?${S}&card_width=350&chamfer=tl%2Ctr&quinas=tl%2Ctr&edge_accent=top%2Cright%2Cbottom%2Cleft`,
  'langs-440': `${STATS}/api/top-langs/?${L}&card_width=440&chamfer=tr&quinas=tr&edge_accent=top%2Cright`,
  'langs-350': `${STATS}/api/top-langs/?${L}&card_width=350&chamfer=none&quinas=none&edge_accent=right%2Cleft`,
  'streak':    `${STREAK}/?${K}&chamfer=none&quinas=none&edge_accent=right%2Cleft`,
  'streak-350':`${STREAK}/?${K}&card_width=350&chamfer=br%2Cbl&quinas=br%2Cbl&edge_accent=top%2Cright%2Cbottom%2Cleft`,
  'graph':     `${GRAPH}/graph?${G}&width=880&chamfer=br%2Cbl&quinas=br%2Cbl&edge_accent=right%2Cbottom%2Cleft`,
  'graph-520': `${GRAPH}/graph?${G}&width=520&height=300&days=15&chamfer=tl%2Ctr%2Cbr%2Cbl&quinas=tl%2Ctr%2Cbr%2Cbl&edge_accent=top%2Cright%2Cbottom%2Cleft`,
};

const CACHE_FILE = 'cards/.snapshot-cache.json';
const RETRY_DELAYS_MS = [2000, 5000, 10000]; // 1 try + 3 retries
const MIN_SVG_BYTES = 3072; // error cards are ~630-802 bytes
const ERROR_TEXT = ['Something went wrong', 'No GitHub API tokens found', "Can't fetch"];

mkdirSync('cards', { recursive: true });

// Conditional-request cache: validators per URL, persisted across runs.
const cache = existsSync(CACHE_FILE)
  ? JSON.parse(readFileSync(CACHE_FILE, 'utf8'))
  : {};

const sleep = ms => new Promise(r => setTimeout(r, ms));

function isValidSvg(body) {
  return (
    typeof body === 'string' &&
    body.length > MIN_SVG_BYTES &&
    body.includes('<svg') &&
    body.includes('</svg>') &&
    !ERROR_TEXT.some(t => body.includes(t))
  );
}

// Accent-color + center the rank letter inside its progress ring.
function postProcess(svg) {
  return svg
    .replace(/(\.rank-text\s*{[^}]*?)fill:\s*#[0-9a-fA-F]+/i, '$1fill: #ff2a5f')
    .replace(/(<text\s+x=")-?[\d.]+"(\s+y=")-?[\d.]+"([^>]*level-rank-icon)/, '$1-10"$214.5"$3');
}

async function fetchCard(name, url) {
  const entry = cache[url] ?? {};
  const headers = {};
  if (entry.etag) headers['If-None-Match'] = entry.etag;
  if (entry.lastModified) headers['If-Modified-Since'] = entry.lastModified;

  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    try {
      const res = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(30000),
      });
      if (res.status === 304) {
        // Upstream says our copy is current: keep the file on disk and
        // validate what is already there.
        const file = `cards/${name}.svg`;
        if (!existsSync(file)) throw new Error(`304 but no local file for ${name}`);
        const local = readFileSync(file, 'utf8');
        if (!isValidSvg(local)) throw new Error(`304 but local ${name} is invalid`);
        return { name, url, svg: local, notModified: true };
      }
      const body = await res.text();
      if (res.ok && isValidSvg(body)) {
        return {
          name,
          url,
          svg: postProcess(body),
          notModified: false,
          etag: res.headers.get('etag') ?? undefined,
          lastModified: res.headers.get('last-modified') ?? undefined,
        };
      }
      console.log(`  ${name}: attempt ${attempt + 1} rejected (status ${res.status}, ${body.length}b)`);
    } catch (e) {
      console.log(`  ${name}: attempt ${attempt + 1} failed (${e.message})`);
    }
    if (attempt < RETRY_DELAYS_MS.length) await sleep(RETRY_DELAYS_MS[attempt]);
  }
  return null;
}

// ---- Phase 1: fetch + validate everything, write nothing. ----
const fetched = [];
const failed = [];
for (const [name, url] of Object.entries(cards)) {
  const result = await fetchCard(name, url);
  if (result && isValidSvg(result.svg)) fetched.push(result);
  else failed.push(name);
}

if (failed.length > 0) {
  console.error(`\nFAILED: ${failed.join(', ')} — no cards were written.`);
  process.exit(1);
}

// Fuse the two 440 cards into one seamless 880 pair (drawn as matching
// halves: stats chamfer=tl + langs chamfer=tr, outer accents only).
const inner = s => s.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
const byName = Object.fromEntries(fetched.map(c => [c.name, c.svg]));
const pair = `<svg xmlns="http://www.w3.org/2000/svg" width="880" height="205" viewBox="0 0 880 205" fill="none"><svg x="0" y="0" width="440" height="205" viewBox="0 0 440 205">${inner(byName['stats-440'])}</svg><svg x="440" y="0" width="440" height="205" viewBox="0 0 440 205">${inner(byName['langs-440'])}</svg></svg>`;
if (!isValidSvg(pair)) {
  console.error('\nFAILED: fused pair-880 did not validate — no cards were written.');
  process.exit(1);
}

// ---- Phase 2: everything passed, now write. ----
for (const c of fetched) {
  if (c.notModified) {
    console.log(`ok  cards/${c.name}.svg (${c.svg.length}b, not modified)`);
    continue;
  }
  writeFileSync(`cards/${c.name}.svg`, c.svg);
  console.log(`ok  cards/${c.name}.svg (${c.svg.length}b)`);
  const entry = {};
  if (c.etag) entry.etag = c.etag;
  if (c.lastModified) entry.lastModified = c.lastModified;
  if (Object.keys(entry).length > 0) cache[c.url] = entry;
  else delete cache[c.url];
}
writeFileSync('cards/pair-880.svg', pair);
console.log(`ok  cards/pair-880.svg (${pair.length}b)`);

// Persist validators (sorted keys keep the file diff-stable between runs).
const sortedCache = Object.fromEntries(Object.keys(cache).sort().map(k => [k, cache[k]]));
writeFileSync(CACHE_FILE, JSON.stringify(sortedCache, null, 2) + '\n');

console.log(`\n${fetched.length}/${Object.keys(cards).length} cards refreshed`);
