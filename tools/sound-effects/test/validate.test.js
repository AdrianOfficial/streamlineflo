import test from 'node:test';
import assert from 'node:assert/strict';

import { parseGenerateRequest, RequestError } from '../lib/validate.js';
import { slugify } from '../lib/slug.js';
import { createRateLimiter } from '../lib/rateLimit.js';

test('applies defaults and trims the prompt', () => {
  const parsed = parseGenerateRequest({ prompt: '  glass shattering  ' });
  assert.deepEqual(parsed, {
    prompt: 'glass shattering',
    duration: null,
    promptInfluence: 0.3,
    loop: false,
  });
});

test('rejects an empty prompt', () => {
  assert.throws(() => parseGenerateRequest({ prompt: '   ' }), RequestError);
  assert.throws(() => parseGenerateRequest({}), RequestError);
});

test('rejects a prompt over the length limit', () => {
  assert.throws(() => parseGenerateRequest({ prompt: 'a'.repeat(451) }), /450 characters/);
});

test('rejects out-of-range durations and influence', () => {
  assert.throws(() => parseGenerateRequest({ prompt: 'rain', duration: 45 }), /between 0.5 and 30/);
  assert.throws(() => parseGenerateRequest({ prompt: 'rain', duration: 0.1 }), /between 0.5 and 30/);
  assert.throws(() => parseGenerateRequest({ prompt: 'rain', duration: 'soon' }), /must be a number/);
  assert.throws(() => parseGenerateRequest({ prompt: 'rain', promptInfluence: 2 }), /between 0 and 1/);
});

test('rounds duration to a tenth of a second', () => {
  assert.equal(parseGenerateRequest({ prompt: 'rain', duration: 3.14159 }).duration, 3.1);
});

test('accepts the loop flag as a boolean or a string', () => {
  assert.equal(parseGenerateRequest({ prompt: 'engine hum', loop: true }).loop, true);
  assert.equal(parseGenerateRequest({ prompt: 'engine hum', loop: 'true' }).loop, true);
  assert.equal(parseGenerateRequest({ prompt: 'engine hum' }).loop, false);
});

test('rejects non-object bodies', () => {
  assert.throws(() => parseGenerateRequest([]), RequestError);
  assert.throws(() => parseGenerateRequest(null), RequestError);
});

test('slugify produces safe filenames', () => {
  assert.equal(slugify('Heavy door SLAM!! (echo)'), 'heavy-door-slam-echo');
  assert.equal(slugify('***'), 'sound-effect');
  assert.ok(!slugify('a'.repeat(200)).includes('/'));
  assert.ok(slugify('a'.repeat(200)).length <= 48);
});

test('rate limiter blocks past the limit and reports a retry delay', () => {
  const check = createRateLimiter({ limit: 2, windowMs: 1000 });
  assert.equal(check('a').allowed, true);
  assert.equal(check('a').allowed, true);

  const blocked = check('a');
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfter >= 1);

  // Limits are tracked per key.
  assert.equal(check('b').allowed, true);
});
