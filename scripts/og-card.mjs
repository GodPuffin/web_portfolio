// Renders public/og-card.jpg, the 1200×630 card shown when the site is shared.
// The factory comes from the running dev server: start it with
//   npm run dev -- --port 5174
// then run `npm run og-card`. Set BASE_URL to use another server.
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const base = process.env.BASE_URL ?? 'http://localhost:5174';
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });

// The factory at rest in light mode, rendered large on a transparent background.
const site = await browser.newPage({ viewport: { width: 2000, height: 1200 }, deviceScaleFactor: 2, colorScheme: 'light' });
await site.goto(`${base}/?quality=high`);
await site.waitForSelector('.factory-host[data-status=ready]', { timeout: 150_000 });
await site.evaluate(() => { window.__factory.pause(); window.__factory.advance(3); });
await site.addStyleTag({ content: 'html, body { background: transparent !important; }' });
await site.waitForTimeout(500);
const factory = (await site.locator('.factory-stage canvas').screenshot({ omitBackground: true })).toString('base64');

const font = readFileSync(new URL('../public/fonts/NeueMontreal-Medium.otf', import.meta.url)).toString('base64');
const card = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await card.setContent(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@font-face { font-family: 'Neue Montreal'; src: url(data:font/otf;base64,${font}); font-weight: 500; }
html, body { margin: 0; }
.card { position: relative; width: 1200px; height: 630px; overflow: hidden; font: 500 16px 'Neue Montreal', Arial, sans-serif; color: #212529; -webkit-font-smoothing: antialiased;
  background: radial-gradient(ellipse 560px 380px at 815px 345px, rgba(112, 72, 232, .11), transparent 70%), radial-gradient(ellipse 420px 300px at 1010px 220px, rgba(66, 99, 235, .07), transparent 70%), #fff; }
.site { position: absolute; left: 72px; top: 56px; font-size: 22px; color: #687078; letter-spacing: -.2px; }
.text { position: absolute; left: 72px; top: 0; bottom: 0; width: 470px; display: flex; flex-direction: column; justify-content: center; }
h1 { margin: 0 0 22px; font-size: 100px; line-height: .98; letter-spacing: -3.4px; font-weight: 500; }
p { margin: 0; font-size: 31px; line-height: 1.32; color: #495057; letter-spacing: -.4px; }
.tags { display: flex; gap: 10px; margin-top: 30px; }
.tag { color: color-mix(in srgb, var(--accent) 85%, #000); background: color-mix(in srgb, var(--accent) 10%, transparent); border-radius: 40px; padding: 7px 15px 6px; font-size: 17px; line-height: 1.3; text-transform: uppercase; letter-spacing: .4px; }
img { position: absolute; left: 508px; top: 122px; width: 684px; }
</style></head><body><div class="card">
  <div class="site">marcus-lee.net</div>
  <div class="text">
    <h1>Marcus Lee</h1>
    <p><span style="color: #ae3ec9">Computer Engineering</span> at <span style="color: #1971c2">UBC</span>, heading to <span style="color: #e03131">EPFL</span> in 2027.</p>
    <div class="tags"><span class="tag" style="--accent: #c2255c">Robot learning</span><span class="tag" style="--accent: #4263eb">Hardware</span><span class="tag" style="--accent: #0b7285">Software</span></div>
  </div>
  <img alt="">
</div></body></html>`);
// Trim the render to the factory and its shadow, so the layout above places the platform itself.
await card.evaluate(async source => {
  const image = new Image(); image.src = `data:image/png;base64,${source}`; await image.decode();
  const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
  const context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  let left = canvas.width, right = 0, top = canvas.height, bottom = 0;
  for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) if (data[(y * canvas.width + x) * 4 + 3]) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
  const pad = 10; const trimmed = document.createElement('canvas'); trimmed.width = right - left + 1 + 2 * pad; trimmed.height = bottom - top + 1 + 2 * pad;
  trimmed.getContext('2d').drawImage(canvas, left - pad, top - pad, trimmed.width, trimmed.height, 0, 0, trimmed.width, trimmed.height);
  const img = document.querySelector('img'); img.src = trimmed.toDataURL(); await img.decode(); await document.fonts.ready;
}, factory);
await card.locator('.card').screenshot({ path: new URL('../public/og-card.jpg', import.meta.url).pathname, type: 'jpeg', quality: 92 });
await browser.close();
console.log('Wrote public/og-card.jpg');
