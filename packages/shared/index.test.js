import test from 'node:test';
import assert from 'node:assert/strict';
import { BREWS, clampRecipe } from './index.js';
test('every brew is already in range', () => { for (const b of BREWS) assert.deepEqual(clampRecipe(b.recipe), b.recipe); });
test('garbage becomes a valid recipe', () => {
  for (const g of [null, 5, 'x', { speed: NaN, stems: { drums: 99 } }]) {
    const r = clampRecipe(g); assert.ok(r.speed >= 0.7 && r.speed <= 1.3); assert.ok(r.stems.drums <= 1.5);
  }
});
test('targets are always complete and in range', async () => {
  const { TARGETS, clampTargets } = await import('./index.js');
  assert.deepEqual(clampTargets(null), Object.fromEntries(TARGETS.map((k) => [k, 0.5])));
  assert.deepEqual(clampTargets({ energy: 1.04, positivity: -0.2, focus: 0.333, space: NaN, vocals: '1', extra: 3 }),
    { energy: 1, positivity: 0, focus: 0.33, space: 0.5, vocals: 0.5 });
});
