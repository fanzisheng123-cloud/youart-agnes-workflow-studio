export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/agnes/')) {
      if (request.method !== 'POST') {
        return Response.json({ error: 'Use POST for Agnes proxy routes.' }, { status: 405 });
      }
      const route = url.pathname.replace('/api/agnes/', '');
      const payload = await request.json().catch(() => ({}));
      const key = env.AGNES_API_KEY || payload.apiKey;
      if (!key) return Response.json({ error: 'Missing AGNES_API_KEY.' }, { status: 400 });
      const base = (env.AGNES_BASE_URL || payload.baseUrl || 'https://apihub.agnes-ai.com/v1').replace(/\/$/, '');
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
        if (!payload.task_id) return Response.json({ error: 'Missing task_id' }, { status: 400 });
        target = `${base}/videos/${encodeURIComponent(payload.task_id)}`;
        method = 'GET';
      } else {
        return Response.json({ error: `Unknown route: ${route}` }, { status: 404 });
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
          return Response.json({ object: 'list', source: 'fallback', data: modelsForCapability(payload.capability), warning: error.message });
        }
        return Response.json({
          error: `Unable to reach Agnes API gateway. Check network access and AGNES_BASE_URL. Upstream: ${target}. Cause: ${error.message}`
        }, { status: 502 });
      }
      if (route === 'models') {
        const text = await upstream.text();
        let parsed;
        try { parsed = JSON.parse(text); } catch { parsed = { raw: text }; }
        if (!upstream.ok) return Response.json({ object: 'list', source: 'fallback', data: modelsForCapability(payload.capability), warning: parsed?.error || parsed?.message || text });
        return Response.json({ object: 'list', source: 'upstream', data: filterModels(parsed, payload.capability) });
      }
      return new Response(await upstream.text(), {
        status: upstream.status,
        headers: {
          'content-type': upstream.headers.get('content-type') || 'application/json; charset=utf-8',
          'access-control-allow-origin': '*'
        }
      });
    }
    return new Response('Deploy index.html as a static asset and use this Worker for /api/agnes/* proxy routes.', { status: 200 });
  }
};
