// Draws every image of the profile.
//
//   node render-profile.mjs           draw everything and stamp the versions in the readmes
//   node render-profile.mjs --check   fail if a file is not what this script draws
//   node render-profile.mjs --cards   only the cards, from source/cards.json (the workflow)
//
// Each piece comes in dark and light, wide and narrow, and the readme picks one with two
// <picture> elements, one per width, where art/none.svg stands in for the other. Two more
// do the same for readers who ask for less motion, who get the drawing at #static: browsers
// do not pass that preference on to an image. GitHub rewrites any source that mentions
// prefers-color-scheme when the account has a fixed theme and drops the rest of its media
// query, so theme can never share a source with width or motion.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';

const root = new URL('./', import.meta.url);
const read = (file, encoding) => readFileSync(new URL(file, root), encoding);
const type = JSON.parse(read('source/type.json', 'utf8'));
const plates = (id) => JSON.parse(read(`source/plates/${id}.json`, 'utf8'));

const THEMES = {
  dark: {
    ink: '#ece9df', soft: '#cbc6ba', quiet: '#aaa397', rule: '#343039', panel: '#15151a', crimson: '#ff2a5f', night: '#1a070e',
    flame: ['#8d1738', '#f0265a', '#ff7f9c', '#f3f0e8', '#ffb3c4'],
    /* light falling on the night; on paper the same light is ink */
    glow: [['#201d23', '#46404a', '#8f8880', '#cbc6ba', '#f3f0e8'], ['#2b0914', '#5e102a', '#a91b43', '#ee2857', '#ff86a3']],
    streak: ['#ffffff', '#ffd3dd', '#ff2a5f'],
    /* from the most used language to the least */
    shares: ['#ff2a5f', '#ece9df', '#ff86a3', '#aaa397', '#a91b43', '#6d6670'],
  },
  light: {
    ink: '#1b1c1f', soft: '#3e3b36', quiet: '#6b655c', rule: '#d9d5cc', panel: '#f6f3ec', crimson: '#db3b36', night: '#2a0a0a',
    flame: ['#a02a28', '#db3b36', '#f0958c', '#fdf1ed', '#f9cfc9'],
    glow: [['#e9e3d9', '#cbc2b4', '#978d81', '#4d4741', '#171615'], ['#f7dfdb', '#efb4ae', '#e47771', '#db3b36', '#8c1f20']],
    streak: ['#ffffff', '#ffffff', '#ffffff'],
    shares: ['#db3b36', '#1b1c1f', '#ec918b', '#8d857a', '#8c1f20', '#c3bbae'],
  },
};
const TAU = Math.PI * 2;

const clamp = (n, low = 0, high = 1) => Math.min(high, Math.max(low, n));
const smooth = (from, to, n) => {
  const t = clamp((n - from) / (to - from));
  return t * t * (3 - 2 * t);
};
const num = (n, digits = 1) => String(+n.toFixed(digits)).replace(/^(-?)0\./, '$1.');

function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The four-pointed star of the profile, `r` from its middle to a tip. */
const star4 = (r) => {
  const [a, b] = [num(r * 0.21, 2), num(r * 0.09, 2)];
  return `M0-${r}C${b}-${a} ${a}-${b} ${r} 0C${a} ${b} ${b} ${a} 0 ${r}C-${b} ${a}-${a} ${b}-${r} 0C-${a}-${b}-${b}-${a} 0-${r}Z`;
};

/* ---- type -------------------------------------------------------------- */

/** Where a word starts so that the ink of its first letter, not its side bearing, touches x. */
const flush = (key, x, size) => x - Math.min(...segments(key, 0, 0, size).map((l) => Math.min(l[0], l[2])));

/* At one pixel per pixel, font hinting drops the bar of the large "e". The titles go without
   it, and an outline this fine, in ems, holds their hairlines when the column shrinks. */
const TITLE = 'text{text-rendering:geometricPrecision}';
const hairline = (size, colour) => ` stroke="${colour}" stroke-width="${num(size * 0.004, 2)}"`;

/** Letters are placed one by one, so every renderer agrees on where they stand. */
function word(key, x, y, size, fill, letters = null) {
  const { letters: all } = type[key];
  const xs = all.map((l) => num(x + l.x * size)).join(' ');
  const text = all.map((l) => l.char).join('');
  if (!letters) return `<text class="${key}" x="${xs}" y="${y}" font-size="${num(size)}" fill="${fill}">${text}</text>`;
  return all.filter((l) => l.d).map((l) => `<text class="${key}" x="${num(x + l.x * size)}" y="${y}" font-size="${num(size)}" ${letters(l)}>${l.char}</text>`).join('');
}

const fontFace = (key) => `@font-face{font-family:${key};src:url(data:font/woff2;base64,${type[key].font})format('woff2')}.${key}{font-family:${key},Georgia,serif}`;

/** The outline of a word as line segments, to keep grains out of the letters. */
function segments(key, x, y, size) {
  const out = [];
  for (const { d } of type[key].letters) {
    if (!d) continue;
    let [px, py, sx, sy, command] = [0, 0, 0, 0, ''];
    const to = (nx, ny) => {
      out.push([x + px * size, y + py * size, x + nx * size, y + ny * size]);
      [px, py] = [nx, ny];
    };
    const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+/g);
    for (let i = 0; i < tokens.length; ) {
      if (/[a-zA-Z]/.test(tokens[i])) command = tokens[i++];
      const take = () => +tokens[i++];
      if (command === 'M') [px, py] = [sx, sy] = [take(), take()];
      else if (command === 'L') to(take(), take());
      else if (command === 'H') to(take(), py);
      else if (command === 'V') to(px, take());
      else if (command === 'Q') {
        const [ax, ay, cx, cy, ex, ey] = [px, py, take(), take(), take(), take()];
        for (let t = 0.25; t <= 1; t += 0.25) to((1 - t) ** 2 * ax + 2 * t * (1 - t) * cx + t * t * ex, (1 - t) ** 2 * ay + 2 * t * (1 - t) * cy + t * t * ey);
      } else if (command === 'Z') to(sx, sy);
      else throw new Error(`type.json: unexpected ${command}`);
    }
  }
  return out;
}

/* ---- the black hole ---------------------------------------------------- */

/** A star far behind the hole. Its light comes around both sides, so it is seen twice, and
    when it lines up the two images close into an Einstein ring (point lens equation). */
function lensedStar({ x: cx, y: cy, scale }, { slope, from, to, ink }) {
  const ring = 8.6 * scale;
  const steps = 28;
  const [travel, share, miss, face] = [(to - from) * ring, 93, 0.02 * ring, 0.045 * ring];
  const along = Math.hypot(1, slope);
  const keys = { near: '', far: '', arc: '' };
  const frame = (t) => {
    const s = from * ring + travel * t;
    const [bx, by] = [(s - slope * miss) / along, (s * slope + miss) / along];
    const [off, angle] = [Math.hypot(bx, by), Math.atan2(by, bx)];
    const [outer, inner] = [1, -1].map((side) => (off + side * Math.hypot(off, 2 * ring)) / 2);
    const shown = smooth(0, 0.12, t) * smooth(1, 0.88, t);
    const closing = smooth(0.5 * ring, 0.16 * ring, off);
    const place = (radius) => `translate(${num(cx + radius * Math.cos(angle))}px,${num(cy + radius * Math.sin(angle))}px)`;
    const width = (2 / Math.PI) * Math.asin(Math.min(1, face / off));
    return {
      near: `transform:${place(outer)};opacity:${num(shown * (1 - closing), 2)}`,
      far: `transform:${place(inner)} scale(${num(clamp(ring / (off + 0.4 * ring), 0, 1) * 0.7, 2)});opacity:${num(shown * smooth(1.5 * ring, 0.5 * ring, off) * (1 - closing), 2)}`,
      arc: `transform:rotate(${num(angle / (Math.PI / 180), 0)}deg);stroke-dasharray:${num(width, 3)} ${num(1 - width, 3)};stroke-dashoffset:${num(width / 2, 3)};opacity:${num(closing, 2)}`,
    };
  };
  for (let i = 0; i <= steps; i += 1) {
    /* closer together around the alignment, where everything happens */
    const u = (i / steps) * 2 - 1;
    const middle = -from / (to - from);
    const t = clamp(middle + (u < 0 ? middle : 1 - middle) * Math.sign(u) * Math.abs(u) ** 1.9);
    for (const [name, value] of Object.entries(frame(t))) keys[name] += `${num(t * share, 2)}%{${value}}`;
  }
  const glint = star4(1.9 * scale);
  const rest = frame(0.2);
  return {
    css: `.s{transform-origin:0 0}.o{transform-origin:${num(cx)}px ${num(cy)}px}@media (prefers-reduced-motion:no-preference){${Object.keys(keys).map((k) => `.${k}{animation:${k} 18s .3s linear infinite both}`).join('')}}${Object.entries(keys).map(([k, v]) => `@keyframes ${k}{${v}${num(share + 0.01, 2)}%,100%{opacity:0}}`).join('')}`,
    body: `<g fill="${ink}"><g class="s near" style="${rest.near}"><path class="star" d="${glint}"/></g><path class="s far" d="${glint}" opacity="0"/></g><circle class="o arc" cx="${num(cx)}" cy="${num(cy)}" r="${num(ring)}" pathLength="2" fill="none" stroke="${ink}" stroke-width="1.6" stroke-linecap="round" opacity="0"/>`,
  };
}

/* Seconds the innermost light takes to go round; the rest follow Kepler. */
const INNER = 5;

function hero(theme, narrow) {
  const { ink, crimson, glow, streak } = THEMES[theme];
  const size = narrow ? { width: 400, height: 232 } : { width: 846, height: 226 };
  const lines = narrow
    ? [['thiago', flush('thiago', 1, 92), 100, 92], ['araujo', flush('araujo', 1, 92), 194, 92]]
    : [['owner', flush('owner', 1, 106), 170, 106]];
  const place = narrow ? { x: 300, y: 108, scale: 5.4, roll: -20 } : { x: 683, y: 124, scale: 8.8, roll: -13 };
  /* on a phone there is no sky left beside the name to cross, so the star rests under the hole */
  const star = narrow
    ? { css: '', body: `<g transform="translate(352 196)"><path class="star" fill="${crimson}" d="${star4(20)}"/></g>` }
    : lensedStar(place, { ink: crimson, slope: 0.33, from: -2.3, to: 1.55 });
  const { unit: units, reach, down, tones, orbits, under: behind } = plates('hole');
  const em = lines[0][3];
  const rng = random(9);
  const step = place.scale / units;
  const streaks = [...behind.map((o) => [...o, 1]), ...orbits.map((o) => [...o, 0])].flatMap(([r, arcs, back]) => arcs.map((d) => {
    /* marks and gaps of one turn, which add up to the whole path */
    const marks = Array.from({ length: back ? 2 : 3 }, () => [0.05 + rng() * 0.13, 0.08 + rng() * 0.2]).flat();
    const sum = marks.reduce((a, b) => a + b, 0);
    const width = ((back ? 0.08 : 0.09 + r * 0.009) * (narrow ? 1.7 : 1.15) * units) / reach;
    return `<path pathLength="1" stroke-width="${num(width)}" stroke-dasharray="${marks.map((m) => num(m / sum, 3)).join(' ')}" style="--t:${num(INNER * (r / 6.3) ** 1.5, 1)}s" d="${d}"/>`;
  })).join('');
  const letters = (attributes) => lines.map(([k, x, y, s]) => word(k, x, y, s, ink, attributes(k)).replaceAll(`class="${k}" x`, 'x')).join('');
  let index = 0;
  const total = lines.reduce((n, [k]) => n + type[k].letters.length, 0);
  const inked = letters((k) => (l) => {
    index += 1;
    return `class="${k} l" ${l.char === '.' ? `fill="${crimson}" stroke="none" ` : ''}style="--d:${num(0.12 + (index / total) * 0.42, 2)}s"`;
  });
  const under = letters((k) => () => `class="${k}"`);
  return svg({
    ...size,
    title: 'Thiago Araújo',
    fonts: lines.map(([k]) => k),
    css: `${TITLE}
.k g{transform-origin:0 ${down * units}px}
.u{opacity:0}
@media (prefers-reduced-motion:no-preference){
.k g{animation:spin 1.5s var(--d) cubic-bezier(.16,1,.3,1) backwards}
.f path[style]{animation:flow var(--t) linear infinite}
.f{animation:lit 1.4s .5s both}
.sway{animation:sway 7s 1.2s ease-in-out infinite}
.ring{animation:draw 1.3s .35s cubic-bezier(.5,0,.2,1) backwards}
.u{animation:under .75s both}
.l{animation:register .7s var(--d) cubic-bezier(.2,.9,.3,1) backwards}
.star{animation:twinkle 3.6s ease-in-out infinite}}
@keyframes spin{from{opacity:0;transform:rotate(-34deg) scale(.8)}}
@keyframes flow{from{stroke-dashoffset:1}}
@keyframes lit{from{opacity:0}}
@keyframes sway{0%,100%{transform:none}25%{transform:rotate(-5deg)}75%{transform:rotate(5deg)}}
@keyframes draw{from{stroke-dashoffset:1}}
@keyframes under{0%,60%{opacity:1}}
@keyframes register{from{opacity:0;transform:translate(13px,-9px)}}
@keyframes twinkle{0%,100%{transform:none}50%{transform:rotate(45deg) scale(.72)}}${star.css}`,
    body: `<defs><linearGradient id="s" gradientUnits="userSpaceOnUse" x1="${Math.round((-17 * units) / reach)}" x2="${Math.round((15 * units) / reach)}" y1="0" y2="0"><stop stop-color="${streak[0]}" stop-opacity=".95"/><stop offset=".5" stop-color="${streak[1]}" stop-opacity=".6"/><stop offset="1" stop-color="${streak[2]}" stop-opacity=".5"/></linearGradient><linearGradient id="r" gradientTransform="rotate(-200 .5 .5)"><stop offset=".2" stop-color="${glow[0][3]}"/><stop offset=".75" stop-color="${glow[1][3]}"/></linearGradient><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="${size.width}" height="${size.height}"><path fill="#fff" d="M0 0H${size.width}V${size.height}H0Z"/><g fill="#000" stroke="#000" stroke-width="${narrow ? 8 : 10}" stroke-linejoin="round">${under}</g></mask></defs>`
      + `<g mask="url(#m)"><g transform="translate(${place.x} ${place.y}) rotate(${place.roll}) scale(${num(step, 5)})"><g class="sway"><circle class="ring" pathLength="1" stroke-dasharray="1 2" transform="rotate(200)" r="${num(5.2 * units)}" fill="none" stroke="url(#r)" stroke-width="${num(0.13 * units)}"/><g class="k" transform="translate(0 ${-down * units})">${[0, 1, 2, 3, 4].map((level) => `<g style="--d:${num(level * 0.12, 2)}s">${tones.filter((t) => t[1] === level).map(([kind, , d]) => `<path fill="${glow[kind][level]}" d="${d}"/>`).join('')}</g>`).join('')}</g><g class="f" transform="translate(0 ${-down * units})"><g transform="scale(${reach})" fill="none" stroke="url(#s)" stroke-linecap="round">${streaks}</g></g></g></g></g>`
      + `${star.body}<g class="u" fill="${crimson}">${under}</g><g fill="${ink}"${hairline(em, ink)}>${inked}</g>`,
  });
}

/* ---- parts of the cards ------------------------------------------------ */

const moving = (css) => `@media (prefers-reduced-motion:no-preference){${css}}`;

/** A rounded box whose corners bend in slowly, as on the site. */
function squircle(x, y, w, h, r) {
  const e = Math.min(r * 1.5, w / 2, h / 2);
  const c = e * 0.32;
  const [X, Y] = [x + w, y + h];
  const p = (...n) => n.map((v) => num(v, 2)).join(' ');
  return `M${p(x + e, y)}H${num(X - e, 2)}C${p(X - c, y, X, y + c, X, y + e)}V${num(Y - e, 2)}C${p(X, Y - c, X - c, Y, X - e, Y)}H${num(x + e, 2)}C${p(x + c, Y, x, Y - c, x, Y - e)}V${num(y + e, 2)}C${p(x, y + c, x + c, y, x + e, y)}Z`;
}

/** The edge of a card, with a light that never stops going round it. */
function card(theme, width, height, turn = 0) {
  const { rule, crimson, ink } = THEMES[theme];
  const d = squircle(1, 1, width - 2, height - 2, 22);
  /* shorter and shorter over each other, so it fades at both ends */
  const glint = (length, stroke, w, o) => `<path pathLength="100" stroke="${stroke}" stroke-width="${w}" stroke-opacity="${o}" stroke-dasharray="${length} ${100 - length}" style="--o:${num(length / 2 - turn)}px" stroke-dashoffset="${num(length / 2 - turn)}" d="${d}"/>`;
  return `<path d="${d}" fill="none" stroke="${rule}"/><g class="edge" fill="none" stroke-linecap="round">${[24, 20, 16, 12, 8].map((n) => glint(n, crimson, 1.5, 0.24)).join('')}${glint(4, crimson, 2, 0.8)}${glint(1.2, ink, 2, 0.8)}</g>`;
}
const CARD_CSS = `${moving('.edge path{animation:edge 8s linear infinite}')}@keyframes edge{from{stroke-dashoffset:var(--o)}to{stroke-dashoffset:calc(var(--o) - 100px)}}`;

const wide = (key, text, size) => [...text].reduce((sum, char) => {
  assert(char in type[key].wide, `${key} has no "${char}": add it in source/build.py`);
  return sum + type[key].wide[char];
}, 0) * size;
const grouped = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ',');
const label = (text, x, y, fill, more = '') => (wide('label', text, 1), `<text class="label" x="${num(x)}" y="${num(y)}" fill="${fill}"${more}>${text}</text>`);

let clips = 0;
/** A number whose digits roll to their place, each a little after the last. */
function counter(text, x, y, size, fill, delay) {
  let [at, body] = [x, ''];
  [...text].forEach((char, i) => {
    const w = wide('figures', char, size);
    const reel = /\d/.test(char) ? Array.from({ length: 4 }, (_, k) => (+char + 10 - k) % 10) : [char];
    body += `<g class="reel" style="--d:${num(delay + i * 0.09, 2)}s;--from:${num((reel.length - 1) * size)}px">${reel.map((d, k) => `<text class="figures" x="${num(at + w / 2)}" y="${num(y - k * size)}">${d}</text>`).join('')}</g>`;
    at += w;
  });
  const id = `n${(clips += 1)}`;
  return `<clipPath id="${id}"><path d="M${num(x - 6)} ${num(y - size * 0.8)}H${num(at + 6)}V${num(y + size * (text.includes(',') ? 0.24 : 0.05))}H${num(x - 6)}Z"/></clipPath><g clip-path="url(#${id})" font-size="${size}" fill="${fill}"${hairline(size, fill)}>${body}</g>`;
}
const COUNTER_CSS = `.figures{text-anchor:middle}${moving('.reel{animation:roll 1.5s var(--d) cubic-bezier(.16,1,.3,1) backwards}')}@keyframes roll{from{transform:translateY(var(--from))}}`;

/* ---- the flame --------------------------------------------------------- */

/** One tongue of fire at moment `t` of its loop, 0 to 1. The spine sways more the higher it
    goes, each height a little after the one below, which is what makes it curl; the width is
    round at the foot, widest at `belly` and hollows into a point. */
const spine = ({ x = 0, y = 0, h, lean, sway, phase = 0, curl }, t, u) => {
  const beat = (offset) => Math.sin(TAU * (t + phase + offset));
  return [x + lean * u ** 1.7 + sway * h * u ** 1.4 * beat(-curl * u), y - h * (1 + 0.05 * beat(0.2)) * u];
};
const girth = ({ w, belly, sharp }, u) => w * (u / belly) ** ((belly * sharp) / (1 - belly)) * ((1 - u) / (1 - belly)) ** sharp;

/** The point of a tongue at height `u`, `side` widths off its spine: -1 and 1 are its edges. */
function across(shape, t, u, side) {
  const [[ax, ay], [bx, by]] = [spine(shape, t, Math.max(0, u - 0.02)), spine(shape, t, Math.min(1, u + 0.02))];
  const reach = u > 0 && u < 1 ? (side * girth(shape, u)) / Math.hypot(bx - ax, by - ay) : 0;
  const [cx, cy] = spine(shape, t, u);
  return [cx - (by - ay) * reach, cy + (bx - ax) * reach];
}

/** Smooth from the second point to the one before the last; the outer two only set the slope. */
const smoothly = (points) => points.slice(1, -2).map((a, i) => {
  const [before, b, after] = [points[i], points[i + 2], points[i + 3]];
  return `C${[a[0] + (b[0] - before[0]) / 6, a[1] + (b[1] - before[1]) / 6, b[0] - (after[0] - a[0]) / 6, b[1] - (after[1] - a[1]) / 6, ...b].map((n) => num(n)).join(' ')}`;
}).join('');

function tongue(shape, t) {
  const steps = 9;
  const [left, right] = [-1, 1].map((side) => Array.from({ length: steps + 1 }, (_, i) => across(shape, t, (i / steps) ** 1.25, side)));
  const [foot, tip] = [left[0], left[steps]];
  /* the neighbour across keeps the foot round */
  return `M${foot.map((n) => num(n)).join(' ')}${smoothly([right[1], ...left, tip])}${smoothly([tip, ...right.reverse(), left[1]])}Z`;
}

/** A thread of light inside a tongue. */
function thread(shape, side, from, to, t) {
  const points = Array.from({ length: 5 }, (_, i) => across(shape, t, from + ((to - from) * i) / 4, side));
  return `M${points[0].map((n) => num(n)).join(' ')}${smoothly([points[0], ...points, points[4]])}`;
}

/** A small tongue behind, the body, the glow around the heart, and a heart wide enough for
    the number. */
const [BEHIND, BODY, GLOW, HEART] = [
  { x: 19, y: -4, h: 156, w: 42, lean: 20, sway: 0.13, phase: 0.55, belly: 0.32, sharp: 1.5, curl: 0.8 },
  { x: -3, h: 216, w: 68, lean: -10, sway: 0.115, belly: 0.26, sharp: 1.55, curl: 0.9 },
  { x: -2, y: -5, h: 152, w: 54, lean: -7, sway: 0.13, belly: 0.27, sharp: 1.6, curl: 0.75 },
  { x: -1, y: -9, h: 122, w: 46, lean: -5, sway: 0.12, belly: 0.31, sharp: 1.45, curl: 0.65 },
];
const THREADS = [[BODY, -0.86, 0.12, 0.62], [BODY, 0.88, 0.1, 0.5], [BODY, 0.45, 0.62, 0.9], [BEHIND, 0.7, 0.25, 0.75]];

/** CSS cannot bend a path in every browser and #static cannot stop SMIL, so the burning flame
    has a still twin that takes its place. */
function flame([behind, body, glow, heart, light]) {
  const steps = 10;
  const bend = (attributes, shape, draw) => {
    const frames = Array.from({ length: steps + 1 }, (_, k) => draw((k % steps) / steps));
    return [`<path ${attributes} d="${frames[0]}"`, `<animate attributeName="d" dur="${shape === BEHIND ? 2.6 : 3.1}s" repeatCount="indefinite" values="${frames.join(';')}"/>`];
  };
  const solid = (shape, fill) => bend(`fill="${fill}"`, shape, (t) => tongue(shape, t));
  const threads = (inside) => THREADS.flatMap(([shape, side, from, to], i) => (shape === inside ? [bend(`class="thread" pathLength="100" style="--p:${num(-i * 0.55)}s" stroke="${light}"`, shape, (t) => thread(shape, side, from, to, t))] : []));
  const parts = [solid(BEHIND, behind), ...threads(BEHIND), solid(BODY, body), ...threads(BODY), solid(GLOW, glow), solid(HEART, heart)];
  return {
    css: `.thread{fill:none;stroke-width:1.8;stroke-linecap:round;stroke-dasharray:34 26 14 200;stroke-dashoffset:-20}.still,svg:target .live{display:none}svg:target .still{display:inline}@media (prefers-reduced-motion:reduce){.live{display:none}.still{display:inline}}${moving('.thread{animation:thread 1.9s var(--p) linear infinite}')}@keyframes thread{from{stroke-dashoffset:76}to{stroke-dashoffset:-102}}`,
    body: `<g class="live">${parts.map(([path, animate]) => `${path}>${animate}</path>`).join('')}</g><g class="still">${parts.map(([path]) => `${path}/>`).join('')}</g>`,
  };
}

/* ---- numbers, streak and languages ------------------------------------- */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (iso) => `${MONTHS[+iso.slice(5, 7) - 1]} ${+iso.slice(8, 10)}`;

/** What each number counts, acted out: days filling a calendar, a commit going down the line,
    a branch that comes back. */
const COUNTS = {
  contributions: ({ rule, crimson }) => [0, 1, 2].flatMap((row) => [0, 1, 2].map((col) => `<rect x="${col * 10 - 14}" y="${row * 10 - 14}" width="8" height="8" rx="2.5" fill="${rule}"/><rect class="cell" style="--p:${num(-((row * 5 + col * 7) % 9) * 0.4)}s" x="${col * 10 - 14}" y="${row * 10 - 14}" width="8" height="8" rx="2.5" fill="${crimson}"${(row + col) % 2 ? ' opacity=".25"' : ''}/>`)).join(''),
  commits: ({ rule, crimson }) => `<path d="M-15 0H15" stroke="${rule}" stroke-width="4" stroke-linecap="round"/><path class="along" pathLength="100" d="M-15 0H15" stroke="${crimson}" stroke-width="4" stroke-linecap="round" fill="none" stroke-dasharray="18 200" stroke-dashoffset="-200"/><circle class="beat" r="7" fill="${crimson}"/>`,
  pulls: ({ rule, crimson }) => `<g fill="none" stroke="${rule}" stroke-width="4" stroke-linecap="round"><path d="M-9 -14V14"/><path d="M-9 -9C-9 -1 10 -7 10 0S-9 1 -9 9"/></g><path class="along" pathLength="100" d="M-9 -9C-9 -1 10 -7 10 0S-9 1 -9 9" stroke="${crimson}" stroke-width="4" stroke-linecap="round" fill="none" stroke-dasharray="26 200" stroke-dashoffset="-200"/><circle cx="-9" cy="-13" r="5" fill="${crimson}"/><circle class="beat" cx="-9" cy="13" r="5" fill="${crimson}"/>`,
};

function numbers(theme, narrow) {
  const t = THEMES[theme];
  const { ink, soft, quiet, crimson, shares, night } = t;
  const { total, commits, pulls, current, longest, languages: all } = JSON.parse(read('source/cards.json', 'utf8'));
  const languages = all.filter(([, share]) => share >= 0.5);
  /* a run that has only just begun says less than the best one */
  const best = current.length < Math.min(7, longest.length);
  const run = best ? longest : current;
  const size = narrow ? { width: 400, height: 748 } : { width: 846, height: 304 };

  const rows = [['contributions', total], ['commits', commits], ['pulls', pulls]].map(([id, n], i) => {
    const [x, y] = narrow ? [40, 392 + i * 58] : [44, 78 + i * 84];
    const em = narrow ? 40 : 46;
    const name = id === 'pulls' ? 'pull requests' : id;
    return `<g transform="translate(${x + 4} ${y - em * 0.33})">${COUNTS[id](t)}</g>${counter(grouped(n), x + 38, y, em, ink, 0.15 + i * 0.15)}`
      + (narrow ? label(name, 360, y - 3, quiet, ' text-anchor="end"') : label(name, x + 39, y + 25, quiet));
  }).join('');

  const fire = narrow ? { cx: 200, base: 246, s: 1 } : { cx: 423, base: 224, s: 0.9 };
  const burning = flame(t.flame);
  const digits = String(run.length);
  const em = (narrow ? 65 : 58) * (digits.length > 2 ? 0.78 : 1);
  const sparks = Array.from({ length: 7 }, (_, i) => `<circle class="spark" style="--x:${[14, -20, 30, -34, 8, -12, 24][i]}px;--t:${num(2.1 + (i % 3) * 0.5)}s;--p:${num(-i * 0.43, 2)}s" cx="${num(fire.cx + [-22, 26, -44, 38, 6, -10, 18][i])}" cy="${num(fire.base - 210 * fire.s * [0.72, 0.66, 0.5, 0.48, 0.95, 0.85, 0.8][i])}" r="${[2.4, 1.8, 2, 2.6, 2, 1.6, 2.2][i]}" fill="${i % 3 ? crimson : t.flame[3]}" opacity="0"/>`).join('');
  const heart = `<g class="fire" style="transform-origin:${fire.cx}px ${fire.base}px"><g transform="translate(${fire.cx} ${fire.base}) scale(${fire.s})">${burning.body}</g></g>${sparks}`
    + counter(digits, fire.cx - wide('figures', digits, em) / 2 - 2, fire.base - (narrow ? 27 : 24), em, night, 0.5)
    + label(best ? 'longest streak' : 'days in a row', fire.cx, fire.base + 32, soft, ' text-anchor="middle"')
    + label(best ? `${day(run.start)} to ${day(run.end)}` : `since ${day(run.start)}`, fire.cx, fire.base + 56, quiet, ' text-anchor="middle"');

  const [left, top, across] = narrow ? [40, 556, 320] : [576, 48, 228];
  const sum = languages.reduce((n, [, share]) => n + share, 0);
  let x = left;
  const gap = 3;
  const room = across - gap * (languages.length - 1);
  const bar = languages.map(([, share], i) => {
    const w = (share / sum) * room;
    const piece = `<rect x="${num(x)}" y="${top}" width="${num(w)}" height="12" rx="3" fill="${shares[i]}"/>`;
    x += w + gap;
    return piece;
  }).join('');
  const step = narrow ? 24 : 33;
  const names = languages.map(([name, share], i) => {
    const y = top + (narrow ? 38 : 45) + i * step;
    return `<g class="lang" style="--d:${num(0.5 + i * 0.08, 2)}s"><circle cx="${left + 5}" cy="${y - 6}" r="5" fill="${shares[i]}"/>${label(name, left + 20, y, ink)}${label(`${Math.round(share)}%`, left + across, y, quiet, ' text-anchor="end"')}</g>`;
  }).join('');

  return svg({
    ...size,
    title: `${grouped(total)} contributions, ${grouped(commits)} commits, ${grouped(pulls)} pull requests, ${run.length} days in a row; ${languages.map(([name, share]) => `${name} ${Math.round(share)}%`).join(', ')}`,
    fonts: ['figures', 'label'],
    css: `${TITLE}${CARD_CSS}${COUNTER_CSS}${burning.css}.label{font-size:${narrow ? 19 : 17}px;font-weight:500}.bar{transform-origin:${left}px 0}.beat,.spark{transform-box:fill-box;transform-origin:center}`
      + moving(`.bar{animation:grow 1.2s .3s cubic-bezier(.16,1,.3,1) backwards}.shine{animation:shine 3.6s 1.5s ease-in-out infinite backwards}.lang{animation:arrive .6s var(--d) cubic-bezier(.16,1,.3,1) backwards}.fire{animation:light 1s .1s cubic-bezier(.2,1.3,.4,1) backwards}.spark{animation:rise var(--t) var(--p) ease-out infinite}.cell{animation:fill 3.6s var(--p) ease-in-out infinite}.along{animation:along 2.4s linear infinite}.beat{animation:beat 2.4s linear infinite}`)
      + '@keyframes grow{from{transform:scaleX(0)}}@keyframes shine{from{transform:translateX(-90px)}60%,to{transform:translateX(330px)}}@keyframes arrive{from{opacity:0;transform:translateX(14px)}}@keyframes light{from{opacity:0;transform:scale(.3,.1)}}@keyframes rise{0%{opacity:0;transform:none}15%{opacity:1}100%{opacity:0;transform:translate(var(--x),-74px) scale(.3)}}@keyframes fill{0%,100%{opacity:.08}45%,60%{opacity:1}}@keyframes along{from{stroke-dashoffset:18}to{stroke-dashoffset:-110}}@keyframes beat{0%,40%,75%,100%{transform:none}55%{transform:scale(1.35)}}',
    body: `<defs><clipPath id="b"><path d="${squircle(left, top, across, 12, 3)}"/></clipPath><linearGradient id="w"><stop stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>`
      + `${card(theme, size.width, size.height, 8)}${rows}${heart}<g class="bar">${bar}<g clip-path="url(#b)"><rect class="shine" x="${left - 100}" y="${top}" width="90" height="12" fill="url(#w)"/></g></g>${names}`,
  });
}

/* ---- the last month ---------------------------------------------------- */

/** A curve through every point that never goes past one (Fritsch and Carlson). */
function curve(points) {
  const slope = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]));
  const m = points.map((_, i) => {
    if (i === 0) return slope[0];
    if (i === points.length - 1) return slope.at(-1);
    const [a, b] = [slope[i - 1], slope[i]];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return `M${points[0].map((n) => num(n)).join(' ')}${points.slice(1).map(([x, y], i) => {
    const [px, py] = points[i];
    const h = (x - px) / 3;
    return `C${[px + h, py + m[i] * h, x - h, y - m[i + 1] * h, x, y].map((n) => num(n)).join(' ')}`;
  }).join('')}`;
}

function activity(theme, narrow) {
  const { ink, quiet, rule, crimson } = THEMES[theme];
  const { days, until } = JSON.parse(read('source/cards.json', 'utf8'));
  const shown = narrow ? days.slice(-15) : days;
  const size = narrow ? { width: 400, height: 270 } : { width: 846, height: 246 };
  const [left, right, top, floor] = [narrow ? 30 : 40, size.width - (narrow ? 34 : 44), 62, size.height - 48];
  const most = Math.max(...shown);
  const at = (i) => left + (i / (shown.length - 1)) * (right - left);
  const points = shown.map((n, i) => [at(i), floor - (n / most) * (floor - top)]);
  const line = curve(points);
  const date = (i) => day(new Date(Date.parse(until) - (shown.length - 1 - i) * 86_400_000).toISOString());
  const marks = shown.map((_, i) => i).filter((i) => (shown.length - 1 - i) % 7 === 0);
  const peak = shown.indexOf(most);
  const [px, py] = points[peak];
  const [ex, ey] = points.at(-1);
  const near = peak > shown.length - 4 ? 'end' : peak < 3 ? 'start' : 'middle';
  return svg({
    ...size,
    title: `Contributions in the last ${shown.length} days, ${most} on the busiest one`,
    fonts: ['label'],
    css: `${CARD_CSS}.label{font-size:${narrow ? 18 : 16}px;font-weight:500}.ring{transform-box:fill-box;transform-origin:center}`
      + moving(`.line{animation:draw 2s .15s cubic-bezier(.5,0,.2,1) backwards}.area{animation:show 1.2s 1.1s backwards}.dot{animation:pop .5s var(--d) cubic-bezier(.2,1.6,.4,1) backwards}.run{animation:run 3.4s 2s linear infinite}.ring{animation:ring 1.9s 2s ease-out infinite}.veil{animation:breathe 3.4s 2s ease-in-out infinite}`)
      + '.dot{transform-box:fill-box;transform-origin:center}@keyframes draw{from{stroke-dashoffset:100}}@keyframes show{from{opacity:0}}@keyframes pop{from{transform:scale(0)}}@keyframes run{from{stroke-dashoffset:10}to{stroke-dashoffset:-104}}@keyframes ring{from{transform:none;opacity:.8}to{transform:scale(2.9);opacity:0}}@keyframes breathe{50%{opacity:.55}}',
    body: `<defs><linearGradient id="a" x2="0" y2="1"><stop stop-color="${crimson}" stop-opacity=".42"/><stop offset="1" stop-color="${crimson}" stop-opacity="0"/></linearGradient></defs>${card(theme, size.width, size.height, 62)}`
      + `<g stroke="${rule}">${marks.map((i) => `<path d="M${num(at(i))} ${top}V${floor}" stroke-dasharray="1 6" stroke-linecap="round" stroke-width="1.5"/>`).join('')}<path d="M${left} ${floor}H${right}"/></g>`
      + `<g class="area"><path class="veil" fill="url(#a)" d="${line}V${floor}H${num(left)}Z"/></g><path class="line" pathLength="100" stroke-dasharray="100" fill="none" stroke="${crimson}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" d="${line}"/>`
      + `<path class="run" pathLength="100" stroke-dasharray="6 200" stroke-dashoffset="-150" fill="none" stroke="${ink}" stroke-width="3" stroke-linecap="round" d="${line}"/>`
      + points.map(([x, y], i) => `<circle class="dot" style="--d:${num(0.3 + (i / shown.length) * 1.5, 2)}s" cx="${num(x)}" cy="${num(y)}" r="${narrow ? 3.6 : 3.2}" fill="${ink}"/>`).join('')
      + `<circle class="ring" cx="${num(ex)}" cy="${num(ey)}" r="6" fill="${crimson}" opacity=".5"/><circle cx="${num(ex)}" cy="${num(ey)}" r="6" fill="${crimson}"/>`
      + label(`last ${shown.length} days`, left, 34, quiet) + label(String(most), px + { start: 14, middle: 0, end: -24 }[near], near === 'middle' ? py - 14 : py + 5, ink, ` text-anchor="${near}"`)
      + marks.map((i) => label(date(i), at(i), floor + 28, quiet, ` text-anchor="${i === shown.length - 1 ? 'end' : i === 0 ? 'start' : 'middle'}"`)).join(''),
  });
}

/* ---- what they build with ---------------------------------------------- */

/** Three small machines at work, 96 by 72 around the middle. */
const MACHINES = {
  /* a page that puts itself together */
  product: ({ panel, rule, ink, soft, crimson }) => `<path d="${squircle(-46, -34, 92, 68, 10)}" fill="${panel}" stroke="${rule}" stroke-width="1.5"/><path d="M-46-18H46" stroke="${rule}" stroke-width="1.5"/>${[-36, -28, -20].map((x, i) => `<circle cx="${x}" cy="-26" r="2.4" fill="${i ? rule : crimson}"/>`).join('')}`
    + [[-38, -10, 22, 36, crimson, 0], [-10, -10, 48, 14, ink, 0.18], [-10, 10, 21, 16, soft, 0.36], [17, 10, 21, 16, crimson, 0.54]].map(([x, y, w, h, fill, d]) => `<rect class="block" style="--p:${d}s;transform-origin:${x}px ${y + h}px" x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${fill}"/>`).join(''),
  /* signals crossing a network */
  intelligence: ({ rule, ink, crimson }) => {
    const layers = [[[-40, -22], [-40, 0], [-40, 22]], [[-2, -31], [-2, -10], [-2, 10], [-2, 31]], [[38, -13], [38, 13]]];
    const links = [[0, 1], [1, 2]].flatMap(([a, b]) => layers[a].flatMap((p) => layers[b].map((q) => `M${p.join(' ')}L${q.join(' ')}`)));
    const paths = [[0, 1, 0], [1, 3, 1], [2, 0, 0], [0, 2, 1], [2, 2, 0]];
    return `<path d="${links.join('')}" stroke="${rule}" stroke-width="1.5" fill="none"/>`
      + paths.map(([a, b, c], i) => `<path class="signal" style="--p:${num(-i * 0.52, 2)}s" pathLength="100" fill="none" stroke="${crimson}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="20 300" stroke-dashoffset="${i ? -300 : -30}" d="M${layers[0][a].join(' ')}L${layers[1][b].join(' ')}L${layers[2][c].join(' ')}"/>`).join('')
      + layers.flatMap((layer, l) => layer.map(([x, y], i) => `<circle class="node" style="--p:${num(l * 0.5 + i * 0.37 - 2.6, 2)}s" cx="${x}" cy="${y}" r="${l === 2 ? 7 : 5.5}" fill="${l === 2 ? crimson : ink}"/>`)).join('');
  },
  /* a robot that looks around */
  machines: ({ panel, ink, soft, crimson, rule }) => `<g class="head"><path d="M0-24V-34" stroke="${soft}" stroke-width="4" stroke-linecap="round"/><circle class="node" style="--p:0s" cy="-37" r="5" fill="${crimson}"/><rect x="-44" y="-8" width="8" height="22" rx="4" fill="${soft}"/><rect x="36" y="-8" width="8" height="22" rx="4" fill="${soft}"/><path d="${squircle(-37, -24, 74, 58, 16)}" fill="${ink}"/><path d="${squircle(-28, -14, 56, 30, 11)}" fill="${panel}" stroke="${rule}"/><g class="gaze"><rect class="eye" x="-17" y="-8" width="11" height="17" rx="5.5" fill="${crimson}"/><rect class="eye" x="6" y="-8" width="11" height="17" rx="5.5" fill="${crimson}"/></g><path d="M-9 25H9" stroke="${panel}" stroke-width="4" stroke-linecap="round"/></g>`,
};
const MACHINES_CSS = `.eye,.node{transform-box:fill-box;transform-origin:center}.head{transform-origin:0 30px}${moving('.block{animation:build 3.8s var(--p) cubic-bezier(.3,0,.2,1) infinite}.signal{animation:signal 2.6s var(--p) linear infinite}.node{animation:node 2.6s var(--p) ease-in-out infinite}.eye{animation:blink 3.3s infinite}.gaze{animation:gaze 5s ease-in-out infinite}.head{animation:nod 5s ease-in-out infinite}.up{animation:up .8s var(--d) cubic-bezier(.16,1,.3,1) backwards}')}@keyframes build{0%{transform:scaleY(0);opacity:0}18%,86%{transform:none;opacity:1}97%,100%{transform:scaleY(0);opacity:0}}@keyframes signal{from{stroke-dashoffset:20}to{stroke-dashoffset:-104}}@keyframes node{0%,60%,100%{transform:none}30%{transform:scale(1.4)}}@keyframes blink{0%,40%,48%,100%{transform:none}44%{transform:scaleY(.1)}}@keyframes gaze{0%,12%,100%{transform:none}25%,45%{transform:translateX(7px)}60%,82%{transform:translateX(-7px)}}@keyframes nod{0%,12%,100%{transform:none}25%,45%{transform:rotate(4deg)}60%,82%{transform:rotate(-4deg)}}@keyframes up{from{opacity:0;transform:translateY(18px)}}`;

const SYSTEMS = [
  ['product', 'Products', ['React, Next.js, Tailwind', 'Node, Hono, Express', 'Postgres, Supabase, Prisma', 'Drizzle, Stripe, PagBank']],
  ['intelligence', 'Intelligence', ['Python, TensorFlow Lite', 'OCR, statistical models', 'pandas, data APIs', 'OpenAI, Ollama']],
  ['machines', 'Agents and machines', ['MCP, FastAPI', 'BullMQ, Redis, Docker', 'ESP32, ESP-NOW, BLE', 'MicroPython, GitHub Actions']],
];

function systems(theme, narrow) {
  const t = THEMES[theme];
  const size = narrow ? { width: 400, height: 548 } : { width: 846, height: 281 };
  const em = 27;
  const body = SYSTEMS.map(([id, name, lines], i) => {
    const [x, y] = narrow ? [134, 62 + i * 170] : [40 + [0, 262, 512][i], 146];
    const place = narrow ? [74, 100 + i * 170] : [x + 48, 74];
    wide('title', name, em);
    return `<g class="up" style="--d:${num(0.1 + i * 0.14, 2)}s"><g transform="translate(${place.join(' ')})${narrow ? ' scale(.96)' : ''}">${MACHINES[id](t)}</g><text class="title" x="${x}" y="${y}" font-size="${em}" fill="${t.ink}"${hairline(em, t.ink)}>${name}</text>${lines.map((text, k) => label(text, x, y + 30 + k * 25, t.quiet)).join('')}</g>`;
  }).join('');
  return svg({
    ...size,
    title: SYSTEMS.map(([, name, lines]) => `${name}: ${lines.join(', ')}`).join('; '),
    fonts: ['title', 'label'],
    css: `${TITLE}${CARD_CSS}${MACHINES_CSS}.label{font-size:17px;font-weight:500}`,
    body: card(theme, size.width, size.height, 34) + body,
  });
}

/* ---- who they are and what they are up to ------------------------------- */

const INFO = {
  en: [
    ['whoami', [
      ['based', 'São Paulo, Brazil'],
      ['study', 'Computer Engineering'],
      ['outside', 'physics, cosmology, music'],
    ]],
    ['building', [
      ['realiza.vc', 'mentoring platform'],
      ['forseti', 'cross-checking orders'],
      ['thisux.tech', 'always changing'],
    ]],
  ],
  pt: [
    ['quem sou', [
      ['base', 'São Paulo, Brasil'],
      ['estudo', 'Engenharia da Computação'],
      ['fora', 'física, cosmologia, música'],
    ]],
    ['construindo', [
      ['realiza.vc', 'plataforma de mentoria'],
      ['forseti', 'conferência de pedidos'],
      ['thisux.tech', 'sempre mudando'],
    ]],
  ],
};

/** A double helix turning on itself: each bead goes round its axis, so from the side it
    swings, and grows as it comes to the front. Drawn upright, `beads` to a strand. */
function helix({ ink, crimson, rule }, beads, pitch, reach) {
  const [turn, steps, lap] = [15, 24, 7];
  const at = (angle, scale) => `translate(${num(reach * Math.sin(angle))}px) scale(${num(scale, 2)})`;
  const pose = (angle) => `${at(angle, 0.78 + 0.34 * Math.cos(angle))};opacity:${num(0.68 + 0.32 * Math.cos(angle), 2)}`;
  const cycle = (draw) => Array.from({ length: steps + 1 }, (_, i) => `${num((i / steps) * 100, 2)}%{transform:${draw((i / steps) * TAU)}}`).join('');
  const body = Array.from({ length: beads }, (_, i) => {
    const part = (i / turn) % 1;
    const place = (offset) => `--p:${num(-lap * ((part + offset) % 1), 2)}s;transform:${pose(TAU * (part + offset))}`;
    const rung = i % 2 ? '' : `<path class="rung" style="--p:${num(-lap * part, 2)}s;transform:scaleX(${num(Math.sin(TAU * part), 2)})" d="M${-reach} 0H${reach}" stroke="${rule}" stroke-width="2"/>`;
    return `<g transform="translate(0 ${num((i - (beads - 1) / 2) * pitch)})"><g class="grow" style="--d:${num(0.2 + i * 0.03, 2)}s">${rung}<circle class="bead" r="3.6" fill="${ink}" style="${place(0)}"/><circle class="bead" r="3.6" fill="${crimson}" style="${place(0.5)}"/></g></g>`;
  }).join('');
  return {
    css: moving(`.bead{animation:bead ${lap}s var(--p) linear infinite}.rung{animation:rung ${lap}s var(--p) linear infinite}.grow{animation:pair .7s var(--d) cubic-bezier(.16,1,.3,1) backwards}`)
      + `@keyframes bead{${cycle(pose)}}@keyframes rung{${cycle((angle) => `scaleX(${num(Math.sin(angle), 3)})`)}}@keyframes pair{from{opacity:0;transform:scaleX(0)}}`,
    body,
  };
}

function info(lang, theme, narrow) {
  const t = THEMES[theme];
  const step = narrow ? 34 : 35;
  const [left, across] = narrow ? [36, 328] : [44, 334];
  const [top, between] = [50, 108];
  const last = top + 46 + 2 * step;
  const size = narrow ? { width: 400, height: 2 * last + between - 4 } : { width: 846, height: last + 40 };
  const quietly = (text, x, y) => (wide('mono', text, 1), `<text class="mono" x="${num(x)}" y="${num(y)}" fill="${t.quiet}">${text}</text>`);
  let order = 0;
  const say = (body) => `<g class="say" style="--d:${num(0.15 + (order += 1) * 0.09, 2)}s">${body}</g>`;
  const drawn = INFO[lang].map(([title, rows], p) => {
    const x = narrow ? left : [left, 846 - left - across + 14][p];
    const y = top + (narrow && p ? last + between - top - 6 : 0);
    const keys = p ? 126 : 92;
    return say(`<text class="mono" x="${x}" y="${y}" fill="${t.quiet}">thiago <tspan fill="${t.crimson}">/</tspan> <tspan fill="${t.soft}">${title}</tspan></text>`)
      + rows.map(([key, text], i) => {
        assert(wide('label', text, 17) <= across - keys, `"${text}" does not fit`);
        return say(quietly(key, x, y + 46 + i * step) + label(text, x + keys, y + 46 + i * step, t.ink));
      }).join('');
  }).join('');
  const strand = narrow ? helix(t, 31, 10.6, 13) : helix(t, Math.round((size.height - 62) / 10.6), 10.6, 16);
  const place = narrow ? `translate(200 ${num(last + between / 2 - 6.5)}) rotate(90)` : `translate(423 ${num(size.height / 2)})`;
  return svg({
    ...size,
    title: INFO[lang].map(([title, rows]) => `${title}: ${rows.map((r) => r.join(', ')).join('; ')}`).join('. '),
    fonts: ['mono', 'label'],
    css: `${CARD_CSS}${strand.css}.label{font-size:17px;font-weight:500}.mono{font-size:15px}`
      + `${moving('.say{animation:say .7s var(--d) cubic-bezier(.16,1,.3,1) backwards}')}@keyframes say{from{opacity:0;transform:translateY(10px)}}`,
    body: `${card(theme, size.width, size.height, 46)}<g transform="${place}">${strand.body}</g>${drawn}`,
  });
}

/* ---- where to find them ------------------------------------------------- */

/** One tile per link, 64 wide so that four fit side by side on the narrowest phone. */
const LINKS = {
  /* the star of the profile, with a moon */
  site: ['Site', ({ ink, crimson, rule }) => `<circle r="15" fill="none" stroke="${rule}" stroke-width="2"/><g class="orbit"><circle cx="15" r="3" fill="${ink}"/></g><g transform="scale(.62)"><path class="twinkle" d="${star4(16)}" fill="${crimson}"/></g>`],
  linkedin: ['LinkedIn', ({ ink, crimson }) => `<circle class="hop" cx="-10" cy="-11" r="3.6" fill="${crimson}"/><g fill="none" stroke="${ink}" stroke-width="6"><path class="trace" pathLength="1" stroke-dasharray="1" d="M-10-4V14"/><path class="trace" pathLength="1" stroke-dasharray="1" d="M1 14V-4M1 6C1-5 14-5 14 6V14"/></g>`],
  /* the letter looks out and goes back in */
  email: ['Email', ({ ink, crimson, panel }) => `<clipPath id="e"><path d="M-20-24H20V4H-20Z"/></clipPath><path d="M-17-5L0-17L17-5V14H-17Z" fill="${ink}"/><g clip-path="url(#e)"><g class="peek"><rect x="-12" y="-11" width="24" height="24" rx="2" fill="${crimson}"/><path d="M-7-5H7M-7 0H3" stroke="${panel}" stroke-width="2"/></g></g><path d="M-17-4L0 7L17-4V12A2 2 0 0 1 15 14H-15A2 2 0 0 1-17 12Z" fill="${ink}"/><path d="M-16 13L-3 5M16 13L3 5" stroke="${panel}" stroke-width="1.6"/>`],
  /* the page fills itself in */
  cv: ['CV', ({ ink, crimson, panel }) => `<path d="M-12-17H5L13-9V15A2 2 0 0 1 11 17H-12A2 2 0 0 1-14 15V-15A2 2 0 0 1-12-17Z" fill="${ink}"/><path d="M5-17V-9H13Z" fill="${crimson}"/><g fill="none" stroke="${panel}" stroke-width="2.4">${['M-9-6H1', 'M-9 0H8', 'M-9 5H8', 'M-9 10H3'].map((d, i) => `<path class="write" style="--p:${num(i * 0.22, 2)}s" pathLength="1" stroke-dasharray="1" d="${d}"/>`).join('')}</g>`],
};

function link(theme, id) {
  const t = THEMES[theme];
  const [name, draw] = LINKS[id];
  return svg({
    width: 64,
    height: 72,
    title: name,
    fonts: ['label'],
    css: `.label{font-size:12.5px;font-weight:500;text-anchor:middle}.twinkle,.hop{transform-box:fill-box;transform-origin:center}`
      + moving('.icon{animation:come .8s .1s cubic-bezier(.2,1.5,.4,1) backwards}.orbit{animation:orbit 4s linear infinite}.twinkle{animation:twinkle 3.6s ease-in-out infinite}.hop{animation:hop 2.8s 1.2s cubic-bezier(.3,0,.3,1) infinite}.trace{animation:draw 1s .3s ease-out backwards}.peek{animation:peek 4s 1s cubic-bezier(.4,0,.2,1) infinite}.write{animation:write 4.6s var(--p) ease-in-out infinite}')
      + '@keyframes come{from{opacity:0;transform:scale(.4)}}@keyframes orbit{to{transform:rotate(360deg)}}@keyframes twinkle{50%{transform:rotate(45deg) scale(.72)}}@keyframes hop{0%,30%,100%{transform:none}12%{transform:translateY(-6px) scale(.94,1.08)}22%{transform:translateY(1px) scale(1.12,.86)}}@keyframes draw{from{stroke-dashoffset:1}}@keyframes peek{0%,55%,100%{transform:none}18%,38%{transform:translateY(-8px)}}@keyframes write{0%{stroke-dashoffset:1}16%,88%{stroke-dashoffset:0}100%{stroke-dashoffset:-1}}',
    body: `<path d="${squircle(1, 1, 62, 70, 12)}" fill="${t.panel}" stroke="${t.rule}"/><g transform="translate(32 28)"><g class="icon">${draw(t)}</g></g>${label(name, 32, 62, t.soft)}`,
  });
}

/* ---- files ------------------------------------------------------------- */

function svg({ width, height, title, fonts, css, body }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" id="static" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${title}"><title>${title}</title><style>${fonts.map(fontFace).join('')}${css.replace(/\n/g, '')}svg:target *{animation:none!important}</style>${body}</svg>\n`;
}

const cardsOnly = process.argv.includes('--cards');
const check = process.argv.includes('--check');

const files = new Map([['none.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0"/>\n']]);
for (const theme of ['dark', 'light']) {
  for (const [shape, narrow] of [['', false], ['-narrow', true]]) {
    clips = 0;
    files.set(`numbers${shape}-${theme}.svg`, numbers(theme, narrow));
    files.set(`activity${shape}-${theme}.svg`, activity(theme, narrow));
    if (cardsOnly) continue;
    files.set(`hero${shape}-${theme}.svg`, hero(theme, narrow));
    files.set(`systems${shape}-${theme}.svg`, systems(theme, narrow));
    for (const lang of Object.keys(INFO)) files.set(`info-${lang}${shape}-${theme}.svg`, info(lang, theme, narrow));
  }
  if (!cardsOnly) for (const id of Object.keys(LINKS)) files.set(`link-${id}-${theme}.svg`, link(theme, id));
}

const put = (file, content) => {
  if (check) assert.equal(read(file, 'utf8'), content, `${file} is out of date: run node render-profile.mjs`);
  else writeFileSync(new URL(file, root), content);
};
mkdirSync(new URL('art/', root), { recursive: true });
for (const [name, content] of files) {
  assert(!/<(?:script|foreignObject|image)\b|href=/.test(content), `${name}: an image cannot load anything from outside`);
  put(`art/${name}`, content);
  console.log(`${check ? 'ok' : 'drawn'} art/${name} ${(content.length / 1024).toFixed(1)} KB`);
}

/* ?v= is the content of the drawing, so a browser only asks again for what changed. The
   daily ones go without it, to leave the readmes alone. */
if (!cardsOnly) {
  const used = new Set();
  for (const readme of ['readme.md', 'readme.pt-br.md']) {
    put(readme, read(readme, 'utf8').replace(/(art\/([\w-]+\.svg))(\?v=\w+)?/g, (whole, path, name, version) => {
      assert(files.has(name), `${readme}: nothing draws ${name}`);
      used.add(name);
      return version ? `${path}?v=${createHash('sha256').update(files.get(name)).digest('hex').slice(0, 8)}` : path;
    }));
  }
  assert.deepEqual([...files.keys()].filter((name) => !used.has(name)), [], 'drawn but in no readme');
  assert.deepEqual(readdirSync(new URL('art/', root)).filter((name) => !files.has(name)), [], 'left over in art/');
}
