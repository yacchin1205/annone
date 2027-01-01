import { element } from '../element.js';
import { extension } from '../extension.js';
import { elementToCanvas, sheetToCanvas } from '../picture.js';

const VIDEO = new Map([['.mp4', 'video/mp4'], ['.m4v', 'video/mp4'], ['.webm', 'video/webm'], ['.mov', 'video/quicktime']]);
const AUDIO = new Map([['.mp3', 'audio/mpeg'], ['.wav', 'audio/wav'], ['.m4a', 'audio/mp4'], ['.aac', 'audio/aac'], ['.ogg', 'audio/ogg'], ['.oga', 'audio/ogg'], ['.opus', 'audio/ogg'], ['.flac', 'audio/flac']]);

// Whether the browser plays the file depends on its codec, which the name
// does not tell.
export const shows = (name) => VIDEO.has(extension(name)) || AUDIO.has(extension(name));

export const hint = () => 'Pause where you want to comment; the comment is at that moment.';

export const describeAnchor = () => 'In a video or a sound it is `time`, in seconds.';

export const mediaType = (name) => VIDEO.get(extension(name)) ?? AUDIO.get(extension(name));

function clock(seconds) {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${(seconds - minutes * 60).toFixed(1).padStart(4, '0')}`;
}

export const where = ({ time }) => 'at ' + clock(time);

export function render(view) {
  const { file } = view;
  const media = element(VIDEO.has(extension(file.name)) ? 'video' : 'audio', { class: 'media', controls: '', preload: 'metadata', crossorigin: 'anonymous', 'aria-label': file.name, src: file.url });
  view.content.append(media);
  const pick = () => {
    if (media.paused) view.point({ time: Math.round(media.currentTime * 10) / 10 });
  };
  media.addEventListener('pause', pick);
  media.addEventListener('seeked', pick);
  return {
    // A moment has no place on the page to mark.
    mark: () => () => {},
    reveal(anchor) {
      media.pause();
      media.currentTime = anchor.time;
      return media;
    },
    // The frame the video is stopped at. A sound draws nothing: of it, as
    // of a file that is not shown, the device is handed what the page says.
    toCanvas: () => (media instanceof HTMLVideoElement ? elementToCanvas(media) : sheetToCanvas(view.content, [])),
  };
}
