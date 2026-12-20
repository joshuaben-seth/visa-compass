import { HttpError } from '@/routes/api/shared/http.ts';

export const maxDocumentImagePixels = 16_000_000;

function pngDimensions(bytes: Uint8Array, view: DataView) {
  if (
    bytes.length < 33 ||
    view.getUint32(8) !== 13 ||
    view.getUint32(12) !== 0x49484452
  )
    return;
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

function jpegDimensions(bytes: Uint8Array, view: DataView) {
  let offset = 2;
  while (offset + 3 < bytes.length && bytes[offset] === 0xff) {
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) return;
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > bytes.length) return;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (length < 8) return;
      return { height: view.getUint16(offset + 3), width: view.getUint16(offset + 5) };
    }
    offset += length;
  }
}

export function checkImageSize(bytes: Uint8Array, mime: string) {
  if (!['image/png', 'image/jpeg'].includes(mime)) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const size =
    mime === 'image/png' ? pngDimensions(bytes, view) : jpegDimensions(bytes, view);
  if (!size?.width || !size.height)
    throw new HttpError(415, 'Choose a readable PNG or JPEG image.');
  if (size.width * size.height > maxDocumentImagePixels)
    throw new HttpError(413, 'Choose an image no larger than 16 megapixels.');
}
