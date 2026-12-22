import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { extname, join, sep } from 'node:path';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { clampRecipe } from '@brewbeatz/shared';
import { servedReason } from './barista/reason.js';
import { shortlist } from './barista/shortlist.js';
import { ApiError, safeError } from './errors.js';
import { createKeyedQueue } from './queue.js';
import { isUuid, parseCoordinates, parseOrder, parseRating, parseSavedRecipe, parseUserId } from './validate.js';

const RECENT_SONGS = 3;
const notFound = (what) => new ApiError(404, 'not_found', `${what} not found.`);

/**
 * @param {object} deps
 * @param {import('./storage/limits.js').Storage} deps.storage
 * @param {{ kind:'gemini'|'rules', understand:Function }} deps.barista
 * @param {{ current:Function }} deps.weather
 * @param {{ list:() => Promise<object[]> }} deps.songs
 * @param {(options:{ state?:object }) => object} deps.palateFactory   normally createPalate
 */
export function createApp({
  storage, barista, weather, songs, palateFactory,
  webDist = null, songsOrigin = null, trustProxy = 0,
  limits = { api: 240, orders: 20 }, // per address per minute
}) {
  const app = express();
  app.set('trust proxy', trustProxy);
  app.use(securityHeaders(songsOrigin));

  const queue = createKeyedQueue();
  const palateOf = async (userId) => palateFactory({ state: await storage.getPalate(userId) ?? undefined });

  const api = express.Router();
  api.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  api.get('/health', (req, res) => { res.json({ ok: true, storage: storage.kind, barista: barista.kind }); });
  api.use(limiter(limits.api));
  api.get('/songs', async (req, res) => { res.json({ songs: await songs.list() }); });

  api.use(express.json({ limit: '10kb' }));
  const user = (req, res, next) => { req.userId = parseUserId(req.get('x-user-id')); next(); };

  api.get('/weather', user, async (req, res) => { res.json(await weather.current(parseCoordinates(req.query))); });

  const ordersLimit = limiter(limits.orders);
  api.post('/orders', ordersLimit, user, async (req, res) => {
    const { userId } = req;
    const wish = parseOrder(req.body);
    const menu = await songs.list();
    if (!menu.length) throw new ApiError(503, 'no_songs', 'No songs are available yet.');
    const understood = await barista.understand(wish);
    const { mood } = understood;
    const choices = shortlist(menu, mood);

    const order = await queue(userId, async () => {
      const palate = await palateOf(userId);
      const pick = palate.choose({
        context: { mood, hour: wish.hour, weather: wish.weather },
        baristaBrewId: understood.brewId,
        songs: choices,
        recentSongIds: await storage.recentSongIds(userId, RECENT_SONGS),
        targets: understood.targets, // the Palate fits the brew to the song with the Mixer
      });
      const song = choices.find((s) => s.id === pick.songId);
      if (!song) throw new Error('The palate chose a song that was not offered');
      const recipe = clampRecipe(pick.recipe);
      const changes = Array.isArray(pick.changes) ? pick.changes : [];
      const explored = pick.explored === true;
      const id = randomUUID();
      await storage.addOrder(userId, {
        id, songId: song.id, brewId: pick.brewId, decision: pick.decision, rating: null, createdAt: new Date().toISOString(),
      });
      const reason = servedReason({ understood, brewId: pick.brewId, recipe, mood, explored });
      return { id, song, brewId: pick.brewId, recipe, changes, mood, reason, explored, targets: understood.targets, barista: understood.source };
    });
    res.status(201).json({ order });
  });

  api.post('/orders/:id/rating', user, async (req, res) => {
    const { userId, params: { id } } = req;
    const rating = parseRating(req.body);
    await queue(userId, async () => {
      const order = isUuid(id) ? await storage.getOrder(userId, id.toLowerCase()) : null;
      if (!order) throw notFound('Order');
      if (!await storage.claimRating(userId, order.id, rating)) return; // already counted
      try {
        const palate = await palateOf(userId);
        palate.learn({ decision: order.decision, reward: (rating - 1) / 4 });
        await storage.savePalate(userId, palate.toJSON());
      } catch (err) {
        await storage.releaseRating(userId, order.id).catch(() => {}); // so that a retry can count
        throw err;
      }
    });
    res.json({ ok: true });
  });

  api.get('/recipes', user, async (req, res) => { res.json({ recipes: await storage.listRecipes(req.userId) }); });

  api.post('/recipes', user, async (req, res) => {
    const { userId } = req;
    const { hour, weather: sky, orderId, ...fields } = parseSavedRecipe(req.body, await songs.list());
    const recipe = { id: randomUUID(), ...fields, createdAt: new Date().toISOString() };
    await queue(userId, async () => {
      if (!await storage.addRecipe(userId, recipe)) {
        throw new ApiError(409, 'too_many_recipes', 'Your recipe book is full. Delete one to save another.');
      }
      if (!recipe.mood) return;
      try {
        const palate = await palateOf(userId);
        // Saved from an order of the same song and brew: learn only the listener's own edits, not the Mixer's.
        const order = orderId ? await storage.getOrder(userId, orderId) : null;
        const decision = order && order.songId === recipe.songId && order.brewId === recipe.brewId ? order.decision : null;
        palate.learnRecipe({ context: { mood: recipe.mood, hour, weather: sky }, brewId: recipe.brewId, recipe: recipe.recipe, decision });
        await storage.savePalate(userId, palate.toJSON());
      } catch (err) {
        console.error(`Recipe saved, but the palate did not learn from it: ${safeError(err)}`);
      }
    });
    res.status(201).json({ recipe });
  });

  api.delete('/recipes/:id', user, async (req, res) => {
    const { userId, params: { id } } = req;
    const deleted = isUuid(id) && await queue(userId, () => storage.deleteRecipe(userId, id.toLowerCase()));
    if (!deleted) throw notFound('Recipe');
    res.status(204).end();
  });

  api.use(() => { throw notFound('Route'); });
  app.use('/api', api);
  if (webDist && existsSync(join(webDist, 'index.html'))) serveWeb(app, webDist);
  app.use(() => { throw notFound('Page'); });
  app.use(errorHandler);
  return app;
}

function securityHeaders(songsOrigin) {
  const remote = songsOrigin ? [songsOrigin] : [];
  return helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        styleSrcAttr: ["'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'", ...remote],
        mediaSrc: ["'self'", 'blob:', ...remote],
        frameAncestors: ["'none'"],
        // Would break plain http on a local network; Render already sends http to https.
        upgradeInsecureRequests: null,
      },
    },
  });
}

function limiter(max) {
  return rateLimit({
    windowMs: 60_000, limit: max, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: () => { throw new ApiError(429, 'too_many_requests', 'Too many requests. Wait a minute and try again.'); },
  });
}

function serveWeb(app, webDist) {
  const hashed = join(webDist, 'assets') + sep; // Vite puts a content hash in these names
  app.use(express.static(webDist, {
    setHeaders(res, file) {
      res.set('Cache-Control', file.startsWith(hashed) ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  }));
  // A missing file must stay a 404: an mp3 or script request must never get the HTML page.
  app.get('/{*path}', (req, res, next) => {
    if (extname(req.path) || !req.accepts('html')) return next();
    res.set('Cache-Control', 'no-cache');
    return res.sendFile('index.html', { root: webDist });
  });
}

const CLIENT_ERRORS = {
  'entity.too.large': [413, 'too_large', 'The request is too large.'],
  'entity.parse.failed': [400, 'invalid_json', 'The request is not valid JSON.'],
};

// eslint-disable-next-line no-unused-vars -- Express recognises error handlers by their four arguments
function errorHandler(err, req, res, next) {
  if (res.headersSent) { res.destroy(); return; }
  let known = err;
  if (!(err instanceof ApiError)) {
    const status = err?.status ?? err?.statusCode;
    if (CLIENT_ERRORS[err?.type]) known = new ApiError(...CLIENT_ERRORS[err.type]);
    else if (status === 404) known = notFound('Page');
    else if (status >= 400 && status < 500) known = new ApiError(status, 'bad_request', 'The request could not be read.');
    else {
      // Only the path: the query can hold coordinates.
      console.error(`${req.method} ${req.path} failed: ${safeError(err)}`);
      known = new ApiError(500, 'server_error', 'Something went wrong. Please try again.');
    }
  }
  res.status(known.status).json({ error: { code: known.code, message: known.message } });
}
