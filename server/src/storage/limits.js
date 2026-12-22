export const MAX_RECIPES = 50;      // per user
export const MAX_ORDERS = 200;      // per user; the oldest go first
export const ORDER_DAYS = 90;
export const ORDER_MS = ORDER_DAYS * 86_400_000;

/**
 * The storage interface. Every per-user method takes the userId first and never sees another user's data.
 * Callers run one user's changes one at a time (see queue.js).
 *
 * @typedef {{ id:string, songId:string, brewId:string, decision:object, rating:number|null, createdAt:string }} Order
 * @typedef {{ id:string, name:string, songId:string, brewId:string, recipe:object, mood:string|null, createdAt:string }} SavedRecipe
 * @typedef {object} Storage
 * @property {'file'|'mongo'} kind
 * @property {(userId:string) => Promise<object|null>} getPalate
 * @property {(userId:string, state:object) => Promise<void>} savePalate
 * @property {(userId:string, order:Order) => Promise<void>} addOrder
 * @property {(userId:string, id:string) => Promise<Order|null>} getOrder
 * @property {(userId:string, n:number) => Promise<string[]>} recentSongIds   newest first
 * @property {(userId:string, id:string, rating:number) => Promise<boolean>} claimRating
 *   true only for the first rating of that order
 * @property {(userId:string, id:string) => Promise<void>} releaseRating   undoes a claim whose learning failed
 * @property {(userId:string) => Promise<SavedRecipe[]>} listRecipes   newest first
 * @property {(userId:string, recipe:SavedRecipe) => Promise<boolean>} addRecipe   false when the user is at the cap
 * @property {(userId:string, id:string) => Promise<boolean>} deleteRecipe
 * @property {() => Promise<void>} close
 */
