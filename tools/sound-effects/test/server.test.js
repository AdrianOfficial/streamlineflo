import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.SFX_PROVIDER = 'mock';

const { start } = await import('../server.js');

let server;
let base;

before(async () => {
  server = await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

test('GET /api/status reports the active provider', async () => {
  const response = await fetch(`${base}/api/status`);
  assert.equal(response.status, 200);

  const body = await response.json();
  assert.equal(body.provider, 'mock');
  assert.equal(body.ready, true);
  assert.equal(body.limits.durationMax, 30);
});

test('POST /api/generate returns playable audio', async () => {
  const response = await fetch(`${base}/api/generate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ prompt: 'Heavy door slam', duration: 1, promptInfluence: 0.5 }),
  });

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'audio/wav');
  assert.equal(response.headers.get('x-sfx-filename'), 'heavy-door-slam.wav');

  const audio = Buffer.from(await response.arrayBuffer());
  assert.equal(audio.subarray(0, 4).toString(), 'RIFF');
  assert.equal(audio.subarray(8, 12).toString(), 'WAVE');
  // 1 second of 16-bit mono at 22050 Hz, plus the 44-byte header.
  assert.equal(audio.length, 44 + 22050 * 2);
});

test('POST /api/generate rejects an invalid payload', async () => {
  const response = await fetch(`${base}/api/generate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ prompt: '' }),
  });

  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /prompt is required/);
});

test('different prompts produce different audio', async () => {
  const generate = async (prompt) => {
    const response = await fetch(`${base}/api/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt, duration: 1 }),
    });
    return Buffer.from(await response.arrayBuffer());
  };

  const [thunder, chime] = await Promise.all([
    generate('rolling thunder'),
    generate('bright ui chime'),
  ]);
  assert.notEqual(thunder.toString('base64'), chime.toString('base64'));
});

test('unknown methods and paths are rejected', async () => {
  assert.equal((await fetch(`${base}/api/generate`)).status, 405);
  assert.equal((await fetch(`${base}/nope.html`)).status, 404);
});

test('static assets are served and traversal is blocked', async () => {
  const page = await fetch(`${base}/`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.match(await page.text(), /Sound Effects Studio/);

  const escaped = await fetch(`${base}/../package.json`, { redirect: 'manual' });
  assert.ok(escaped.status >= 400, `expected traversal to fail, got ${escaped.status}`);
});
