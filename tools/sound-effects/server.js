import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseGenerateRequest, RequestError, LIMITS } from './lib/validate.js';
import { getProvider, providerName, providerReady } from './lib/providers/index.js';
import { createRateLimiter } from './lib/rateLimit.js';
import { slugify } from './lib/slug.js';

try {
  process.loadEnvFile('.env');
} catch {
  // No .env file — rely on the ambient environment.
}

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 3000;
const MAX_BODY_BYTES = 16 * 1024;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

const rateLimit = createRateLimiter({ limit: 20, windowMs: 60_000 });

export function createServer() {
  return http.createServer(handleRequest);
}

/** Starts the server and resolves once it is accepting connections. */
export function start(port = PORT) {
  const server = createServer();
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, () => {
      const name = providerName();
      const address = server.address();
      console.log(`Sound effects tool running at http://localhost:${address.port}`);
      console.log(
        `Provider: ${name}${providerReady(name) ? '' : ' (not configured — see .env.example)'}`
      );
      resolve(server);
    });
  });
}

async function handleRequest(req, res) {
  const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);

  try {
    if (url.pathname === '/api/status' && req.method === 'GET') {
      return sendJson(res, 200, {
        provider: providerName(),
        ready: providerReady(),
        limits: LIMITS,
      });
    }

    if (url.pathname === '/api/generate') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Use POST.' });
      return await handleGenerate(req, res);
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      return await serveStatic(url.pathname, res);
    }

    return sendJson(res, 404, { error: 'Not found.' });
  } catch (error) {
    console.error('Unhandled error:', error);
    if (!res.headersSent) sendJson(res, 500, { error: 'Internal server error.' });
    else res.end();
  }
}

async function handleGenerate(req, res) {
  const clientKey = req.socket.remoteAddress ?? 'unknown';
  const { allowed, retryAfter } = rateLimit(clientKey);
  if (!allowed) {
    res.setHeader('retry-after', String(retryAfter));
    return sendJson(res, 429, {
      error: `Too many generations. Try again in ${retryAfter}s.`,
    });
  }

  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch (error) {
    const status = error instanceof RequestError ? error.status : 400;
    return sendJson(res, status, { error: error.message || 'Invalid JSON body.' });
  }

  let request;
  try {
    request = parseGenerateRequest(body);
  } catch (error) {
    if (error instanceof RequestError) return sendJson(res, error.status, { error: error.message });
    throw error;
  }

  // Stop paying for audio the browser is no longer waiting for.
  const controller = new AbortController();
  req.on('aborted', () => controller.abort());

  const startedAt = Date.now();
  try {
    const provider = getProvider();
    const { audio, contentType, extension } = await provider.generate(request, {
      signal: controller.signal,
    });

    const filename = `${slugify(request.prompt)}.${extension}`;
    res.writeHead(200, {
      'content-type': contentType,
      'content-length': audio.length,
      'content-disposition': `inline; filename="${filename}"`,
      'x-sfx-provider': providerName(),
      'x-sfx-filename': filename,
      'x-sfx-elapsed-ms': String(Date.now() - startedAt),
      'cache-control': 'no-store',
    });
    res.end(audio);
    console.log(
      `generated "${request.prompt.slice(0, 60)}" (${audio.length} bytes, ${Date.now() - startedAt}ms)`
    );
  } catch (error) {
    if (controller.signal.aborted) return res.destroy();
    if (error instanceof RequestError) return sendJson(res, error.status, { error: error.message });
    console.error('Generation failed:', error);
    return sendJson(res, 502, { error: 'Sound generation failed. Check the server logs.' });
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new RequestError('Request body is too large.', 413));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8') || '{}'));
    req.on('error', reject);
  });
}

async function serveStatic(pathname, res) {
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const filePath = path.join(PUBLIC_DIR, relative);

  // Reject anything that escapes the public directory.
  if (!filePath.startsWith(PUBLIC_DIR + path.sep)) {
    return sendJson(res, 403, { error: 'Forbidden.' });
  }

  try {
    const file = await readFile(filePath);
    res.writeHead(200, {
      'content-type': MIME_TYPES[path.extname(filePath)] ?? 'application/octet-stream',
      'content-length': file.length,
    });
    res.end(file);
  } catch {
    sendJson(res, 404, { error: 'Not found.' });
  }
}

function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload));
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': body.length,
  });
  res.end(body);
}

// Only listen when run directly, so tests can import and start their own instance.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await start();
}
