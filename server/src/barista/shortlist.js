const NEAR = {
  calm: ['romantic', 'focused'], happy: ['energetic', 'romantic'], sad: ['calm', 'romantic'],
  energetic: ['happy'], focused: ['calm'], romantic: ['calm', 'happy'],
};
const MIN = 3;
const MAX = 12;

/** Songs for a mood, best match first. Songs of nearby moods fill in only when there are few real matches. */
export function shortlist(songs, mood) {
  const score = (song) => {
    const place = song.moods.indexOf(mood);
    if (place >= 0) return 10 - place; // the first mood listed is the main one
    const near = NEAR[mood].findIndex((m) => song.moods.includes(m));
    return near >= 0 ? 5 - near : 0;
  };
  const ranked = songs.map((song) => ({ song, score: score(song) })).sort((a, b) => b.score - a.score);
  const matches = ranked.filter((r) => r.score > 5);
  const related = ranked.filter((r) => r.score > 0);
  const picked = matches.length >= MIN ? matches : related.slice(0, MIN);
  return (picked.length ? picked : ranked).slice(0, MAX).map((r) => r.song);
}
