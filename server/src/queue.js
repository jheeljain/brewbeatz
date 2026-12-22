/** Runs jobs with the same key one after another; different keys run side by side. */
export function createKeyedQueue() {
  const tails = new Map();
  return function run(key, job) {
    const result = (tails.get(key) ?? Promise.resolve()).then(job);
    const tail = result.catch(() => {}).then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    tails.set(key, tail);
    return result;
  };
}
