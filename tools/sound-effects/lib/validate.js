export const LIMITS = {
  promptMaxLength: 450,
  durationMin: 0.5,
  durationMax: 30,
};

export class RequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'RequestError';
    this.status = status;
  }
}

/**
 * Normalizes and validates the payload coming from the browser.
 * Returns a plain object that providers can consume directly.
 */
export function parseGenerateRequest(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new RequestError('Request body must be a JSON object.');
  }

  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  if (!prompt) {
    throw new RequestError('A prompt is required, e.g. "heavy wooden door slamming shut".');
  }
  if (prompt.length > LIMITS.promptMaxLength) {
    throw new RequestError(`Prompt must be ${LIMITS.promptMaxLength} characters or fewer.`);
  }

  // `duration` is optional: omitting it lets the model pick a length that fits the prompt.
  let duration = null;
  if (body.duration !== undefined && body.duration !== null && body.duration !== '') {
    duration = Number(body.duration);
    if (!Number.isFinite(duration)) {
      throw new RequestError('Duration must be a number of seconds.');
    }
    duration = Math.round(duration * 10) / 10;
    if (duration < LIMITS.durationMin || duration > LIMITS.durationMax) {
      throw new RequestError(
        `Duration must be between ${LIMITS.durationMin} and ${LIMITS.durationMax} seconds.`
      );
    }
  }

  let promptInfluence = body.promptInfluence === undefined ? 0.3 : Number(body.promptInfluence);
  if (!Number.isFinite(promptInfluence) || promptInfluence < 0 || promptInfluence > 1) {
    throw new RequestError('Prompt influence must be between 0 and 1.');
  }
  promptInfluence = Math.round(promptInfluence * 100) / 100;

  // Looping is only supported by eleven_text_to_sound_v2; the API rejects it
  // for other models rather than silently ignoring it.
  const loop = body.loop === true || body.loop === 'true';

  return { prompt, duration, promptInfluence, loop };
}
