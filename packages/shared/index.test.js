import test from 'node:test';
import assert from 'node:assert/strict';
import { BREWS, clampRecipe } from './index.js';
test('every brew is already in range', () => { for (const b of BREWS) assert.deepEqual(clampRecipe(b.recipe), b.recipe); });
test('garbage becomes a valid recipe', () => {
  for (const g of [null, 5, 'x', { speed: NaN, stems: { drums: 99 } }]) {
    const r = clampRecipe(g); assert.ok(r.speed >= 0.7 && r.speed <= 1.3); assert.ok(r.stems.drums <= 1.5);
  }
});
