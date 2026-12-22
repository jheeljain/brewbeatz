import { mkdir, open, readFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { MAX_ORDERS, MAX_RECIPES, ORDER_MS } from './limits.js';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function check(data) {
  if (!isObject(data) || data.version !== 1 || !isObject(data.users)) throw new Error('unexpected shape');
  for (const u of Object.values(data.users)) {
    if (!isObject(u) || !Array.isArray(u.orders) || !Array.isArray(u.recipes)) throw new Error('unexpected shape');
  }
  return data.users;
}

/** Everything in one JSON file, held in memory. Meant for one process with a modest number of users.
 * @returns {Promise<import('./limits.js').Storage>} */
export async function createFileStorage({ dir, now = Date.now }) {
  const file = join(dir, 'brewbeatz.json');
  await mkdir(dir, { recursive: true });

  let users = new Map();
  let text = null;
  try {
    text = await readFile(file, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err; // unreadable is not the same as damaged: do not start over
  }
  if (text !== null) {
    try {
      users = new Map(Object.entries(check(JSON.parse(text))));
    } catch {
      const aside = join(dir, `brewbeatz.corrupt-${now()}.json`);
      await rename(file, aside);
      console.warn(`The data file was damaged. It was moved to ${aside} and a new one was started.`);
    }
  }

  const fresh = (orders) => orders.filter((o) => now() - Date.parse(o.createdAt) < ORDER_MS).slice(-MAX_ORDERS);
  for (const u of users.values()) u.orders = fresh(u.orders);

  async function write() {
    const temp = `${file}.tmp`;
    const handle = await open(temp, 'w', 0o600);
    try {
      await handle.writeFile(JSON.stringify({ version: 1, users: Object.fromEntries(users) }));
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temp, file);
  }

  // One write at a time. Changes made while one is running share the next.
  let running = Promise.resolve();
  let waiting = null;
  function save() {
    waiting ??= running.then(() => {
      waiting = null;
      const job = write();
      running = job.catch(() => {});
      return job;
    });
    return waiting;
  }

  const find = (userId) => users.get(userId);
  const ensure = (userId) => {
    if (!users.has(userId)) users.set(userId, { palate: null, orders: [], recipes: [] });
    return users.get(userId);
  };
  const orderOf = (userId, id) => find(userId)?.orders.find((o) => o.id === id);
  const copy = (v) => structuredClone(v);

  return {
    kind: 'file',
    async getPalate(userId) { return copy(find(userId)?.palate ?? null); },
    async savePalate(userId, state) { ensure(userId).palate = copy(state); await save(); },
    async addOrder(userId, order) {
      const u = ensure(userId);
      u.orders = fresh([...u.orders, copy(order)]);
      await save();
    },
    async getOrder(userId, id) { return copy(orderOf(userId, id) ?? null); },
    async recentSongIds(userId, n) { return (find(userId)?.orders ?? []).slice(-n).reverse().map((o) => o.songId); },
    async claimRating(userId, id, rating) {
      const order = orderOf(userId, id);
      if (!order || order.rating !== null) return false;
      order.rating = rating;
      await save();
      return true;
    },
    async releaseRating(userId, id) {
      const order = orderOf(userId, id);
      if (order) { order.rating = null; await save(); }
    },
    async listRecipes(userId) { return copy([...(find(userId)?.recipes ?? [])].reverse()); },
    async addRecipe(userId, recipe) {
      const u = ensure(userId);
      if (u.recipes.length >= MAX_RECIPES) return false;
      u.recipes.push(copy(recipe));
      await save();
      return true;
    },
    async deleteRecipe(userId, id) {
      const u = find(userId);
      const i = u?.recipes.findIndex((r) => r.id === id) ?? -1;
      if (i < 0) return false;
      u.recipes.splice(i, 1);
      await save();
      return true;
    },
    async close() { await (waiting ?? running); },
  };
}
