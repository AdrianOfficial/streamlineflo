import { RequestError } from '../validate.js';

const API_URL = 'https://api.elevenlabs.io/v1/sound-generation';

const FORMAT_CONTENT_TYPES = {
  mp3: 'audio/mpeg',
  pcm: 'audio/wav',
  ulaw: 'audio/basic',
  opus: 'audio/ogg',
};

function contentTypeFor(outputFormat) {
  const codec = String(outputFormat).split('_')[0];
  return FORMAT_CONTENT_TYPES[codec] ?? 'audio/mpeg';
}

function extensionFor(outputFormat) {
  const codec = String(outputFormat).split('_')[0];
  if (codec === 'pcm' || codec === 'ulaw') return 'wav';
  if (codec === 'opus') return 'ogg';
  return 'mp3';
}

/**
 * Text-to-sound-effects via the ElevenLabs sound generation API.
 * Returns { audio: Buffer, contentType: string, extension: string }.
 */
export async function generate({ prompt, duration, promptInfluence, loop }, { signal } = {}) {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) {
    throw new RequestError(
      'ELEVENLABS_API_KEY is not set. Add it to .env, or set SFX_PROVIDER=mock to try the app without a key.',
      503
    );
  }

  const outputFormat = process.env.ELEVENLABS_OUTPUT_FORMAT || 'mp3_44100_128';
  const url = `${API_URL}?output_format=${encodeURIComponent(outputFormat)}`;

  const payload = {
    text: prompt,
    model_id: process.env.ELEVENLABS_MODEL_ID || 'eleven_text_to_sound_v2',
    prompt_influence: promptInfluence,
    loop,
  };
  if (duration !== null) payload.duration_seconds = duration;

  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'content-type': 'application/json',
        accept: contentTypeFor(outputFormat),
      },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (cause) {
    throw new RequestError(`Could not reach the ElevenLabs API: ${cause.message}`, 502);
  }

  if (!response.ok) {
    const detail = await readError(response);
    // Surface auth/quota/rate-limit statuses as-is so the UI can explain them properly.
    const status = [401, 403, 422, 429].includes(response.status) ? response.status : 502;
    throw new RequestError(`ElevenLabs returned ${response.status}: ${detail}`, status);
  }

  const audio = Buffer.from(await response.arrayBuffer());
  if (audio.length === 0) {
    throw new RequestError('ElevenLabs returned an empty audio response.', 502);
  }

  return {
    audio,
    contentType: response.headers.get('content-type') || contentTypeFor(outputFormat),
    extension: extensionFor(outputFormat),
  };
}

async function readError(response) {
  try {
    const text = await response.text();
    if (!text) return response.statusText || 'no details';
    try {
      const json = JSON.parse(text);
      const detail = json.detail ?? json.error ?? json;
      if (typeof detail === 'string') return detail;
      return detail.message ?? JSON.stringify(detail);
    } catch {
      return text.slice(0, 300);
    }
  } catch {
    return response.statusText || 'no details';
  }
}
