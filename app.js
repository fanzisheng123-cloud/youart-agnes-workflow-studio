(() => {
  const $ = selector => document.querySelector(selector);
  const $$ = selector => Array.from(document.querySelectorAll(selector));

  const state = {
    mode: 'image',
    style: 'dark YouArt workflow canvas, premium AI product hero, cinematic nebula lighting, refined black interface',
    refs: [],
    outputs: [],
    lastImageUrl: '',
    lastVideoUrl: '',
    zoom: 0.78,
    pan: { x: -95, y: -92 },
    selected: 'brief',
    running: false,
    models: {},
    selectedModels: {
      text: 'agnes-2.0-flash',
      image: 'agnes-image-2.1-flash',
      video: 'agnes-video-v2.0'
    }
  };

  const canvas = $('#canvas');
  const viewport = $('#viewport');
  const edges = $('#edges');

  const pairs = [
    ['brief', 'prompt'],
    ['prompt', 'image'],
    ['prompt', 'video'],
    ['image', 'export'],
    ['video', 'export']
  ];

  const FALLBACK_MODELS = {
    text: [
      { id: 'agnes-2.0-flash', label: 'Agnes 2.0 Flash' }
    ],
    image: [
      { id: 'agnes-image-2.1-flash', label: 'Agnes Image 2.1 Flash' },
      { id: 'agnes-image-2.0-flash', label: 'Agnes Image 2.0 Flash' }
    ],
    video: [
      { id: 'agnes-video-v2.0', label: 'Agnes Video V2.0' }
    ]
  };

  function toast(message) {
    const el = $('#toast');
    el.textContent = message;
    el.classList.add('show');
    window.clearTimeout(toast.timer);
    toast.timer = window.setTimeout(() => el.classList.remove('show'), 1800);
  }

  function status(message) {
    $('#status').textContent = message;
  }

  function setQa(kind, stateName, message) {
    const item = $(`[data-qa="${kind}"]`);
    if (!item) return;
    item.classList.remove('ok', 'running', 'fail');
    if (stateName) item.classList.add(stateName);
    item.querySelector('span').textContent = message;
  }

  function normalizeModelList(data, capability) {
    const source = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
    const ids = source
      .map(item => typeof item === 'string' ? item : item.id || item.name || item.model)
      .filter(Boolean);
    const filtered = ids.filter(id => {
      if (capability === 'text') return /agnes-.*flash/i.test(id) && !/image|video/i.test(id);
      if (capability === 'image') return /agnes-image/i.test(id);
      if (capability === 'video') return /agnes-video/i.test(id);
      return true;
    });
    const list = filtered.length ? filtered : FALLBACK_MODELS[capability].map(model => model.id);
    return [...new Set(list)].map(id => ({
      id,
      label: FALLBACK_MODELS[capability].find(model => model.id === id)?.label || id
    }));
  }

  function populateModelSelect(capability, models, sourceLabel) {
    state.models[capability] = models.length ? models : FALLBACK_MODELS[capability];
    const select = $('#activeModelSelect');
    select.innerHTML = state.models[capability].map(model => (
      `<option value="${escapeHtml(model.id)}">${escapeHtml(model.label || model.id)}</option>`
    )).join('');
    const selected = state.selectedModels[capability] || state.models[capability][0]?.id;
    if (selected && state.models[capability].some(model => model.id === selected)) {
      select.value = selected;
    } else if (state.models[capability][0]) {
      select.value = state.models[capability][0].id;
      state.selectedModels[capability] = select.value;
    }
    $('#modelSource').textContent = `${sourceLabel}：${state.models[capability].map(model => model.id).join(' / ')}`;
    refreshModelLabels();
  }

  function refreshModelLabels() {
    $('#textModelLabel').textContent = `${state.selectedModels.text || 'agnes-2.0-flash'} / Chat Completions`;
    $('#imageModelLabel').textContent = `${state.selectedModels.image || 'agnes-image-2.1-flash'} / 生成图片`;
    $('#videoModelLabel').textContent = `${state.selectedModels.video || 'agnes-video-v2.0'} / 异步轮询`;
  }

  async function loadModels(capability) {
    setQa('models', 'running', `加载 ${capability} 模型`);
    populateModelSelect(capability, state.models[capability] || FALLBACK_MODELS[capability], '本地兜底模型');
    try {
      const data = await callAgnes('models', { capability });
      const models = normalizeModelList(data, capability);
      populateModelSelect(capability, models, data.source === 'fallback' ? '文档兜底模型' : 'Agnes 模型列表');
      setQa('models', 'ok', `${capability} 模型就绪`);
    } catch (error) {
      populateModelSelect(capability, FALLBACK_MODELS[capability], '文档兜底模型');
      setQa('models', 'ok', `${capability} 使用兜底模型`);
    }
  }

  async function ensureModelsLoaded(capability) {
    if (!state.models[capability]) await loadModels(capability);
    return state.selectedModels[capability] || FALLBACK_MODELS[capability][0].id;
  }

  function selectedModel(capability) {
    if (state.mode === capability) {
      const selected = $('#activeModelSelect').value;
      if (selected) state.selectedModels[capability] = selected;
    }
    return state.selectedModels[capability] || FALLBACK_MODELS[capability][0].id;
  }

  function escapeHtml(value) {
    return String(value || '').replace(/[&<>"]/g, char => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;'
    })[char]);
  }

  function loadLocal() {
    $('#apiKey').value = localStorage.getItem('agnes_api_key') || '';
    $('#baseUrl').value = localStorage.getItem('agnes_base_url') || 'https://apihub.agnes-ai.com/v1';
    $('#prompt').value = localStorage.getItem('agnes_prompt') || '';
    const savedTitle = localStorage.getItem('youart_agnes_title');
    if (savedTitle) $('#projectTitle').value = savedTitle;
  }

  function saveLocal() {
    localStorage.setItem('agnes_api_key', $('#apiKey').value.trim());
    localStorage.setItem('agnes_base_url', $('#baseUrl').value.trim());
    localStorage.setItem('agnes_prompt', $('#prompt').value.trim());
    localStorage.setItem('youart_agnes_title', $('#projectTitle').value.trim());
  }

  function restoreHash() {
    if (!location.hash) return;
    const params = new URLSearchParams(location.hash.slice(1));
    if (params.get('brief')) $('#brief').value = params.get('brief');
    if (params.get('prompt')) $('#prompt').value = params.get('prompt');
    if (params.get('style')) state.style = params.get('style');
  }

  function getBrief() {
    return $('#brief').value.trim();
  }

  function getPromptBase() {
    return $('#prompt').value.trim() || getBrief();
  }

  function makePrompt() {
    const base = getPromptBase();
    return `${base}

Style direction: ${state.style}.
Composition: YouArt-style agentic creative workflow, dark canvas, refined node cards, clear focal hierarchy, cinematic purple-blue atmosphere, premium product interface, crisp details, no clutter, production-ready visual.`;
  }

  function updateNodeText() {
    $('#nodeBrief').textContent = (getBrief() || '未填写 Brief').slice(0, 150);
    $('#nodePrompt').textContent = ($('#prompt').value.trim() || '优化成稳定英文生图提示词。').slice(0, 160);
  }

  function setMode(mode) {
    state.mode = mode;
    $$('.mode-tab').forEach(btn => btn.classList.toggle('active', btn.dataset.mode === mode));
    $('#imageParams').classList.toggle('hidden', mode === 'text');
    $('#videoParams').classList.toggle('hidden', mode !== 'video');
    $('#modeLabel').textContent = mode === 'image' ? 'Image' : mode === 'video' ? 'Video' : 'Text';
    $('.run-option.active')?.classList.remove('active');
    if (mode === 'text') $('#runTextBtn').classList.add('active');
    if (mode === 'image') $('#runImageBtn').classList.add('active');
    if (mode === 'video') $('#runVideoBtn').classList.add('active');
    const hints = {
      text: '文本模式：调用 agnes-2.0-flash，生成视觉策划和可执行 Prompt。',
      image: '图像模式：调用 Agnes Image Flash。文生图使用 2.1，有公网参考图时可切换 2.0 图生图。',
      video: '视频模式：调用 agnes-video-v2.0 创建异步任务，并自动轮询结果。'
    };
    status(hints[mode]);
    loadModels(mode);
  }

  function setRunning(isRunning) {
    state.running = isRunning;
    ['runMainBtn', 'runTextBtn', 'runImageBtn', 'runVideoBtn', 'optimizeBtn'].forEach(id => {
      const el = $('#' + id);
      if (el) el.disabled = isRunning;
    });
  }

  async function callAgnes(route, payload) {
    const apiKey = $('#apiKey').value.trim();
    const baseUrl = $('#baseUrl').value.trim() || 'https://apihub.agnes-ai.com/v1';
    const body = { ...payload, baseUrl };
    if (apiKey) body.apiKey = apiKey;
    const res = await fetch(`/api/agnes/${route}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    });
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
    if (!res.ok) {
      const message = data?.error?.message || data?.error || data?.message || text || `Agnes HTTP ${res.status}`;
      throw new Error(typeof message === 'string' ? message : JSON.stringify(message));
    }
    return data;
  }

  async function optimizePrompt() {
    const brief = getBrief();
    if (!brief) {
      toast('请先填写 Brief');
      return;
    }
    setRunning(true);
    setQa('text', 'running', '优化 Prompt 中');
    status('正在调用 agnes-2.0-flash 优化 Prompt...');
    try {
      await ensureModelsLoaded('text');
      const data = await callAgnes('text', {
        model: selectedModel('text'),
        temperature: 0.72,
        max_tokens: 1400,
        stream: false,
        messages: [
          {
            role: 'system',
            content: '你是资深 AI 视觉工作流设计师。把用户 brief 改写成可直接用于图像生成的英文 prompt。只输出 prompt，不要解释。要求具备 YouArt 工作流审美：黑底、高级、节点画布、电影感、清晰主体、可商业落地。'
          },
          {
            role: 'user',
            content: `Brief: ${brief}\nStyle direction: ${state.style}`
          }
        ],
        chat_template_kwargs: { enable_thinking: false }
      });
      const content = extractText(data);
      $('#prompt').value = content.trim();
      saveLocal();
      updateNodeText();
      status('Prompt 优化完成。可以继续生成图片。');
      setQa('text', 'ok', 'Prompt 优化成功');
      toast('Prompt 已优化');
    } catch (error) {
      const fallback = `${brief}, ${state.style}, premium dark AI workflow canvas, floating node cards, cinematic blue violet lighting, refined interface details, clear focal point, production ready, no clutter.`;
      $('#prompt').value = fallback;
      saveLocal();
      updateNodeText();
      status(`API 暂不可用，已生成本地 fallback prompt。\n${error.message}`);
      setQa('text', 'fail', 'Prompt 使用 fallback');
      toast('已使用本地 Prompt');
    } finally {
      setRunning(false);
    }
  }

  function extractText(data) {
    if (typeof data === 'string') return data;
    return data?.choices?.[0]?.message?.content ||
      data?.choices?.[0]?.delta?.content ||
      data?.output_text ||
      data?.text ||
      data?.raw ||
      JSON.stringify(data, null, 2);
  }

  function extractImageUrls(data) {
    const urls = [];
    const pushUrl = value => {
      if (!value) return;
      if (typeof value === 'string') urls.push(value);
      if (value.url) urls.push(value.url);
      if (value.image_url) urls.push(value.image_url);
      if (value.b64_json) urls.push(`data:image/png;base64,${value.b64_json}`);
    };
    if (Array.isArray(data?.data)) data.data.forEach(pushUrl);
    if (Array.isArray(data?.images)) data.images.forEach(pushUrl);
    if (Array.isArray(data?.output)) data.output.forEach(pushUrl);
    pushUrl(data?.url);
    pushUrl(data?.image_url);
    pushUrl(data);
    return [...new Set(urls)].filter(Boolean);
  }

  function extractTaskId(data) {
    return data?.task_id || data?.id || data?.data?.task_id || data?.data?.id || data?.result?.task_id;
  }

  function extractVideoUrl(data) {
    const candidates = [
      data?.video_url,
      data?.url,
      data?.output_url,
      data?.result?.video_url,
      data?.result?.url,
      data?.data?.video_url,
      data?.data?.url,
      Array.isArray(data?.data) ? data.data[0]?.url : '',
      Array.isArray(data?.videos) ? data.videos[0]?.url : ''
    ];
    return candidates.find(Boolean) || '';
  }

  async function generateText() {
    const prompt = getPromptBase();
    if (!prompt) {
      toast('请先填写 Brief 或 Prompt');
      return;
    }
    setRunning(true);
    setQa('text', 'running', '文本生成中');
    status('正在调用 agnes-2.0-flash 生成工作流策划...');
    try {
      await ensureModelsLoaded('text');
      const data = await callAgnes('text', {
        model: selectedModel('text'),
        temperature: 0.7,
        max_tokens: 1800,
        stream: false,
        messages: [
          {
            role: 'system',
            content: '你是 YouArt 风格的 AI 创作工作流策划师。输出简洁、可执行的视觉方案，包含节点流程、图像 Prompt、视频 Prompt、参数建议。'
          },
          { role: 'user', content: prompt }
        ],
        chat_template_kwargs: { enable_thinking: false }
      });
      const content = extractText(data);
      $('#result').innerHTML = `<pre>${escapeHtml(content)}</pre>`;
      $('#prompt').value = content.slice(0, 1600);
      saveLocal();
      updateNodeText();
      addOutput('text', textPreviewDataUrl(content), 'Text');
      status('文本策划完成。');
      setQa('text', 'ok', '文本生成成功');
      toast('文本已生成');
    } catch (error) {
      status(`文本生成失败：${error.message}`);
      setQa('text', 'fail', '文本生成失败');
      toast('生成失败');
    } finally {
      setRunning(false);
    }
  }

  async function generateImage() {
    const prompt = makePrompt();
    if (!prompt.trim()) {
      toast('请先填写 Brief 或 Prompt');
      return;
    }
    const remoteRefs = state.refs.filter(ref => /^https?:\/\//i.test(ref.url)).map(ref => ref.url);
    const mode = $('#imageMode').value;
    const useImageToImage = mode === 'img2img' || remoteRefs.length > 0;
    if (mode === 'img2img' && remoteRefs.length === 0) {
      toast('图生图需要添加公网图片 URL');
      return;
    }

    await ensureModelsLoaded('image');
    const pickedModel = selectedModel('image');
    const payload = {
      model: useImageToImage && pickedModel === 'agnes-image-2.1-flash' ? 'agnes-image-2.0-flash' : pickedModel,
      prompt,
      size: $('#imageSize').value,
      n: Math.max(1, Math.min(4, Number($('#imageCount').value) || 1))
    };
    const seed = $('#seed').value.trim();
    if (seed) payload.seed = Number(seed);
    if (useImageToImage) {
      payload.image = remoteRefs;
      payload.images = remoteRefs;
      payload.extra_body = { image: remoteRefs, images: remoteRefs };
    }

    setRunning(true);
    setQa('image', 'running', '图片生成中');
    status(`正在调用 ${payload.model} 生成图片...`);
    try {
      const data = await callAgnes('image', payload);
      const urls = extractImageUrls(data);
      if (!urls.length) throw new Error('未在响应中找到图片 URL 或 b64_json。');
      const first = urls[0];
      state.lastImageUrl = first;
      showResult('image', first);
      $('#imagePreview').innerHTML = `<img src="${first}" alt="generated image">`;
      urls.slice(0, 4).forEach((url, index) => addOutput('image', url, `Image ${index + 1}`));
      status('图片生成完成。可以继续从图片生成视频，或导出项目。');
      setQa('image', 'ok', '图片生成成功');
      toast('图片生成完成');
    } catch (error) {
      status(`图片生成失败：${error.message}`);
      setQa('image', 'fail', '图片生成失败');
      toast('生成失败');
    } finally {
      setRunning(false);
    }
  }

  async function generateVideo() {
    const prompt = makePrompt();
    if (!prompt.trim()) {
      toast('请先填写 Prompt');
      return;
    }
    const remoteRefs = state.refs.filter(ref => /^https?:\/\//i.test(ref.url)).map(ref => ref.url);
    const image = /^https?:\/\//i.test(state.lastImageUrl) ? state.lastImageUrl : remoteRefs[0];
    await ensureModelsLoaded('video');
    const payload = {
      model: selectedModel('video'),
      prompt,
      width: Number($('#videoWidth').value) || 1152,
      height: Number($('#videoHeight').value) || 768,
      num_frames: Number($('#frames').value) || 121,
      frame_rate: Number($('#fps').value) || 24
    };
    const negative = $('#negative').value.trim();
    if (negative) payload.negative_prompt = negative;
    if (image) {
      payload.image = image;
      payload.images = [image];
      payload.extra_body = { image: [image], images: [image] };
    }

    setRunning(true);
    setQa('video', 'running', '视频任务创建中');
    status('正在创建 Agnes Video V2.0 任务...');
    try {
      const created = await callAgnes('video', payload);
      const taskId = extractTaskId(created);
      if (!taskId) throw new Error('未获取到 task_id。');
      setQa('video', 'running', '视频任务已创建');
      status(`视频任务已创建：${taskId}\n正在轮询结果...`);
      for (let index = 0; index < 80; index += 1) {
        await wait(index === 0 ? 1400 : 4200);
        const data = await callAgnes('video-status', { task_id: taskId });
        const taskStatus = String(data.status || data.state || data.data?.status || '').toLowerCase();
        const progress = data.progress ?? data.data?.progress ?? '';
        status(`视频生成中：${taskStatus || 'processing'} ${progress !== '' ? progress + '%' : ''}\n任务：${taskId}`);
        if (['completed', 'complete', 'succeeded', 'success', 'finished'].includes(taskStatus)) {
          const url = extractVideoUrl(data);
          if (!url) throw new Error('视频完成，但未找到 video_url / url。');
          state.lastVideoUrl = url;
          showResult('video', url);
          $('#videoPreview').innerHTML = `<video src="${url}" muted playsinline></video>`;
          addOutput('video', url, 'Video');
          status('视频生成完成。');
          setQa('video', 'ok', '视频生成成功');
          toast('视频生成完成');
          return;
        }
        if (['failed', 'error', 'cancelled', 'canceled'].includes(taskStatus)) {
          throw new Error(data.error || data.message || '视频任务失败');
        }
      }
      status(`视频仍在生成。任务 ID：${taskId}\n稍后可用同一个 task_id 查询。`);
      setQa('video', 'running', '视频仍在生成');
    } catch (error) {
      status(`视频生成失败：${error.message}`);
      setQa('video', 'fail', '视频生成失败');
      toast('生成失败');
    } finally {
      setRunning(false);
    }
  }

  function wait(ms) {
    return new Promise(resolve => window.setTimeout(resolve, ms));
  }

  function textPreviewDataUrl(content) {
    const short = escapeHtml(String(content || '').slice(0, 120));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="260"><rect width="480" height="260" fill="#050505"/><rect x="24" y="24" width="432" height="212" rx="18" fill="#111" stroke="#262626"/><text x="44" y="62" fill="#60a5fa" font-family="Arial" font-size="18" font-weight="700">Agnes Text</text><foreignObject x="44" y="84" width="392" height="126"><div xmlns="http://www.w3.org/1999/xhtml" style="font-family:Arial;color:#d4d4d4;font-size:14px;line-height:1.5">${short}</div></foreignObject></svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  function showResult(type, url) {
    if (type === 'video') {
      $('#result').innerHTML = `<video src="${url}" controls autoplay muted playsinline></video>`;
    } else {
      $('#result').innerHTML = `<img src="${url}" alt="generated result">`;
    }
  }

  function addOutput(type, url, label) {
    state.outputs.unshift({ type, url, label });
    state.outputs = state.outputs.slice(0, 16);
    renderOutputs();
  }

  function renderOutputs() {
    if (!state.outputs.length) {
      $('#outputTray').innerHTML = '<span class="empty-output">暂无输出</span>';
      return;
    }
    $('#outputTray').innerHTML = state.outputs.map(item => {
      const media = item.type === 'video'
        ? `<video src="${item.url}" muted playsinline></video>`
        : `<img src="${item.url}" alt="${escapeHtml(item.label)}">`;
      return `<button class="dock-item" data-url="${escapeHtml(item.url)}" data-type="${item.type}">${media}<span>${escapeHtml(item.label)}</span></button>`;
    }).join('');
    $$('.dock-item').forEach(button => {
      button.addEventListener('click', () => showResult(button.dataset.type, button.dataset.url));
    });
  }

  function renderRefs() {
    $('#refs').innerHTML = state.refs.map((ref, index) => `
      <div class="asset">
        <img src="${ref.url}" alt="reference">
        <button data-index="${index}" aria-label="移除参考图">x</button>
      </div>
    `).join('');
    $$('#refs button').forEach(button => {
      button.addEventListener('click', () => {
        state.refs.splice(Number(button.dataset.index), 1);
        renderRefs();
      });
    });
  }

  function addRemoteRef() {
    const url = $('#refUrl').value.trim();
    if (!url) {
      toast('请先输入图片 URL');
      return;
    }
    if (!/^https?:\/\//i.test(url)) {
      toast('请使用公网 http/https 图片 URL');
      return;
    }
    state.refs.push({ url, remote: true });
    $('#refUrl').value = '';
    $('#imageMode').value = 'img2img';
    renderRefs();
    toast('参考图 URL 已添加');
  }

  function addLocalFiles(files) {
    Array.from(files || []).slice(0, 8).forEach(file => {
      const reader = new FileReader();
      reader.onload = () => {
        state.refs.push({ url: reader.result, remote: false });
        renderRefs();
      };
      reader.readAsDataURL(file);
    });
  }

  function exportProject() {
    const data = {
      title: $('#projectTitle').value.trim(),
      brief: getBrief(),
      prompt: $('#prompt').value.trim(),
      style: state.style,
      refs: state.refs.filter(ref => ref.remote),
      outputs: state.outputs,
      lastImageUrl: state.lastImageUrl,
      lastVideoUrl: state.lastVideoUrl,
      exportedAt: new Date().toISOString()
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'youart-agnes-workflow-project.json';
    a.click();
    URL.revokeObjectURL(a.href);
    toast('项目已导出');
  }

  async function shareProject() {
    const params = new URLSearchParams({
      brief: getBrief().slice(0, 800),
      prompt: $('#prompt').value.trim().slice(0, 1400),
      style: state.style
    });
    const url = `${location.origin}${location.pathname}#${params.toString()}`;
    await navigator.clipboard.writeText(url);
    toast('分享链接已复制，不包含 Key');
  }

  async function runCurrentMode() {
    saveLocal();
    updateNodeText();
    if (state.mode === 'text') return generateText();
    if (state.mode === 'video') return generateVideo();
    return generateImage();
  }

  async function switchAndRun(mode) {
    setMode(mode);
    await ensureModelsLoaded(mode);
    return runCurrentMode();
  }

  function setTransform() {
    canvas.style.transform = `translate(${state.pan.x}px, ${state.pan.y}px) scale(${state.zoom})`;
    $('#zoomLabel').textContent = `${Math.round(state.zoom * 100)}%`;
    requestAnimationFrame(drawEdges);
  }

  function drawEdges() {
    const html = pairs.map(([from, to]) => {
      const source = $(`[data-node="${from}"]`);
      const target = $(`[data-node="${to}"]`);
      if (!source || !target) return '';
      const sourceRect = source.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const canvasRect = canvas.getBoundingClientRect();
      const x1 = (sourceRect.right - canvasRect.left) / state.zoom;
      const y1 = (sourceRect.top + sourceRect.height / 2 - canvasRect.top) / state.zoom;
      const x2 = (targetRect.left - canvasRect.left) / state.zoom;
      const y2 = (targetRect.top + targetRect.height / 2 - canvasRect.top) / state.zoom;
      const mid = (x1 + x2) / 2;
      return `<path class="edge" d="M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}"/>`;
    }).join('');
    edges.innerHTML = html;
  }

  function bindPanZoom() {
    $('#zoomIn').addEventListener('click', () => {
      state.zoom = Math.min(1.5, state.zoom + 0.08);
      setTransform();
    });
    $('#zoomOut').addEventListener('click', () => {
      state.zoom = Math.max(0.5, state.zoom - 0.08);
      setTransform();
    });
    $('#fitBtn').addEventListener('click', () => {
      state.zoom = 0.78;
      state.pan = { x: -95, y: -92 };
      setTransform();
    });
    viewport.addEventListener('wheel', event => {
      if (event.ctrlKey || event.metaKey || event.altKey) {
        event.preventDefault();
        state.zoom = Math.max(0.5, Math.min(1.5, state.zoom + (event.deltaY < 0 ? 0.05 : -0.05)));
        setTransform();
        return;
      }
      if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
        event.preventDefault();
        if (event.shiftKey) {
          state.pan.x -= event.deltaY;
        } else {
          state.pan.x -= event.deltaX;
          state.pan.y -= event.deltaY;
        }
        setTransform();
      }
    }, { passive: false });

    let panning = false;
    let last = null;
    viewport.addEventListener('pointerdown', event => {
      if (event.target !== viewport && !event.target.classList.contains('canvas-backdrop')) return;
      panning = true;
      last = { x: event.clientX, y: event.clientY };
      viewport.setPointerCapture(event.pointerId);
    });
    viewport.addEventListener('pointermove', event => {
      if (!panning) return;
      state.pan.x += event.clientX - last.x;
      state.pan.y += event.clientY - last.y;
      last = { x: event.clientX, y: event.clientY };
      setTransform();
    });
    viewport.addEventListener('pointerup', () => {
      panning = false;
    });
  }

  function bindNodes() {
    $$('.node').forEach(node => {
      node.addEventListener('pointerdown', event => {
        if (event.button !== 0) return;
        event.stopPropagation();
        state.selected = node.dataset.node;
        $$('.node').forEach(item => item.classList.toggle('selected', item === node));
        let startX = event.clientX;
        let startY = event.clientY;
        const left = parseFloat(node.style.left);
        const top = parseFloat(node.style.top);
        node.setPointerCapture(event.pointerId);
        const move = pointerEvent => {
          node.style.left = `${left + (pointerEvent.clientX - startX) / state.zoom}px`;
          node.style.top = `${top + (pointerEvent.clientY - startY) / state.zoom}px`;
          drawEdges();
        };
        const up = () => {
          node.removeEventListener('pointermove', move);
          node.removeEventListener('pointerup', up);
        };
        node.addEventListener('pointermove', move);
        node.addEventListener('pointerup', up);
      });
    });
  }

  function bindEvents() {
    ['apiKey', 'baseUrl', 'prompt', 'projectTitle'].forEach(id => $('#' + id).addEventListener('input', saveLocal));
    $('#brief').addEventListener('input', updateNodeText);
    $('#prompt').addEventListener('input', updateNodeText);
    $('#imageMode').addEventListener('change', event => {
      state.selectedModels.image = event.target.value === 'img2img' ? 'agnes-image-2.0-flash' : 'agnes-image-2.1-flash';
      if (state.mode === 'image') populateModelSelect('image', state.models.image || FALLBACK_MODELS.image, '文档模型');
      refreshModelLabels();
    });
    $('#addRefUrlBtn').addEventListener('click', addRemoteRef);
    $('#fileInput').addEventListener('change', event => addLocalFiles(event.target.files));
    $('#exportBtn').addEventListener('click', exportProject);
    $('#shareBtn').addEventListener('click', shareProject);
    $('#runMainBtn').addEventListener('click', runCurrentMode);
    $('#runTextBtn').addEventListener('click', () => switchAndRun('text'));
    $('#runImageBtn').addEventListener('click', () => switchAndRun('image'));
    $('#runVideoBtn').addEventListener('click', () => switchAndRun('video'));
    $('#optimizeBtn').addEventListener('click', optimizePrompt);
    $('#activeModelSelect').addEventListener('change', event => {
      state.selectedModels[state.mode] = event.target.value;
      refreshModelLabels();
      setQa('models', 'ok', `${state.mode} 已选择模型`);
    });
    $('#composer').addEventListener('submit', event => {
      event.preventDefault();
      runCurrentMode();
    });
    $$('.mode-tab').forEach(button => button.addEventListener('click', () => setMode(button.dataset.mode)));
    $$('.template-card').forEach(button => {
      button.addEventListener('click', () => {
        $$('.template-card').forEach(item => item.classList.toggle('active', item === button));
        state.style = button.dataset.style;
        $('#brief').value = button.dataset.brief;
        updateNodeText();
        toast('已套用模板');
      });
    });
  }

  loadLocal();
  restoreHash();
  bindEvents();
  bindPanZoom();
  bindNodes();
  renderRefs();
  renderOutputs();
  updateNodeText();
  setTransform();
  setMode('image');
})();
