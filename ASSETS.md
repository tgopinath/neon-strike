# Asset attribution and licences

All game assets are stored locally under `public/assets/`. Nothing is loaded from external URLs at runtime.

## Original assets (CC0, made for this project)

No suitable sources were downloaded. Every graphic and sound below was created from code in this repository and can be regenerated with `npm run assets`.

| Path | Made by | Notes |
| --- | --- | --- |
| `sprites/puck.png`, `sprites/*-mallet.png`, `sprites/skins/*.png` | `scripts/gen_art.py` | 256×256 transparent PNG sprites rendered with numpy: metallic body, neon rim, glow halo, specular highlight |
| `arena/*.png` | `scripts/gen_art.py` | Glass table surface with air holes and grid. The border, centre circle and goal glow are white so they can be tinted per table theme at runtime |
| `particles/*.png` | `scripts/gen_art.py` | White glow sprites tinted at runtime. `collision-sparks.png` is a 4-frame sheet of 128 px cells |
| `backgrounds/*.webp` | `scripts/gen_art.py` | Synthwave nebula with a perspective grid |
| `ui/avatars/*.svg`, `ui/logo.svg` | `scripts/gen_art.py` | Hand-authored SVG templates |
| `audio/sfx/*.wav` | `scripts/gen-audio.mjs` | Synthesised from oscillators and noise. 16-bit PCM WAV, which plays on every mobile browser |
| `audio/music/*.wav` | `scripts/gen-audio.mjs` | Seamless synthwave loops: menu at 96 BPM, gameplay at 124 BPM |

UI icons are inline SVG paths in `src/ui/dom.ts`, also original. Animations such as the countdown, GOAL text, score pop and screen transitions are CSS or canvas-driven, so they need no frame files.

## Third-party

| Asset | Source | Licence |
| --- | --- | --- |
| Orbitron (500/700/900) | Google Fonts, via `@fontsource/orbitron` | SIL Open Font License 1.1 (`fonts/Orbitron/OFL.txt`) |
| Rajdhani (500/600/700) | Google Fonts, via `@fontsource/rajdhani` | SIL Open Font License 1.1 (`fonts/Rajdhani/OFL.txt`) |

## Validation (last run)

- Every preloaded image (24 sprites, glow textures and backgrounds), all fonts, and every locker preview (pucks, mallets, avatars) load from the production build with no 4xx or 5xx responses and no broken images.
- All 15 audio files decode with `decodeAudioData`.
- Sprites keep their transparency: they are composited over the table, and their premultiplied alpha is un-premultiplied on save.
- The 4-frame collision sheet uses equal 128 px cells, which `effects.ts` indexes by `width / frames`.
