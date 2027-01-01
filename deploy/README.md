# What has to be deployed (nothing here is live yet)

1. **Leaderboard boards** — apply `baniantree-games-boards.patch` to tgopinath/baniantree-games
   (`git apply deploy/baniantree-games-boards.patch` from that repo's root), run `npm run boards`
   (regenerates firebase/bt.rules and public/sdk/baniantree.js), deploy the Firestore rules the
   usual merged way, then redeploy the games site. Boards: `neon-style` (1–200000 points),
   `neon-streak` (1–500 wins), `neon-rating` (100–4000). Until then the game keeps a local best
   and the Ranks screen says the board is coming.
2. **The game itself** — `npx vercel deploy --prod --yes` from this repo (Vercel project
   neon-strike, not git-linked; VITE_FIREBASE_CONFIG is already set there).
3. **Firebase rules** — none needed. Nearby signalling uses the existing
   `neonStrike/rooms/{code}` rules (5-char code, host/guest write).
