import { safeLink } from '../lib/format.js';

export default function Credit({ song }) {
  const href = safeLink(song.sourceUrl);
  return (
    <span className="credit">
      by {song.artist}. Licence: {song.licence}.{' '}
      {href && <a href={href} target="_blank" rel="noopener noreferrer">Song page<span className="sr-only"> for {song.title}, opens in a new tab</span></a>}
    </span>
  );
}
