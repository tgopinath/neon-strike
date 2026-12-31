// Generates public/daily/puzzles.json: one solver-verified Daily Shot puzzle
// per day, tuned to a weekday difficulty curve. Usage:
//   npx tsx scripts/gen-daily.ts [days=400]
import { writeFileSync } from 'node:fs';
import { generate, verify, decodeFrames } from '../shared/daily';

const days = Number(process.argv[2] ?? 400);
const out = [];
const t0 = Date.now();
for (let d = 1; d <= days; d++) {
  const p = generate(d);
  const check = verify(p, decodeFrames(p.sol)!);
  if (!check.ok) throw new Error(`Day ${d}: stored solution does not verify`);
  out.push(p);
  if (d % 25 === 0) console.log(`day ${d}/${days}  ${Math.round((Date.now() - t0) / 1000)}s`);
}
writeFileSync(new URL('../public/daily/puzzles.json', import.meta.url), JSON.stringify(out));
console.log(`wrote ${out.length} puzzles`);
