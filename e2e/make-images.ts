/** Draws the icons and the picture shown when a link is shared. Run after changing either. */
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { LOGO } from '../apps/web/src/lib/logo.ts';

const publicFile = (name: string): string =>
  new URL(`../apps/web/public/${name}`, import.meta.url).pathname;
const { band, shoulders, face } = LOGO;
const ring = `<circle cx="${band.cx}" cy="${band.cy}" r="${band.r}" fill="none" stroke="#18204a" stroke-width="${band.width}"/><path d="${shoulders}" fill="#18204a"/><rect x="${face.x}" y="${face.y}" width="${face.width}" height="${face.height}" rx="${face.rx}" fill="#e5401c"/>`;
const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${LOGO.viewBox}">${ring}</svg>`;
// On its own tile, so the dark band stays visible in a dark browser tab.
const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${LOGO.viewBox}"><rect width="64" height="64" rx="14" fill="#ffc53a"/><g transform="translate(6.4 6.4) scale(.8)">${ring}</g></svg>`;
await writeFile(publicFile('icon.svg'), `${icon}\n`);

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
  `<body style="margin:0;background:#ffc53a;display:grid;place-items:center;height:180px"><div style="width:120px">${logo}</div>`,
);
await page.screenshot({ path: publicFile('apple-touch-icon.png') });
for (const size of [16, 32, 48, 128]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}svg{display:block}</style>${icon}`);
  const path = new URL(`../apps/extension/public/icon-${size}.png`, import.meta.url).pathname;
  await page.screenshot({ path, omitBackground: true });
}
await page.setViewportSize({ width: 1200, height: 630 });
await page.setContent(`<style>@font-face{font-family:I;src:url(data:font/woff2;base64,${fontData});font-weight:400 700;font-stretch:75% 100%}</style>
<body style="margin:0;background:#ffc53a;color:#18204a;font-family:I;position:relative;width:1200px;height:630px;overflow:hidden">${tint}
<div style="position:absolute;left:80px;top:80px;width:680px"><div style="font-size:40px;font-weight:600">Sealhand</div>
<div style="font-size:98px;font-weight:600;line-height:1.02;letter-spacing:-.02em;margin-top:70px">Send files only they can open.</div></div>
<div style="position:absolute;right:70px;top:135px;width:340px">${logo}</div>`);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: publicFile('social.png') });
await browser.close();
