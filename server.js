import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const port = Number(process.env.PORT || 4173);

loadDotEnv(path.join(__dirname, '.env'));

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

function loadDotEnv(file) {
  if (!fs.existsSync(file)) return;
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx < 0) continue;
    const key = trimmed.slice(0, idx).trim();
    let value = trimmed.slice(idx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 35 * 1024 * 1024) req.destroy(new Error('Body too large'));
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function json(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers': 'content-type,authorization'
  });
  res.end(JSON.stringify(body));
}

function pickKey(payload) {
  return process.env.AGNES_API_KEY || payload.apiKey || '';
}

function pickBase(payload) {
  return (process.env.AGNES_BASE_URL || payload.baseUrl || 'https://apihub.agnes-ai.com/v1').replace(/\/$/, '');
}

const fallbackModels = {
  text: [{ id: 'agnes-2.0-flash', object: 'model', owned_by: 'agnes' }],
  image: [
    { id: 'agnes-image-2.1-flash', object: 'model', owned_by: 'agnes' },
    { id: 'agnes-image-2.0-flash', object: 'model', owned_by: 'agnes' }
  ],
  video: [{ id: 'agnes-video-v2.0', object: 'model', owned_by: 'agnes' }]
};

function modelsForCapability(capability = '') {
  if (capability === 'text' || capability === 'image' || capability === 'video') return fallbackModels[capability];
  return [...fallbackModels.text, ...fallbackModels.image, ...fallbackModels.video];
}

function filterModels(data, capability) {
  const list = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
  const ids = list
    .map(item => typeof item === 'string' ? item : item.id || item.name || item.model)
    .filter(Boolean);
  const filtered = ids.filter(id => {
    if (capability === 'text') return /agnes-.*flash/i.test(id) && !/image|video/i.test(id);
    if (capability === 'image') return /agnes-image/i.test(id);
    if (capability === 'video') return /agnes-video/i.test(id);
    return /agnes/i.test(id);
  });
  return filtered.length ? filtered.map(id => ({ id, object: 'model', owned_by: 'agnes' })) : modelsForCapability(capability);
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function fetchWithRetry(target, options, attempts = 3) {
  let lastError;
  for (let index = 0; index < attempts; index += 1) {
    try {
      const response = await fetch(target, options);
      if (response.status < 500 || index === attempts - 1) return response;
      lastError = new Error(`Agnes HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
      if (index === attempts - 1) throw error;
    }
    await sleep(700 * (index + 1));
  }
  throw lastError;
}

async function proxyAgnes(route, payload) {
  const key = pickKey(payload);
  if (!key) throw new Error('Missing AGNES_API_KEY. Put it in .env or enter a browser-only API Key in the UI.');
  const base = pickBase(payload);
  let target;
  let method = 'POST';
  let body;

  if (route === 'models') {
    target = `${base}/models`;
    method = 'GET';
  } else if (route === 'text') {
    target = `${base}/chat/completions`;
    body = JSON.stringify(cleanPayload(payload, ['apiKey', 'baseUrl']));
  } else if (route === 'image') {
    target = `${base}/images/generations`;
    body = JSON.stringify(cleanPayload(payload, ['apiKey', 'baseUrl']));
  } else if (route === 'video') {
    target = `${base}/videos`;
    body = JSON.stringify(cleanPayload(payload, ['apiKey', 'baseUrl']));
  } else if (route === 'video-status') {
    if (!payload.task_id) throw new Error('Missing task_id');
    target = `${base}/videos/${encodeURIComponent(payload.task_id)}`;
    method = 'GET';
  } else {
    throw new Error(`Unknown Agnes route: ${route}`);
  }

  let upstream;
  try {
    upstream = await fetchWithRetry(target, {
      method,
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${key}`
      },
      body: method === 'GET' ? undefined : body
    }, 3);
  } catch (error) {
    if (route === 'models') {
      return { object: 'list', source: 'fallback', data: modelsForCapability(payload.capability), warning: error.message };
    }
    throw new Error(`Unable to reach Agnes API gateway. Check network access and AGNES_BASE_URL. Upstream: ${target}. Cause: ${error.message}`);
  }
  const text = await upstream.text();
  let parsed;
  try { parsed = JSON.parse(text); } catch { parsed = { raw: text }; }
  if (route === 'models') {
    if (!upstream.ok) return { object: 'list', source: 'fallback', data: modelsForCapability(payload.capability), warning: parsed?.error || parsed?.message || text };
    return { object: 'list', source: 'upstream', data: filterModels(parsed, payload.capability) };
  }
  if (!upstream.ok) {
    const message = parsed?.error?.message || parsed?.error || parsed?.message || text || `Agnes HTTP ${upstream.status}`;
    const err = new Error(typeof message === 'string' ? message : JSON.stringify(message));
    err.status = upstream.status;
    throw err;
  }
  return parsed;
}

function cleanPayload(payload, removeKeys) {
  const out = { ...payload };
  for (const key of removeKeys) delete out[key];
  return out;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (req.method === 'OPTIONS') return json(res, 204, {});

    if (url.pathname.startsWith('/api/agnes/')) {
      if (req.method !== 'POST') return json(res, 405, { error: 'Use POST for /api/agnes routes.' });
      const route = url.pathname.replace('/api/agnes/', '');
      const raw = await readBody(req);
      const payload = raw ? JSON.parse(raw) : {};
      try {
        const data = await proxyAgnes(route, payload);
        return json(res, 200, data);
      } catch (error) {
        return json(res, error.status || 500, { error: error.message });
      }
    }

    let filePath = path.join(__dirname, decodeURIComponent(url.pathname));
    if (url.pathname === '/' || url.pathname === '') filePath = path.join(__dirname, 'index.html');
    if (!filePath.startsWith(__dirname)) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }
    fs.stat(filePath, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'content-type': mime[ext] || 'application/octet-stream',
        'cache-control': 'no-store'
      });
      fs.createReadStream(filePath).pipe(res);
    });
  } catch (error) {
    json(res, 500, { error: error.message });
  }
});

server.listen(port, () => {
  console.log(`Canvas Image Studio Agnes Workflow running at http://127.0.0.1:${port}`);
  if (!process.env.AGNES_API_KEY) {
    console.log('Tip: create a .env file with AGNES_API_KEY=your_key for secure server-side proxy calls.');
  }
});
