// Turns a picture the user chose into a profile photo the server accepts:
// the middle square of it, PHOTO_SIZE pixels wide, as a JPEG data: URL.
// Done in the browser, so a big photo from a phone camera uploads quickly.
import { MAX_PHOTO_BYTES, PHOTO_SIZE } from './constants'

// What the file picker offers. The server only stores JPEGs (from here),
// PNGs and WebPs, but any of these can be turned into a JPEG.
export const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif'

// Bigger than any phone photo; past this it's probably not a photo at all
const MAX_FILE_BYTES = 25 * 1024 * 1024

// file: a File from <input type="file">. Resolves to a data: URL, or rejects
// with an Error whose message can be shown as it is.
export async function preparePhoto(file) {
  if (!PHOTO_ACCEPT.split(',').includes(file.type)) throw new Error('Pumili ng larawang JPEG, PNG, WebP o GIF')
  if (file.size > MAX_FILE_BYTES) throw new Error('Masyadong malaki ang file na ito. Pumili ng mas maliit na larawan.')

  const image = await loadImage(file)
  const side = Math.min(image.naturalWidth, image.naturalHeight)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = PHOTO_SIZE
  const ctx = canvas.getContext('2d')
  // A JPEG has no see-through parts, so a transparent PNG gets a white background
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, PHOTO_SIZE, PHOTO_SIZE)
  ctx.drawImage(
    image,
    (image.naturalWidth - side) / 2,
    (image.naturalHeight - side) / 2,
    side,
    side,
    0,
    0,
    PHOTO_SIZE,
    PHOTO_SIZE,
  )
  const url = canvas.toDataURL('image/jpeg', 0.85)
  // base64 takes 4 characters for every 3 bytes
  if ((url.length - url.indexOf(',') - 1) * 0.75 > MAX_PHOTO_BYTES) throw new Error('Masyadong malaki ang larawan')
  return url
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Hindi mabuksan ang larawang ito'))
    }
    image.src = url
  })
}
