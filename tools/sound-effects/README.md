# Sound Effects Studio

> **Standalone tool.** This lives inside the StreamlineFlo site repo for
> convenience, but it is a separate Node app with its own server. It is not part
> of the Vite build and is not deployed with the site — `vite build` only reads
> the root `index.html` and `src/`, and `eslint .` only matches `**/*.{ts,tsx}`.
> Run it from this directory.
>
> It needs a server because the ElevenLabs API key has to stay server-side.
> Turning it into a page on the public site would mean deploying this server
> somewhere and pointing the page at it — putting the key in the browser would
> expose it to every visitor.

A small web tool that turns a text prompt into a downloadable sound effect.
Type *"heavy wooden door slamming shut in a stone hallway"*, get a `.mp3` you can
drop into a game, a video, or a UI.

Zero npm dependencies — it runs on the Node standard library.

## Quick start

```bash
cp .env.example .env      # add your ELEVENLABS_API_KEY
npm start                 # http://localhost:3000
```

No API key handy? Run the offline provider to click through the whole UI:

```bash
SFX_PROVIDER=mock npm start
```

## What you can control

| Control | Meaning |
| --- | --- |
| **Prompt** | What the sound is. Describe the source, the material, and the space — *"sword unsheathing, metallic ring, close mic"* beats *"sword"*. Up to 450 characters. |
| **Duration** | 0.5–30 seconds, or **Auto** to let the model pick a length that fits the prompt. |
| **Prompt influence** | 0–1. Low is more creative and varied; high follows the prompt literally. Defaults to 0.3. |
| **Seamless loop** | Makes the clip loop without a seam — good for ambiences, engines, and rain. Requires the `eleven_text_to_sound_v2` model. |

Each result gets an inline player, a download button, and **Regenerate** — same
prompt, new take, since these models are non-deterministic and take three are
often better than take one.

## Configuration

All settings are environment variables, read from `.env` or the ambient
environment. See `.env.example`.

| Variable | Default | Notes |
| --- | --- | --- |
| `SFX_PROVIDER` | `elevenlabs` | `elevenlabs` or `mock`. |
| `ELEVENLABS_API_KEY` | — | Required for the `elevenlabs` provider. |
| `ELEVENLABS_MODEL_ID` | `eleven_text_to_sound_v2` | Looping requires v2. |
| `ELEVENLABS_OUTPUT_FORMAT` | `mp3_44100_128` | Also accepts `pcm_*`, `opus_*`, `ulaw_*`. |
| `PORT` | `3000` | |

## HTTP API

The browser UI is a client of a plain JSON API you can also call directly.

**`POST /api/generate`** → audio bytes

```bash
curl -X POST localhost:3000/api/generate \
  -H 'content-type: application/json' \
  -d '{"prompt":"distant thunder rolling over a valley","duration":4,"promptInfluence":0.3,"loop":false}' \
  --output thunder.mp3
```

| Field | Type | Default |
| --- | --- | --- |
| `prompt` | string, required | — |
| `duration` | number or `null` (auto) | `null` |
| `promptInfluence` | number, 0–1 | `0.3` |
| `loop` | boolean | `false` |

Responses carry `x-sfx-filename` (a slug derived from the prompt),
`x-sfx-provider`, and `x-sfx-elapsed-ms`. Errors come back as
`{"error": "..."}` with a matching status — `400` for a bad request, `401`/`429`
passed through from the provider, `503` when no API key is configured.

**`GET /api/status`** → `{ provider, ready, limits }`, used by the UI to warn
about a missing key before you hit Generate.

## Providers

`lib/providers/` holds one module per backend, each exporting
`generate(request, { signal })` and returning `{ audio, contentType, extension }`.

- **`elevenlabs`** — the real thing, via the [text-to-sound-effects API](https://elevenlabs.io/docs/api-reference/text-to-sound-effects/convert).
- **`mock`** — synthesizes a placeholder WAV locally from a handful of keyword
  profiles. It is not a model; it exists so the UI, the API, and the tests can
  run with no key and no network. Different prompts do produce different audio,
  but it will not sound like what you asked for.

Adding a provider means dropping in a module and registering it in
`lib/providers/index.js`.

## Notes

- Generation requests are rate limited to 20/minute per IP, in memory. It's a
  guard against a runaway tab burning API credits, not a real quota system —
  put something durable in front if you deploy this behind more than one process.
- If the browser navigates away mid-request, the provider call is aborted.
- Generated audio is never written to disk; it's streamed to the browser and held
  as an object URL until you download it or reload the page.

## Tests

```bash
npm test
```

Covers request validation, filename slugging, rate limiting, and full HTTP
round-trips against the server using the mock provider.
