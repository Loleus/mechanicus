// Nagrywa diagnostykę fizyki kulki z działającej gry (dev server) przez puppeteer:
// co klatkę zapisuje wybrane adresy pamięci ($47/$4a/$4c, flagi, tabele pól) oraz rejestry CPU,
// a po starcie stołu i puszczeniu F1 (launch) zapisuje ~600 klatek lotu do JSON.
// Trenerzy są WYŁĄCZONE — nagranie ma pokazywać oryginalną fizykę.
//
// Uruchomienie (dev server musi już działać, patrz README.md):
//   node tools/diagnostics/record-balls.cjs [wyjście.json] [liczba-klatek] [url]
// Domyślnie: tools/diagnostics/out/balls.json, 600 klatek, http://127.0.0.1:5175
const fs = require('fs');
const path = require('path');

let chromium, puppeteer;
try {
  chromium = require('@sparticuz/chromium');
  puppeteer = require('puppeteer-core');
} catch (e) {
  console.error('Brak zależności puppeteer-core / @sparticuz/chromium.');
  console.error('Zainstaluj je lokalnie (bez wpisywania do package.json):');
  console.error('  npm i --no-save puppeteer-core @sparticuz/chromium');
  console.error('Szczegóły: tools/diagnostics/README.md');
  process.exit(1);
}

const outArg = process.argv[2];
const framesArg = Number(process.argv[3] || 600);
const url = process.argv[4] || 'http://127.0.0.1:5175';
const outPath = outArg
  ? path.resolve(outArg)
  : path.join(__dirname, 'out', 'balls.json');
const FRAMES = Number.isFinite(framesArg) && framesArg > 0 ? framesArg : 600;

(async () => {
  const browser = await puppeteer.launch({
    headless: 'shell',
    pipe: true,
    args: chromium.args,
    executablePath: await chromium.executablePath(),
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 960 });
  page.on('pageerror', (e) => console.log('PAGEERROR:', (e.stack || e.message).slice(0, 600)));
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  await page.waitForFunction(() => typeof window.__mechanicusScene !== 'undefined', { timeout: 20000 });

  const restoreKey = () =>
    page.evaluate(() => {
      try {
        window.__mechanicusScene.engine.restoreKey();
      } catch (e) {
        return 'ERR:' + e.message;
      }
      return window.__mechanicusScene.engine.mode;
    });
  for (let i = 0; i < 30; i++) {
    await restoreKey();
    const m = await page.evaluate(() => window.__mechanicusScene.engine.mode);
    if (m === 'menu' || m === 'mainmenu') break;
    await new Promise((r) => setTimeout(r, 200));
  }
  await page.evaluate(() => {
    const e = window.__mechanicusScene.engine;
    e.trainer.balls = false;
    e.trainer.time = false;
    e.applyTrainers();
    e.startTable();
  });
  try {
    await page.waitForFunction(() => window.__mechanicusScene.engine.mode === 'playing', { timeout: 30000 });
    console.log('playing reached');
  } catch {
    console.log('playing timeout, mode:', await page.evaluate(() => window.__mechanicusScene.engine.mode));
  }
  await new Promise((r) => setTimeout(r, 5500));

  await page.evaluate((n) => {
    const sc = window.__mechanicusScene;
    const engine = sc.engine;
    const M = engine.mem.m;
    const origStep = engine.step.bind(engine);
    const rec = [];
    let count = 0;
    const ADDRS = [
      0x47, 0x4a, 0x4c, 0x51, 0x52, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58,
      0x59, 0x5a, 0x61, 0x62, 0x66, 0x67, 0x91, 0x9c, 0x9e, 0x34, 0x36,
    ];
    const BOXES = [];
    for (let i = 0x3e22; i <= 0x3e4b; i++) BOXES.push(i);
    engine.step = (...args) => {
      const ret = origStep(...args);
      if (count++ < n) {
        const r = { f: engine.frameCount, v: {}, regs: { ...engine.mem.regs } };
        for (const a of ADDRS) r.v[a] = M[a];
        r.box = BOXES.map((a) => M[a]);
        rec.push(r);
      }
      return ret; // sidAudio.pushFrame(engine.step()) needs the writes array
    };
    window.__rec = rec;
  }, FRAMES);
  console.log('recorder installed,', FRAMES, 'frames');

  await page.evaluate(() => window.__mechanicusScene.engine.keyDown('F1'));
  await new Promise((r) => setTimeout(r, 700));
  await page.evaluate(() => window.__mechanicusScene.engine.keyUp('F1'));
  console.log('F1 released — recording flight');
  await page.waitForFunction((n) => window.__rec.length >= n, { timeout: 120000 }, FRAMES);
  const out = await page.evaluate(() => JSON.stringify(window.__rec));
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, out);
  console.log('saved', outPath, '-', out.length, 'bytes,', JSON.parse(out).length, 'records');
  await browser.close();
})().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
