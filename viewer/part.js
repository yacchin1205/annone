// The part of a file that a device is handed to write on, as a box in the
// window's coordinates. It is a part of the file and not of the window:
// it reaches beyond the window where the window cuts it off.

// All of what an element shows: an image, a page.
export function wholeOf(element) {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { left, top, width, height };
}

// Of a file that runs on, a text or a notebook, a sheet's worth from where
// the window begins: as wide as the file is shown, as high as a sheet of
// paper that wide and no less than the window shows, and no further than
// the file goes.
export function sheetOf(content) {
  const at = content.getBoundingClientRect();
  const sheet = Math.max(content.clientHeight, content.clientWidth * Math.SQRT2);
  return {
    left: at.left + content.clientLeft,
    top: at.top + content.clientTop,
    width: content.clientWidth,
    height: Math.min(sheet, content.scrollHeight - content.scrollTop),
  };
}
