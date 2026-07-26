/**
 * Offline provider: synthesizes a placeholder WAV locally so the UI can be
 * exercised without an API key or network access. It is deliberately crude —
 * it derives a few sound characteristics from keywords in the prompt so
 * different prompts produce audibly different results, but it is not a model.
 */

const SAMPLE_RATE = 22050;

const KEYWORD_PROFILES = [
  { match: /rain|wind|water|wave|ocean|static|hiss|crowd|fire|steam/, noise: 0.95, baseHz: 220, sweep: 0.9, attack: 0.25, decay: 0.9 },
  { match: /explos|thunder|boom|crash|slam|impact|door|punch|smash/, noise: 0.8, baseHz: 70, sweep: 0.35, attack: 0.005, decay: 0.25 },
  { match: /beep|chime|bell|ping|ui|notification|coin|sparkle|magic/, noise: 0.05, baseHz: 880, sweep: 1.6, attack: 0.01, decay: 0.35 },
  { match: /engine|motor|drone|hum|machine|robot|siren/, noise: 0.35, baseHz: 110, sweep: 1.05, attack: 0.15, decay: 0.95 },
];

const DEFAULT_PROFILE = { noise: 0.5, baseHz: 320, sweep: 0.8, attack: 0.02, decay: 0.5 };

function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function profileFor(prompt) {
  const lower = prompt.toLowerCase();
  const found = KEYWORD_PROFILES.find((p) => p.match.test(lower));
  return found ?? DEFAULT_PROFILE;
}

export async function generate({ prompt, duration, promptInfluence, loop }) {
  const seconds = duration ?? 2.5;
  const profile = profileFor(prompt);
  const seed = hash(prompt);
  // Prompt influence nudges the tone away from the generic default.
  const detune = 1 + ((seed % 200) / 1000) * (0.5 + promptInfluence);
  const totalSamples = Math.floor(SAMPLE_RATE * seconds);

  const samples = new Float32Array(totalSamples);
  let phase = 0;
  let rng = seed || 1;

  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / totalSamples;
    rng = (Math.imul(rng, 1103515245) + 12345) >>> 0;
    const noise = (rng / 0xffffffff) * 2 - 1;

    const freq = profile.baseHz * detune * (1 + (profile.sweep - 1) * t);
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const tone = Math.sin(phase) * 0.6 + Math.sin(phase * 2) * 0.2;

    const attack = Math.min(1, (t * seconds) / Math.max(profile.attack, 1e-4));
    // Looping effects hold a steady level so the ends splice together cleanly.
    const decay = loop ? 1 : Math.exp(-t / Math.max(profile.decay, 1e-3));
    const envelope = attack * decay;

    samples[i] = (noise * profile.noise + tone * (1 - profile.noise)) * envelope * 0.8;
  }

  if (loop) applyLoopCrossfade(samples);

  return { audio: encodeWav(samples), contentType: 'audio/wav', extension: 'wav' };
}

/** Fades the head and tail into each other so a looped clip has no click. */
function applyLoopCrossfade(samples) {
  const fade = Math.min(Math.floor(SAMPLE_RATE * 0.05), Math.floor(samples.length / 2));
  for (let i = 0; i < fade; i += 1) {
    const g = i / fade;
    const head = samples[i];
    const tail = samples[samples.length - fade + i];
    samples[i] = head * g + tail * (1 - g);
    samples[samples.length - fade + i] = tail * (1 - g) + head * g;
  }
}

function encodeWav(samples) {
  const header = Buffer.alloc(44);
  const dataBytes = samples.length * 2;

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataBytes, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // format: PCM
  header.writeUInt16LE(1, 22); // channels
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28); // byte rate
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write('data', 36);
  header.writeUInt32LE(dataBytes, 40);

  const data = Buffer.alloc(dataBytes);
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    data.writeInt16LE(Math.round(clamped * 32767), i * 2);
  }

  return Buffer.concat([header, data]);
}
