/**
 * Photos go to the AI at 1440 px on the long side. A full-size iPhone photo is 5 to 8 MB and spent about 40 seconds
 * uploading on a normal phone connection. The AI reads the same amount of image detail either way.
 */
const MAX_SIDE = 1440;
const MAX_CHARS = 750_000; // About 550 KB. Anything smaller is sent as it is.

/** Shared by every screen that takes a photo. The phone resizes the photo before the app sees it. */
export const PHOTO_SETTINGS = { quality: 80, width: MAX_SIDE, height: MAX_SIDE } as const;

/** Phones write the place and time a photo was taken into the start of the file. */
function hasHiddenDetails(dataUrl: string): boolean {
  try { return atob(dataUrl.slice(dataUrl.indexOf(',') + 1).slice(0, 8192)).includes('Exif'); } catch { return false; }
}

/**
 * Redraws a photo that is large or carries hidden details, so a grower's location never leaves the phone.
 * If anything goes wrong, the original is still used.
 */
export async function fitPhoto(dataUrl: string): Promise<string> {
  if (!/^data:image\//i.test(dataUrl) || typeof document === 'undefined') return dataUrl;
  const hidden = hasHiddenDetails(dataUrl);
  if (dataUrl.length <= MAX_CHARS && !hidden) return dataUrl;
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      const timer = setTimeout(() => reject(new Error('Photo took too long to open')), 5000);
      img.onload = () => { clearTimeout(timer); resolve(img); };
      img.onerror = () => { clearTimeout(timer); reject(new Error('Photo could not be opened')); };
      img.src = dataUrl;
    });
    const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const smaller = canvas.toDataURL('image/jpeg', 0.8);
    return smaller.startsWith('data:image/jpeg') && (hidden || smaller.length < dataUrl.length) ? smaller : dataUrl;
  } catch { return dataUrl; }
}
