// Only raster data URLs and ordinary web URLs are accepted as card images.
export function safeImage(src: string) {
  return /^(?:https?:\/\/[^\s<>"]+|data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/]+={0,2})$/i.test(src)
}

// Keep masks attached when adjacent text is edited or another picture is moved.
// Hash the URL twice so a rectangle never has to store another copy of a large file.
export function imageKey(src: string, occurrence: number) {
  let a = 2166136261,
    b = 5381
  for (let i = 0; i < src.length; i++) {
    a = Math.imul(a ^ src.charCodeAt(i), 16777619)
    b = Math.imul(b, 33) ^ src.charCodeAt(i)
  }
  return [src.length, a >>> 0, b >>> 0, occurrence].join('-')
}
