/** The longest side of a picture that is kept. Enough to read a chart, at a small part of the size of a photo. */
const LONGEST = 1600;
/** Smaller files than this are kept as they are. */
const SMALL = 200_000;

const readFile = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result as string);
  reader.onerror = () => reject(new Error('This file could not be read.'));
  reader.readAsDataURL(file);
});

/** Reads a picture that the trader chose, small enough to be saved with all other data. Fails when it is no picture. */
export const readPicture = async (file: File): Promise<string> => {
  const source = await readFile(file);
  const picture = new Image();
  await new Promise<void>((resolve, reject) => {
    picture.onload = () => resolve();
    picture.onerror = () => reject(new Error('This file could not be read.'));
    picture.src = source;
  });
  const scale = Math.min(1, LONGEST / Math.max(picture.naturalWidth, picture.naturalHeight, 1));
  if (file.size <= SMALL && scale === 1) return source;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(picture.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(picture.naturalHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) return source;
  context.imageSmoothingQuality = 'high';
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  // Safari cannot write WebP and gives a PNG instead
  const made = [canvas.toDataURL('image/webp', 0.85), canvas.toDataURL('image/jpeg', 0.85)].filter(d => /^data:image\/(?:webp|jpeg)/.test(d)).sort((a, b) => a.length - b.length)[0];
  return made && made.length < source.length ? made : source;
};
