import { escapeHTML } from '../html.js';
import { mediaElement } from '../classify.js';

export const commentOn = 'a moment of a video or a sound';
export const hint = 'Pause where you want to comment; the comment is at that moment.';

export function page({ name, url }) {
  const tag = mediaElement(name);
  return `<${tag} id="media" controls preload="metadata" crossorigin="anonymous" src="${escapeHTML(url)}"></${tag}>`;
}

export function start(view) {
  const media = document.getElementById('media');
  const pick = () => {
    if (media.paused) view.point({ time: Math.round(media.currentTime * 10) / 10 });
  };
  media.addEventListener('pause', pick);
  media.addEventListener('seeked', pick);
  return {
    // A moment has no place on the page to mark.
    mark() {},
    reveal(anchor) {
      if (anchor.time === undefined) return null;
      media.pause();
      media.currentTime = anchor.time;
      return media;
    },
  };
}
