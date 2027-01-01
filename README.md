# NEON STRIKE

A futuristic neon air hockey game for phones, tablets and desktop browsers. You can play the AI at six difficulty levels, play a friend on the same device, play online through an authoritative server, enter a knockout tournament, or practise.

## Quick start

```bash
npm install
npm run server        # game server: http://localhost:8787 (WebSocket at /ws)
npm run dev           # client: http://localhost:5199 (talks to :8787 automatically)
```

Open the client on your phone using the LAN address that Vite prints (for example `http://192.168.1.20:5199`). Online play then uses `192.168.1.20:8787`.

**Production (one host):**

```bash
npm run build         # type-check and build the client into dist/
npm run server        # serves dist/ and the WebSocket on the same port ($PORT, default 8787)
```

The client can also be deployed as a static site (Vercel, Netlify and so on) separately from the server. In that case, build with `VITE_SERVER_URL=https://your-game-server.example.com npm run build`, or set the address in-game under **Settings → Game server**.

### Other scripts

| Command | What it does |
| --- | --- |
| `npm test` | Headless physics checks, then `scripts/features-test.ts` (power-ups, online room stream, nearby helpers, translations, classic-physics fingerprint) |
| `npx tsx scripts/sim-test.ts` | AI vs AI matches at every difficulty: checks that matches finish, nothing stalls, and harder levels win |
| `npx tsx scripts/server-test.ts` | Authoritative room logic: goals, win, Elo, rematch, disconnect/reconnect, forfeit |
| `npm run assets` | Regenerates all art (Python + Pillow + numpy) and audio (Node) |

## Features beyond classic air hockey

| Feature | Where | How it works |
| --- | --- | --- |
| **Daily Shot** | Home → Daily Shot (`#/shot`) | One trick-shot puzzle a day, same for everyone, 3 tries, 4-second shot clock. Shots are recorded as 30 Hz mallet targets, so a result shares as a short replay link (`#/shot?d=N&r=…`) that anyone's browser re-simulates and verifies. Daily board in Firebase (`neonStrike/daily/{day}/{uid}`, write-once). |
| **Arena mutators** | Home → Arena (`#/arena`) | Warp Gates, Gravity Well, Centre Blocker, Shrinking Goals, 3-Puck Chaos, Ice Table, Fog of War. Three are featured each week (1.5× rewards); pick one or two. |
| **Rivals + Shadow** | Home → Rivals (`#/rivals`) | Turtle, Striker and Trickster personalities on any skill level, plus your Shadow: an AI built from how you play (depth, push-ups, hand and shot speed, bank rate), updated after every match. |
| **Beat Strike** | Home → Beat Strike (`#/beat`) | A synthesized 124 BPM groove; hits within ±110 ms of a beat raise your goal value up to ×4. |
| **Party: Phone + Phone** | Home → Party (`#/party`) | An online room where each phone draws only its own half; lay the phones top to top. Pair by QR. |
| **Party: TV Table** | `#/party-tv` (host) and `#/pad` (phones) | A TV or laptop runs the match (landscape view rotates the table); up to four phones join by QR as mallets: 1v1, 2v1, 2v2, or one player vs the computer. |
| **Style points** | Every match | Bank shots, multi-banks, warp shots, rockets (70+ km/h), long shots, saves, clutch saves; a ×1–×5 combo. Style earns bonus coins. |
| **Strike Cam** | Every match | The winning goal replays in slow motion with a long trail; **Save clip** records it (MediaRecorder) and opens the share sheet. |
| **Match stats** | Results → Stats | Shots, saves, save %, top and average shot speed, a shot-speed timeline and a heatmap of where you hit from. |
| **Power-ups** | Play / Local / Create room / Nearby → Power-ups | Orbs on the centre band every 7–11 s: Big mallet (8 s), Split puck (10 s), Freeze opponent (2.2 s, then 3 s immunity), Magnet (6 s, own half). The last player to touch the puck collects; one power each; a goal clears all. Rules in `shared/powerups.ts`, run by the match authority (device, online host, Node server), so online play is fair. Quick match stays classic. |
| **Global leaderboards** | Ranks → Global boards | Shared Baniantree SDK boards `neon-style`, `neon-streak`, `neon-rating` (see `deploy/`). |
| **Nearby** | Multiplayer → Nearby (`#/nearby`) | Two phones on the same Wi-Fi link directly over WebRTC data channels after a QR/code handshake through `neonStrike/rooms/{code}` (deleted once linked). The host phone runs the match; LAN round trip is a few ms. No TURN relay. Friendly, unrated. |
| **Languages** | Settings → Language | English plus 17 machine-written translations (Tamil, Hindi, Telugu, Kannada, Malayalam, Bengali, Marathi, Spanish, Portuguese, French, Indonesian, Arabic RTL, Chinese, Japanese, German, Russian, Korean), loaded on demand. |
| **Accessibility** | Settings | Colour palettes for red–green and blue–yellow colour blindness and high contrast; haptic strength; left-handed HUD. Haptics scale with impact on Android; iOS 18+ gets light ticks. |

Daily puzzles are generated offline and shipped as `public/daily/puzzles.json` (400 days from 2026-12-15). Each one is checked by a solver and tuned to a weekday difficulty curve (Monday easy, Sunday brutal):

```bash
npx tsx scripts/gen-daily.ts 400   # about 8 minutes
```

## Architecture

```
shared/        Code that runs on both client and server
  constants.ts   table geometry and physics tuning
  physics.ts     deterministic fixed-step physics (120 Hz)
  protocol.ts    WebSocket message types
server/        Node WebSocket server (authoritative)
  index.ts       HTTP + WS, rooms, quick-match queue, resume tokens, static hosting
  room.ts        one match: runs physics, scores goals, decides results
  leaderboard.ts Elo ratings and weekly/monthly tallies (data/leaderboard.json)
src/
  game/          rendering and gameplay (no DOM UI)
    renderer.ts    Canvas 2D, DPR scaling, cached static arena layer, interpolation
    effects.ts     pooled particles, shockwaves, hit flashes, screen shake
    match.ts       LocalMatch (offline rules) and OnlineMatch (snapshot interpolation)
    ai.ts          predictive AI (6 levels)
    input.ts       multitouch: each finger is bound to the half it lands in
    assets.ts      preloading and cached runtime tinting
  audio/         Web Audio manager: buses, voice limits, impact pitch, mobile unlock
  progression/   profile, XP and levels, coins, achievements, daily rewards, cosmetics
  net/           WebSocket client with auto-reconnect and resume
  ui/            app shell, router, screens, game HUD and overlays
  core/          storage, settings, i18n (English + 17 machine-written locales in core/locales)
```

**Why not React Native, Phaser or Matter.js?** The game ships as an installable PWA built with TypeScript and Vite, rendered on a plain Canvas 2D layer. That keeps input latency low and the bundle small (about 34 KB of gzipped JS). It runs on every phone browser, and a WebView wrapper (Capacitor, or Expo with `react-native-webview`) can ship it to app stores unchanged. Air hockey has only three bodies, so a custom engine beats Matter.js. It provides continuous collision detection between the puck and fast mallets, closest-point goal jambs, and kinematic mallets. The same file runs unchanged on the server, which keeps online play authoritative.

### Physics

- Fixed 120 Hz step with render interpolation. The step is decoupled from the display frame rate.
- **Continuous collision detection**: a swept circle-vs-circle test in the mallet's frame finds the exact time of impact, so a fast flick never passes through the puck. Per-step puck travel is capped below the puck radius, so walls can't be tunnelled either.
- The impact response reflects the *relative* velocity about the contact normal. The bounce angle therefore depends on where the puck is struck and on the mallet's velocity, and driven hits add pace.
- Spin comes from tangential slip. It bends the path slightly and grips the rails on bounces.
- Exponential "air cushion" damping, a speed cap, and de-penetration that moves the **mallet** rather than the puck, so the puck can't be pinned inside a wall.
- Goals are detected only once the puck fully crosses the line between the posts. Posts and the goal mouth are real colliders.

### Online multiplayer

- Clients send only mallet targets, about 60 times a second. The server runs the physics at 120 Hz, streams snapshots at 30 Hz, and alone decides goals, scores, results and ratings.
- Each client renders itself at the bottom; player 2's view is mirrored. The local mallet is drawn at the finger for zero perceived lag. The puck and opponent are interpolated about 90 ms behind real time.
- Rooms use 5-character codes, an invite link (`#/online?room=CODE`, through the native share sheet when available), and a quick-match queue.
- Reconnecting: if a socket drops, the match pauses and the client retries with a resume token. Reloading the app mid-match rejoins it. A player who stays away for more than 20 seconds forfeits.
- After a match, both players must vote for a rematch.

## Game modes

| Mode | Details |
| --- | --- |
| vs Computer | Beginner, Easy, Medium, Hard, Expert, Impossible. First to 5, 7, 10 or 15; optional 2, 3 or 5 minute timer; optional sudden-death overtime |
| Local 2P | One device, two fingers; each player is limited to their own half; the top HUD is flipped |
| Online | Quick match, create room, join by code, invite link, rematch, Elo rating |
| Practice | No timer, reset the puck, puck speed 0.5×–1.6×, stationary or moving AI |
| Tournament | 8-player knockout: Medium, then Hard, then Expert; coins per round and a champion trophy |

## Data and accounts

Profile, settings, coins and unlocks are stored on the device through `src/core/storage.ts`. All persistence goes through that one module, so moving to Supabase or Firebase auth only means swapping its implementation. Ratings and leaderboards live on the game server and are built only from server-validated online matches. Single-player results never reach the server, so they can't inflate the rankings.

## Assets

Every graphic and sound was generated originally for this project by `scripts/gen_art.py` and `scripts/gen-audio.mjs`, and is released as CC0. The only third-party assets are the Orbitron and Rajdhani fonts (SIL OFL). See [ASSETS.md](ASSETS.md).
