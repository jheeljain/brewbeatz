// Just the collection methods mongo.js uses. Every filter and document is recorded so tests can inspect them.
const matches = (doc, filter) => Object.entries(filter).every(([k, v]) => (v?.$in ? v.$in.includes(doc[k]) : doc[k] === v));

export function fakeDb() {
  const store = {};
  const filters = [];
  const indexes = [];
  const collection = (name) => {
    const docs = (store[name] ??= []);
    const pick = (filter) => { filters.push(filter); return docs.filter((d) => matches(d, filter)); };
    const cursor = (list) => ({
      sort: (spec) => { const [k, dir] = Object.entries(spec)[0]; return cursor([...list].sort((a, b) => dir * (a[k] - b[k]))); },
      skip: (n) => cursor(list.slice(n)),
      limit: (n) => cursor(list.slice(0, n)),
      toArray: async () => structuredClone(list),
    });
    return {
      createIndex: async (keys, options) => { indexes.push({ name, keys, options }); },
      findOne: async (f) => structuredClone(pick(f)[0] ?? null),
      find: (f) => cursor(pick(f)),
      countDocuments: async (f) => pick(f).length,
      insertOne: async (doc) => { docs.push(structuredClone(doc)); },
      updateOne: async (f, { $set }, { upsert } = {}) => {
        const [doc] = pick(f);
        if (doc) Object.assign(doc, $set);
        else if (upsert) docs.push({ ...f, ...$set });
        return { modifiedCount: doc ? 1 : 0 };
      },
      deleteOne: async (f) => {
        const [doc] = pick(f);
        if (doc) docs.splice(docs.indexOf(doc), 1);
        return { deletedCount: doc ? 1 : 0 };
      },
      deleteMany: async (f) => { for (const d of pick(f)) docs.splice(docs.indexOf(d), 1); },
    };
  };
  return { collection, store, filters, indexes };
}
