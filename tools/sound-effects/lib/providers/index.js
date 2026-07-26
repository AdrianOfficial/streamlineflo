import { RequestError } from '../validate.js';
import * as elevenlabs from './elevenlabs.js';
import * as mock from './mock.js';

const PROVIDERS = { elevenlabs, mock };

export function providerName() {
  return (process.env.SFX_PROVIDER || 'elevenlabs').toLowerCase();
}

export function getProvider(name = providerName()) {
  const provider = PROVIDERS[name];
  if (!provider) {
    throw new RequestError(
      `Unknown SFX_PROVIDER "${name}". Supported: ${Object.keys(PROVIDERS).join(', ')}.`,
      500
    );
  }
  return provider;
}

/** True when the active provider has everything it needs to run. */
export function providerReady(name = providerName()) {
  if (name === 'elevenlabs') return Boolean(process.env.ELEVENLABS_API_KEY);
  return Boolean(PROVIDERS[name]);
}
