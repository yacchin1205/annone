// How large a picture may be that passes between the view and the device.
export const MAX_PICTURE = 2 * 1024 * 1024;

const encoded = (canvas, type, quality) => new Promise((done) => canvas.toBlob(done, type, quality));

// fitted gives what a canvas shows as a picture no larger than that. With
// exact it is given as it is where that fits. Else it is given with less
// detail, and smaller step by step until it fits.
export async function fitted(canvas, exact) {
  if (exact) {
    const whole = await encoded(canvas, 'image/png');
    if (whole.size <= MAX_PICTURE) return whole;
  }
  for (let scale = 1; ; scale *= 0.8) {
    const smaller = Object.assign(document.createElement('canvas'), { width: Math.round(canvas.width * scale), height: Math.round(canvas.height * scale) });
    smaller.getContext('2d').drawImage(canvas, 0, 0, smaller.width, smaller.height);
    const picture = await encoded(smaller, 'image/jpeg', 0.9);
    if (picture.size <= MAX_PICTURE) return picture;
  }
}
