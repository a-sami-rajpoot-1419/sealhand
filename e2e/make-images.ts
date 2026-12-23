/** Draws the site's icon and the picture shown when a link is shared. Run after changing either. */
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { BRAND_SEED, drawSeal } from '../apps/web/src/lib/seal.ts';

const publicFile = (name: string): string =>
  new URL(`../apps/web/public/${name}`, import.meta.url).pathname;
const { edge, spokes, rings, dots } = drawSeal(BRAND_SEED);
const seal = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-60 -60 120 120"><defs><radialGradient id="w" cx="36%" cy="30%" r="78%"><stop offset="0" stop-color="#ff7a4d"/><stop offset=".55" stop-color="#e5401c"/><stop offset="1" stop-color="#a92508"/></radialGradient></defs><path d="${edge}" fill="url(#w)"/><circle r="41" fill="#cf3413"/><circle r="41" fill="none" stroke="#a92508" stroke-width="1.5"/><g fill="none" stroke="#ffe3d6" stroke-width="2.4" stroke-linecap="round">${spokes.map((d) => `<path d="${d}"/>`).join('')}${rings.map((r) => `<circle r="${r}" stroke-width="1.6"/>`).join('')}</g><g fill="#ffe3d6">${dots.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g></svg>`;
await writeFile(publicFile('icon.svg'), `${seal}\n`);

const wave = (row: number): string =>
  `M0 ${row}` + Array.from({ length: 13 }, () => 'q25 -20 50 0t50 0').join('');
const tint = `<svg width="1200" height="630" style="position:absolute;inset:0;opacity:.15">${Array.from({ length: 80 }, (_, i) => `<path d="${wave(i * 8)}" fill="none" stroke="#18204a"/>`).join('')}</svg>`;
const font = new URL(
  '../apps/web/node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wdth-normal.woff2',
  import.meta.url,
);
const fontData = (await readFile(font)).toString('base64');

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 180, height: 180 } });
await page.setContent(
  `<body style="margin:0;background:#ffc53a;display:grid;place-items:center;height:180px"><div style="width:150px">${seal}</div>`,
);
await page.screenshot({ path: publicFile('apple-touch-icon.png') });
await page.setViewportSize({ width: 1200, height: 630 });
await page.setContent(`<style>@font-face{font-family:I;src:url(data:font/woff2;base64,${fontData});font-weight:400 700;font-stretch:75% 100%}</style>
<body style="margin:0;background:#ffc53a;color:#18204a;font-family:I;position:relative;width:1200px;height:630px;overflow:hidden">${tint}
<div style="position:absolute;left:80px;top:80px;width:680px"><div style="font-size:40px;font-weight:600">Sealhand</div>
<div style="font-size:98px;font-weight:600;line-height:1.02;letter-spacing:-.02em;margin-top:70px">Send files only they can open.</div></div>
<div style="position:absolute;right:70px;top:135px;width:360px">${seal}</div>`);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: publicFile('social.png') });
await browser.close();
