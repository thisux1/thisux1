// Reads the numbers out of the three card APIs (Cloudflare Workers) into source/cards.json,
// for render-profile.mjs --cards to draw. Runs hourly in .github/workflows/snapshot-cards.yml.
//
// The file is only written when every answer checks out. Any failure exits non-zero and leaves
// the last good numbers in place, so the workflow goes red instead of publishing a broken card.
import { writeFileSync } from 'node:fs';

const FILE = new URL('source/cards.json', import.meta.url);
const STATS = 'https://github-readme-stats.thisux1.workers.dev/api';
const STREAK = 'https://github-readme-streak-stats.thisux1.workers.dev/';
const GRAPH = 'https://github-readme-activity-graph.thisux1.workers.dev/graph';
const RETRY_DELAYS_MS = [2000, 5000, 10000];
const DAY_MS = 86_400_000;

const all = (text, pattern) => [...text.matchAll(pattern)].map((match) => match[1].trim());

function need(ok, what) {
  if (!ok) throw new Error(`does not check out: ${what}`);
}

const readers = {
  stats: [`${STATS}?username=thisux1&include_all_commits=true&count_private=true`, (svg) => {
    const [commits, pulls] = [/Total Commits[^:]*:\s*(\d+)/, /Total PRs\s*:\s*(\d+)/].map((pattern) => Number(svg.match(pattern)?.[1]));
    need(commits > 0 && pulls > 0, `commits ${commits}, pull requests ${pulls}`);
    return { commits, pulls };
  }],
  languages: [`${STATS}/top-langs/?username=thisux1&langs_count=6`, (svg) => {
    const names = all(svg, /data-testid="lang-name"[^>]*>([^<]+)</g);
    const shares = all(svg, />\s*([\d.]+)%\s*</g).map(Number);
    need(names.length >= 3 && names.length === shares.length && shares.every((n) => n > 0 && n <= 100), `languages ${names} ${shares}`);
    return { languages: names.map((name, i) => [name, shares[i]]) };
  }],
  streak: [`${STREAK}?user=thisux1&type=json`, (text) => {
    const { totalContributions: total, currentStreak: current, longestStreak: longest } = JSON.parse(text);
    need(total > 0 && longest?.length > 0 && Number.isInteger(current?.length), 'streak');
    return { total, current, longest };
  }],
  graph: [`${GRAPH}?username=thisux1`, (svg) => {
    const counts = all(svg, /class="ct-point"[^>]*ct:value="(\d+)"/g).map(Number);
    const labels = all(svg, /class="ct-label ct-horizontal[^>]*>([^<]*)</g).filter(Boolean).map(Number);
    need(counts.length >= 28 && labels.length === counts.length, `graph ${counts.length} ${labels.length}`);
    /* the graph names only the day of the month: the last one is the latest date with that number */
    let last = Date.now() + DAY_MS / 2;
    while (new Date(last).getUTCDate() !== labels.at(-1)) last -= DAY_MS;
    /* the last one is today, still being written: drawn, it would look like a fall every morning */
    return { until: new Date(last - DAY_MS).toISOString().slice(0, 10), days: counts.slice(0, -1) };
  }],
};

async function ask(name, [url, parse]) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
      const body = await response.text();
      need(response.ok, `status ${response.status}`);
      return parse(body);
    } catch (error) {
      console.error(`${name}, attempt ${attempt + 1}: ${error.message}`);
      if (attempt === RETRY_DELAYS_MS.length) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
    }
  }
}

const answers = await Promise.all(Object.entries(readers).map(([name, reader]) => ask(name, reader)));
const cards = Object.assign({}, ...answers);
writeFileSync(FILE, `${JSON.stringify(cards)}\n`);
console.log(`saved: ${cards.total} contributions, ${cards.current.length} days in a row, days up to ${cards.until}`);
