// Captures the game's in-game screenshot for Dance Party Games (danceparty.games): runs the dev
// servers (game server on :2567, client on :3000), joins a Team Deathmatch against bots in headless
// Chromium and writes client/public/dpg/screenshot-{1280,640}.{webp,jpg}, which the hub shows in its
// lobby. Run `make screenshot` after a change to how the game looks, then commit the four files.
// Uses the repo's Playwright; needs its Chromium (`npx playwright install chromium` once).
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

// Always the top tier: a software-rendered browser would make Auto step down.
const URL_ = 'http://localhost:3000/?quality=high';
const OUT = new URL('../client/public/dpg/', import.meta.url).pathname;

// From the mode picker into a Team Deathmatch street, once the town and bots have loaded.
async function play(page) {
  await page.getByText('Team Deathmatch', { exact: true }).click();
  await page.waitForTimeout(20000);
}

async function waitForServer(url) {
  for (let i = 0; i < 150; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch { /* not up yet */ }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`the game didn't start on ${url}`);
}

// Encodes the PNG at both sizes as WebP and JPEG with the browser's own encoders.
async function encode(page, png) {
  return page.evaluate(async (dataUrl) => {
    const image = new Image();
    image.src = dataUrl;
    await image.decode();
    const out = {};
    for (const width of [1280, 640]) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = (width * 10) / 16;
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      out[`${width}.webp`] = canvas.toDataURL('image/webp', 0.82);
      out[`${width}.jpg`] = canvas.toDataURL('image/jpeg', 0.84);
    }
    return out;
  }, `data:image/png;base64,${png.toString('base64')}`);
}

// Headless browsers refuse pointer lock; the game only needs to be told it has it.
function fakePointerLock() {
  let locked = null;
  HTMLElement.prototype.requestPointerLock = function () {
    locked = this;
    Object.defineProperty(document, 'pointerLockElement', { get: () => locked, configurable: true });
    document.dispatchEvent(new Event('pointerlockchange'));
    return Promise.resolve();
  };
}

const dev = spawn('npm', ['run', 'dev'], { stdio: 'ignore', detached: true });
// CHROMIUM_PATH points at another Chromium when Playwright's own isn't installed.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  await waitForServer(URL_);
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.addInitScript(fakePointerLock);
  await page.goto(URL_);
  await page.waitForTimeout(8000);
  await play(page);
  const files = await encode(page, await page.screenshot());
  mkdirSync(OUT, { recursive: true });
  for (const [name, dataUrl] of Object.entries(files)) {
    writeFileSync(join(OUT, `screenshot-${name}`), Buffer.from(dataUrl.split(',')[1], 'base64'));
  }
  console.log(`Wrote ${Object.keys(files).length} files to client/public/dpg/`);
} finally {
  await browser.close();
  // the dev servers run in their own process group
  process.kill(-dev.pid);
}
