import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { createFileStorage } from '../src/storage/file.js';
import { MAX_ORDERS, MAX_RECIPES, ORDER_MS } from '../src/storage/limits.js';
import { createMongoStorage } from '../src/storage/mongo.js';
import { fakeDb } from './fake-mongo.js';
import { recipe, tempDir } from './helpers.js';

const at = (i) => new Date(Date.now() - 1_000_000 + i * 1000).toISOString();
const order = (i = 0) => ({ id: randomUUID(), songId: `s${i}`, brewId: 'latte', decision: { 'a.b': i, $x: 1 }, rating: null, createdAt: at(i) });
const saved = (i = 0) => ({ id: randomUUID(), name: `r${i}`, songId: 's', brewId: 'latte', recipe: recipe(), mood: null, createdAt: at(i) });

const makers = {
  file: async (t) => createFileStorage({ dir: await tempDir(t) }),
  mongo: async () => createMongoStorage({ db: fakeDb() }),
};
for (const [kind, make] of Object.entries(makers)) {
  test(`${kind}: orders, ratings, recipes and palate, each kept per user`, async (t) => {
    const s = await make(t);
    const [a, b] = [randomUUID(), randomUUID()];
    assert.equal(s.kind, kind);
    assert.equal(await s.getPalate(a), null);
    await s.savePalate(a, { version: 1, 'x.y': [1] });
    assert.deepEqual(await s.getPalate(a), { version: 1, 'x.y': [1] });
    assert.equal(await s.getPalate(b), null);

    const o = order();
    await s.addOrder(a, o);
    assert.deepEqual(await s.getOrder(a, o.id), o);
    assert.equal(await s.getOrder(b, o.id), null);
    assert.equal(await s.claimRating(b, o.id, 5), false);
    assert.equal(await s.claimRating(a, o.id, 4), true);
    assert.equal(await s.claimRating(a, o.id, 5), false);
    assert.equal((await s.getOrder(a, o.id)).rating, 4);
    await s.releaseRating(a, o.id);
    assert.equal(await s.claimRating(a, o.id, 5), true);

    const [r1, r2] = [saved(1), saved(2)];
    await s.addRecipe(a, r1);
    await s.addRecipe(a, r2);
    assert.deepEqual(await s.listRecipes(a), [r2, r1]);
    assert.deepEqual(await s.listRecipes(b), []);
    assert.equal(await s.deleteRecipe(b, r1.id), false);
    assert.equal(await s.deleteRecipe(a, r1.id), true);
    assert.deepEqual(await s.listRecipes(a), [r2]);
  });

  test(`${kind}: caps recipes and drops the oldest orders`, async (t) => {
    const s = await make(t);
    const u = randomUUID();
    for (let i = 0; i < MAX_RECIPES; i += 1) assert.equal(await s.addRecipe(u, saved(i)), true);
    assert.equal(await s.addRecipe(u, saved(99)), false);
    const orders = Array.from({ length: MAX_ORDERS + 2 }, (_, i) => order(i));
    for (const o of orders) await s.addOrder(u, o);
    assert.equal(await s.getOrder(u, orders[1].id), null);
    assert.ok(await s.getOrder(u, orders[2].id));
    assert.deepEqual(await s.recentSongIds(u, 2), [`s${MAX_ORDERS + 1}`, `s${MAX_ORDERS}`]);
  });
}

test('mongo: every filter names the user, and the indexes exist', async () => {
  const db = fakeDb();
  const s = await createMongoStorage({ db });
  const u = randomUUID();
  const o = order();
  await s.addOrder(u, o); await s.getOrder(u, o.id); await s.recentSongIds(u, 3); await s.claimRating(u, o.id, 3);
  await s.releaseRating(u, o.id); await s.savePalate(u, {}); await s.getPalate(u); await s.addRecipe(u, saved());
  await s.listRecipes(u); await s.deleteRecipe(u, 'x');
  assert.ok(db.filters.length >= 10);
  assert.ok(db.filters.every((f) => f.userId === u));
  assert.ok(db.indexes.some((i) => i.name === 'orders' && i.options?.expireAfterSeconds));
  assert.ok(db.indexes.some((i) => i.name === 'palates' && i.options?.unique));
});

test('file: data survives a restart, even with many changes at once', async (t) => {
  const dir = await tempDir(t);
  const s = await createFileStorage({ dir });
  const users = Array.from({ length: 30 }, () => randomUUID());
  await Promise.all(users.map((u, i) => s.savePalate(u, { i })));
  const again = await createFileStorage({ dir });
  assert.deepEqual(await Promise.all(users.map((u) => again.getPalate(u))), users.map((_, i) => ({ i })));
  assert.deepEqual(await readdir(dir), ['brewbeatz.json']);
});

test('file: a damaged file is moved aside and kept', async (t) => {
  t.mock.method(console, 'warn', () => {});
  for (const broken of ['{"version":1,"us', '[]', '{"version":1,"users":{"a":{}}}', '']) {
    const dir = await tempDir(t);
    await writeFile(join(dir, 'brewbeatz.json'), broken);
    const s = await createFileStorage({ dir });
    await s.savePalate('u', { ok: 1 });
    const files = await readdir(dir);
    const aside = files.find((f) => f.includes('corrupt'));
    assert.equal(await readFile(join(dir, aside), 'utf8'), broken);
    assert.deepEqual(await (await createFileStorage({ dir })).getPalate('u'), { ok: 1 });
  }
});

test('file: old orders expire', async (t) => {
  const dir = await tempDir(t);
  const o = order();
  await (await createFileStorage({ dir })).addOrder('u', o);
  const later = await createFileStorage({ dir, now: () => Date.now() + ORDER_MS });
  assert.equal(await later.getOrder('u', o.id), null);
});
