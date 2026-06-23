export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'content-type,authorization');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });

  const route = req.query.route || req.query[0] || '';
  const payload = typeof req.body === 'object' && req.body ? req.body : JSON.parse(req.body || '{}');
  const key = process.env.AGNES_API_KEY || payload.apiKey;
  if (!key) return res.status(400).json({ error: 'Missing AGNES_API_KEY.' });
  const base = (process.env.AGNES_BASE_URL || payload.baseUrl || 'https://apihub.agnes-ai.com/v1').replace(/\/$/, '');

  const fallbackModels = {
    text: [{ id: 'agnes-2.0-flash', object: 'model', owned_by: 'agnes' }],
    image: [
      { id: 'agnes-image-2.1-flash', object: 'model', owned_by: 'agnes' },
      { id: 'agnes-image-2.0-flash', object: 'model', owned_by: 'agnes' }
    ],
    video: [{ id: 'agnes-video-v2.0', object: 'model', owned_by: 'agnes' }]
  };
  const modelsForCapability = capability => {
    if (capability === 'text' || capability === 'image' || capability === 'video') return fallbackModels[capability];
    return [...fallbackModels.text, ...fallbackModels.image, ...fallbackModels.video];
  };
  const filterModels = (data, capability) => {
    const list = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
    const ids = list.map(item => typeof item === 'string' ? item : item.id || item.name || item.model).filter(Boolean);
    const filtered = ids.filter(id => {
      if (capability === 'text') return /agnes-.*flash/i.test(id) && !/image|video/i.test(id);
      if (capability === 'image') return /agnes-image/i.test(id);
      if (capability === 'video') return /agnes-video/i.test(id);
      return /agnes/i.test(id);
    });
    return filtered.length ? filtered.map(id => ({ id, object: 'model', owned_by: 'agnes' })) : modelsForCapability(capability);
  };
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const fetchWithRetry = async (targetUrl, options, attempts = 3) => {
    let lastError;
    for (let index = 0; index < attempts; index += 1) {
      try {
        const response = await fetch(targetUrl, options);
        if (response.status < 500 || index === attempts - 1) return response;
        lastError = new Error(`Agnes HTTP ${response.status}`);
      } catch (error) {
        lastError = error;
        if (index === attempts - 1) throw error;
      }
      await sleep(700 * (index + 1));
    }
    throw lastError;
  };

  let target = '';
  let method = 'POST';
  const bodyPayload = { ...payload };
  delete bodyPayload.apiKey;
  delete bodyPayload.baseUrl;

  if (route === 'models') {
    target = `${base}/models`;
    method = 'GET';
  } else if (route === 'text') target = `${base}/chat/completions`;
  else if (route === 'image') target = `${base}/images/generations`;
  else if (route === 'video') target = `${base}/videos`;
  else if (route === 'video-status') {
    if (!payload.task_id) return res.status(400).json({ error: 'Missing task_id.' });
    target = `${base}/videos/${encodeURIComponent(payload.task_id)}`;
    method = 'GET';
  } else {
    return res.status(404).json({ error: `Unknown Agnes route: ${route}` });
  }

  let upstream;
  try {
    upstream = await fetchWithRetry(target, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: method === 'GET' ? undefined : JSON.stringify(bodyPayload)
    }, 3);
  } catch (error) {
    if (route === 'models') {
      return res.status(200).json({ object: 'list', source: 'fallback', data: modelsForCapability(payload.capability), warning: error.message });
    }
    return res.status(502).json({
      error: `Unable to reach Agnes API gateway. Check network access and AGNES_BASE_URL. Upstream: ${target}. Cause: ${error.message}`
    });
  }
  const text = await upstream.text();
  if (route === 'models') {
    let parsed;
    try { parsed = JSON.parse(text); } catch { parsed = { raw: text }; }
    if (!upstream.ok) return res.status(200).json({ object: 'list', source: 'fallback', data: modelsForCapability(payload.capability), warning: parsed?.error || parsed?.message || text });
    return res.status(200).json({ object: 'list', source: 'upstream', data: filterModels(parsed, payload.capability) });
  }
  res.status(upstream.status).setHeader('content-type', upstream.headers.get('content-type') || 'application/json; charset=utf-8');
  return res.send(text);
}
