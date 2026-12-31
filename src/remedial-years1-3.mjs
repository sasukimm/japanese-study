import { yearOneClozes } from './remedial-year1.mjs';
import { yearTwoClozes } from './remedial-year2.mjs';
import { yearThreeClozes } from './remedial-year3.mjs';

export const yearsOneToThreeClozes = new Map();
for (const [sourceId, ...exercise] of [...yearOneClozes, ...yearTwoClozes, ...yearThreeClozes]) {
  if (!yearsOneToThreeClozes.has(sourceId)) yearsOneToThreeClozes.set(sourceId, []);
  yearsOneToThreeClozes.get(sourceId).push(exercise);
}
