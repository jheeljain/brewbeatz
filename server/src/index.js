import { resolve } from 'node:path';
import { createPalate } from '@brewbeatz/palate';
import { createApp } from './app.js';
import { createBarista } from './barista/index.js';
import { ROOT, loadEnv, readConfig } from './config.js';
import { safeError } from './errors.js';
import { createSongs } from './songs.js';
import { createFileStorage } from './storage/file.js';
import { connectMongo } from './storage/mongo.js';
import { createWeather } from './weather.js';

function quit(message) {
  console.error(message);
  process.exit(1);
}

loadEnv();
let config;
try { config = readConfig(); } catch (err) { quit(err.message); }

async function openStorage() {
  if (!config.mongoUri) return createFileStorage({ dir: config.dataDir });
  try {
    return await connectMongo({ uri: config.mongoUri, dbName: config.mongoDb });
  } catch (err) {
    // The driver's message can contain the address, so only the kind of error is shown.
    return quit(`MONGODB_URI is set but the database could not be reached (${err.codeName ?? err.name}). `
      + 'Check the address, the password and the Atlas network access list, or remove MONGODB_URI to use file storage.');
  }
}

const storage = await openStorage().catch((err) => quit(`Storage could not be opened: ${safeError(err)}`));
const songs = createSongs({ baseUrl: config.songsBaseUrl });
const barista = createBarista({ apiKey: config.geminiKey, model: config.geminiModel });

const app = createApp({
  storage, barista, songs,
  weather: createWeather(),
  palateFactory: createPalate,
  webDist: resolve(ROOT, 'web/dist'),
  songsOrigin: config.songsBaseUrl ? new URL(config.songsBaseUrl).origin : null,
  trustProxy: config.trustProxy,
});

const server = app.listen(config.port, async (err) => {
  if (err) quit(`Could not listen on port ${config.port} (${err.code}).`);
  const count = (await songs.list()).length;
  console.log(`BrewBeatz API on port ${server.address().port}: ${storage.kind} storage, ${barista.kind} Barista, ${count} songs`);
});

let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  setTimeout(() => quit('Shutdown took too long.'), 10_000).unref();
  server.close(async () => {
    await storage.close().catch((err) => console.error(`Closing storage failed: ${safeError(err)}`));
    process.exit(0);
  });
  server.closeIdleConnections();
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
