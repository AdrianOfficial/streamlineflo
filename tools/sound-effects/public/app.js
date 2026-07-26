const $ = (id) => document.getElementById(id);

const form = $('form');
const promptEl = $('prompt');
const countEl = $('count');
const autoDurationEl = $('autoDuration');
const durationEl = $('duration');
const durationOut = $('durationOut');
const influenceEl = $('influence');
const influenceOut = $('influenceOut');
const loopEl = $('loop');
const generateBtn = $('generate');
const errorEl = $('error');
const statusEl = $('status');
const listEl = $('list');
const emptyEl = $('empty');
const resultsHead = $('resultsHead');

let busy = false;

init();

function init() {
  syncCount();
  syncDuration();
  syncInfluence();

  promptEl.addEventListener('input', syncCount);
  autoDurationEl.addEventListener('change', syncDuration);
  durationEl.addEventListener('input', syncDuration);
  influenceEl.addEventListener('input', syncInfluence);

  $('presets').addEventListener('click', (event) => {
    const chip = event.target.closest('.chip');
    if (!chip) return;
    promptEl.value = chip.textContent.trim();
    promptEl.focus();
    syncCount();
  });

  promptEl.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  form.addEventListener('submit', onSubmit);

  // Object URLs live for the page's lifetime; release them on unload.
  window.addEventListener('pagehide', releaseAll);

  loadStatus();
}

function syncCount() {
  countEl.textContent = String(promptEl.value.length);
}

function syncDuration() {
  durationEl.disabled = autoDurationEl.checked;
  durationOut.textContent = autoDurationEl.checked
    ? 'Model decides'
    : `${Number(durationEl.value).toFixed(1)}s`;
}

function syncInfluence() {
  const value = Number(influenceEl.value);
  const description = value < 0.25 ? 'more creative' : value > 0.6 ? 'literal' : 'balanced';
  influenceOut.textContent = `${value.toFixed(2)} — ${description}`;
}

async function loadStatus() {
  try {
    const response = await fetch('/api/status');
    const { provider, ready } = await response.json();
    if (ready) {
      statusEl.textContent =
        provider === 'mock'
          ? 'Provider: mock (locally synthesized placeholder audio, no API calls).'
          : `Provider: ${provider} — ready.`;
      statusEl.dataset.warn = 'false';
    } else {
      statusEl.textContent = `Provider: ${provider} — no API key configured. Add ELEVENLABS_API_KEY to .env, or set SFX_PROVIDER=mock.`;
      statusEl.dataset.warn = 'true';
    }
  } catch {
    statusEl.textContent = 'Could not reach the server.';
    statusEl.dataset.warn = 'true';
  }
}

async function onSubmit(event) {
  event.preventDefault();
  if (busy) return;

  const prompt = promptEl.value.trim();
  if (!prompt) {
    showError('Describe the sound you want first.');
    return;
  }

  const request = {
    prompt,
    duration: autoDurationEl.checked ? null : Number(durationEl.value),
    promptInfluence: Number(influenceEl.value),
    loop: loopEl.checked,
  };

  setBusy(true);
  hideError();
  const placeholder = addPlaceholder(prompt);

  try {
    const response = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    });

    if (!response.ok) {
      const { error } = await response.json().catch(() => ({}));
      throw new Error(error || `Request failed (${response.status}).`);
    }

    const blob = await response.blob();
    placeholder.replaceWith(
      buildResult({
        prompt,
        request,
        blob,
        filename: response.headers.get('x-sfx-filename') || 'sound-effect.mp3',
        elapsedMs: Number(response.headers.get('x-sfx-elapsed-ms')) || null,
      })
    );
  } catch (error) {
    placeholder.remove();
    showError(error.message);
  } finally {
    syncEmptyState();
    setBusy(false);
  }
}

function addPlaceholder(prompt) {
  const item = document.createElement('li');
  item.className = 'item pending';
  item.innerHTML = `<p class="item-prompt"></p><p class="meta"><span class="dots">Generating</span></p>`;
  item.querySelector('.item-prompt').textContent = prompt;
  listEl.prepend(item);
  syncEmptyState();
  return item;
}

function buildResult({ prompt, request, blob, filename, elapsedMs }) {
  const url = URL.createObjectURL(blob);

  const item = document.createElement('li');
  item.className = 'item';

  const title = document.createElement('p');
  title.className = 'item-prompt';
  title.textContent = prompt;

  const meta = document.createElement('p');
  meta.className = 'meta';
  const facts = [
    request.duration ? `${request.duration.toFixed(1)}s` : 'auto length',
    `influence ${request.promptInfluence.toFixed(2)}`,
    request.loop ? 'looping' : null,
    `${(blob.size / 1024).toFixed(0)} KB`,
    elapsedMs ? `${(elapsedMs / 1000).toFixed(1)}s to generate` : null,
  ].filter(Boolean);
  for (const fact of facts) {
    const span = document.createElement('span');
    span.textContent = fact;
    meta.append(span);
  }

  const audio = document.createElement('audio');
  audio.controls = true;
  audio.src = url;
  audio.loop = request.loop;
  audio.preload = 'metadata';

  const actions = document.createElement('div');
  actions.className = 'actions';

  const download = document.createElement('a');
  download.className = 'action';
  download.href = url;
  download.download = filename;
  download.textContent = 'Download';

  const again = document.createElement('button');
  again.type = 'button';
  again.className = 'action';
  again.textContent = 'Regenerate';
  again.addEventListener('click', () => {
    applySettings(request);
    form.requestSubmit();
  });

  const reuse = document.createElement('button');
  reuse.type = 'button';
  reuse.className = 'action';
  reuse.textContent = 'Edit prompt';
  reuse.addEventListener('click', () => {
    applySettings(request);
    promptEl.focus();
    promptEl.setSelectionRange(promptEl.value.length, promptEl.value.length);
  });

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'action';
  remove.textContent = 'Remove';
  remove.addEventListener('click', () => {
    URL.revokeObjectURL(url);
    item.remove();
    syncEmptyState();
  });

  actions.append(download, again, reuse, remove);
  item.append(title, meta, audio, actions);
  item.dataset.objectUrl = url;
  return item;
}

function applySettings(request) {
  promptEl.value = request.prompt;
  autoDurationEl.checked = request.duration === null;
  if (request.duration !== null) durationEl.value = String(request.duration);
  influenceEl.value = String(request.promptInfluence);
  loopEl.checked = request.loop;
  syncCount();
  syncDuration();
  syncInfluence();
}

function releaseAll() {
  for (const item of listEl.querySelectorAll('[data-object-url]')) {
    URL.revokeObjectURL(item.dataset.objectUrl);
  }
}

function syncEmptyState() {
  const hasItems = listEl.children.length > 0;
  emptyEl.hidden = hasItems;
  resultsHead.hidden = !hasItems;
}

function setBusy(value) {
  busy = value;
  generateBtn.disabled = value;
  generateBtn.textContent = value ? 'Generating…' : 'Generate sound';
}

function showError(message) {
  errorEl.textContent = message;
  errorEl.hidden = false;
}

function hideError() {
  errorEl.hidden = true;
  errorEl.textContent = '';
}
