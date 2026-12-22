import { MongoClient } from 'mongodb';
import { MAX_ORDERS, MAX_RECIPES, ORDER_DAYS } from './limits.js';

/** Connects, or rejects within about 10 seconds. */
export async function connectMongo({ uri, dbName }) {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10_000, connectTimeoutMS: 10_000 });
  try {
    await client.connect();
    const db = client.db(dbName);
    await db.command({ ping: 1 });
    return await createMongoStorage({ db, close: () => client.close() });
  } catch (err) {
    await client.close().catch(() => {});
    throw err;
  }
}

/**
 * Every filter names the userId. Palate states and decisions belong to the palate, so they are kept as JSON text:
 * their keys can then never clash with MongoDB's own rules.
 * @returns {Promise<import('./limits.js').Storage>}
 */
export async function createMongoStorage({ db, close = async () => {} }) {
  const palates = db.collection('palates');
  const orders = db.collection('orders');
  const recipes = db.collection('recipes');
  await Promise.all([
    palates.createIndex({ userId: 1 }, { unique: true }),
    orders.createIndex({ userId: 1, createdAt: -1 }),
    orders.createIndex({ createdAt: 1 }, { expireAfterSeconds: ORDER_DAYS * 86_400 }),
    recipes.createIndex({ userId: 1, createdAt: -1 }),
  ]);
  const newestFirst = { createdAt: -1 };

  return {
    kind: 'mongo',
    async getPalate(userId) {
      const doc = await palates.findOne({ userId });
      return doc ? JSON.parse(doc.state) : null;
    },
    async savePalate(userId, state) {
      await palates.updateOne({ userId }, { $set: { state: JSON.stringify(state), updatedAt: new Date() } }, { upsert: true });
    },
    async addOrder(userId, { id, songId, brewId, decision, rating, createdAt }) {
      await orders.insertOne({ _id: id, userId, songId, brewId, decision: JSON.stringify(decision), rating, createdAt: new Date(createdAt) });
      const old = await orders.find({ userId }, { projection: { _id: 1 } }).sort(newestFirst).skip(MAX_ORDERS).toArray();
      if (old.length) await orders.deleteMany({ userId, _id: { $in: old.map((o) => o._id) } });
    },
    async getOrder(userId, id) {
      const o = await orders.findOne({ _id: id, userId });
      return o && {
        id: o._id, songId: o.songId, brewId: o.brewId, decision: JSON.parse(o.decision), rating: o.rating, createdAt: o.createdAt.toISOString(),
      };
    },
    async recentSongIds(userId, n) {
      const list = await orders.find({ userId }, { projection: { songId: 1 } }).sort(newestFirst).limit(n).toArray();
      return list.map((o) => o.songId);
    },
    async claimRating(userId, id, rating) {
      const res = await orders.updateOne({ _id: id, userId, rating: null }, { $set: { rating } });
      return res.modifiedCount === 1;
    },
    async releaseRating(userId, id) {
      await orders.updateOne({ _id: id, userId }, { $set: { rating: null } });
    },
    async listRecipes(userId) {
      const list = await recipes.find({ userId }).sort(newestFirst).limit(MAX_RECIPES).toArray();
      return list.map(({ _id, name, songId, brewId, recipe, mood, createdAt }) => (
        { id: _id, name, songId, brewId, recipe, mood, createdAt: createdAt.toISOString() }));
    },
    async addRecipe(userId, { id, createdAt, ...rest }) {
      if (await recipes.countDocuments({ userId }) >= MAX_RECIPES) return false;
      await recipes.insertOne({ _id: id, userId, ...rest, createdAt: new Date(createdAt) });
      return true;
    },
    async deleteRecipe(userId, id) {
      return (await recipes.deleteOne({ _id: id, userId })).deletedCount === 1;
    },
    close,
  };
}
