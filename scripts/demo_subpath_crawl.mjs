#!/usr/bin/env node
/**
 * Serves a built demo from /x/y/ and crawls it in Chrome.
 * Usage: node scripts/demo_subpath_crawl.mjs <distDir> [--port 8765]
 * Exit 0 = clean, 1 = findings, 2 = setup problem (no Chrome, bad args), 3 = overall timeout.
 */
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(path.join(root, 'frontend', 'package.json'))('playwright');

const args = process.argv.slice(2);
const portIdx = args.indexOf('--port');
// The value after --port is not the dist dir; with no --port, every bare argument is a candidate.
const dist = args.find((a, i) => !a.startsWith('--') && (portIdx < 0 || i !== portIdx + 1));
const port = portIdx >= 0 ? Number(args[portIdx + 1]) : 8765;
if (!dist || !fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('usage: node scripts/demo_subpath_crawl.mjs <distDir with index.html> [--port N]');
  process.exit(2);
}

const BASE = `http://127.0.0.1:${port}/x/y/`;
const findings = [];
const fail = msg => { findings.push(msg); console.error('FINDING:', msg); };

const watchdog = setTimeout(() => { console.error('overall timeout'); process.exit(3); }, 180000);

const serveRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-crawl-'));
fs.cpSync(dist, path.join(serveRoot, 'x', 'y'), { recursive: true });
const server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1', '--directory', serveRoot], { stdio: 'ignore' });

const cleanup = () => { clearTimeout(watchdog); server.kill(); fs.rmSync(serveRoot, { recursive: true, force: true }); };

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE)).ok) return; } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('http server did not start');
}

let browser;
let responses = 0;
let imagesChecked = 0;
let screens = 0;
const seenImages = new Set();
const coverUrls = new Set();
try {
  await waitForServer();
  try {
    browser = await chromium.launch({ channel: 'chrome' });
  } catch (e) {
    console.error('Could not launch Chrome:', e.message);
    cleanup();
    process.exit(2);
  }
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('response', r => {
    responses++;
    if (r.status() >= 400) fail(`${r.status()} ${r.url()}`);
    if (r.url().includes('demo-covers')) coverUrls.add(r.url());
  });
  page.on('requestfailed', r => fail(`request failed ${r.url()} ${r.failure()?.errorText}`));
  page.on('pageerror', e => fail(`page error: ${e.message}`));

  // Waits on each pending image's load/error event, never on a fixed delay.
  const settle = async () => {
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    await page.evaluate(() => Promise.all([...document.images].filter(i => !i.complete).map(i =>
      new Promise(res => { i.addEventListener('load', res, { once: true }); i.addEventListener('error', res, { once: true }); }))));
  };
  const checkImages = async label => {
    const imgs = await page.evaluate(() => [...document.images]
      .filter(i => i.currentSrc)
      .map(i => ({ src: i.currentSrc, complete: i.complete, w: i.naturalWidth })));
    for (const i of imgs) {
      seenImages.add(i.src);
      if (/\.svg(\?|$)/.test(i.src)) continue;
      if (i.complete && i.w === 0) fail(`broken image at "${label}": ${i.src}`);
    }
    imagesChecked += imgs.length;
  };
  page.on('console', m => { if (m.type() === 'error') fail(`console error: ${m.text()}`); });
  page.on('request', r => { if (r.url().startsWith('http') && !r.url().startsWith(BASE)) fail(`outside request ${r.url()}`); });

  // Each screen is named by words only it shows.
  const screen = async (label, words) => {
    await page.getByText(words).first().waitFor({ timeout: 10000 }).catch(() => fail(`${label}: "${words}" never showed`));
    await settle();
    await checkImages(label);
    const misses = await page.evaluate(() => window.__demoMisses);
    if (!misses || misses.length) fail(`${label}: unanswered requests ${JSON.stringify(misses)}`);
    screens++;
  };
  const side = name => page.locator('button, a').filter({ hasText: new RegExp(`^${name}\\d*$`) }).first().click();
  const tab = name => page.getByText(name, { exact: true }).first().click();

  // An address from the retired tour opens the demo like any other.
  await page.goto(`${BASE}#/stage/site-mockup`);
  await screen('Home', 'Enter Library');
  await side('Library');
  await screen('Library', 'The Whispering Vale');
  await page.getByText('The Whispering Vale', { exact: true }).first().click();
  await tab('Book');
  await screen('Book', /author|description/i);
  await tab('Pronunciation');
  await screen('Pronunciation', 'Add entry');
  await tab('Contents');
  await screen('Contents', 'Rain on the Hill');
  await tab('Cast');
  await screen('Cast', 'Characters & Voices');
  await tab('Publish');
  await screen('Publish', 'Project Assemblies');
  await tab('Contents');
  await page.locator('[data-testid^="chapter-table-row-"]').filter({ hasText: 'Not rendered' }).getByRole('button', { name: /^Open / }).first().click();
  await screen('Chapter editor', 'Render chapter');
  await side('Voices');
  await screen('Voices', 'Old Tom');
  await page.getByRole('button', { name: 'More actions', exact: true }).click();
  await page.getByText('Export voice…').click();
  await page.getByRole('button', { name: /^(Export|Download)/ }).last().click();
  await screen('Voice export', 'This is a demo, so that is switched off.');
  if (page.context().pages().length > 1) fail('Voice export: opened another tab');
  await tab('Discover');
  await screen('Discover', '0 voices found');
  await side('Queue');
  await page.getByText('Show all').first().click();
  await screen('Queue', /history/i);
  await side('Engines');
  await screen('Engines', 'XTTS (Local)');
  await side('General');
  await screen('Settings', /appearance|theme/i);
  await side('Outside apps');
  await screen('Outside apps', 'Off · 403');
  await side('About');
  await screen('About', /version/i);

  console.log(`crawled ${screens} screens, ${responses} responses, ${imagesChecked} image checks (${seenImages.size} distinct), ${coverUrls.size} cover files reached under ${BASE}`);
  if (coverUrls.size === 0) fail('no demo-covers image was requested');
} catch (e) {
  fail(`crawl aborted: ${e.message}`);
} finally {
  if (browser) await browser.close();
  cleanup();
}

if (findings.length) { console.error(`FAIL: ${findings.length} finding(s)`); process.exit(1); }
console.log('OK: every screen loads, nothing unanswered, no error, no outside request, no broken image');
