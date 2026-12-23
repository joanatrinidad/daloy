// @vitest-environment jsdom
// Shrinking a chosen picture into a profile photo. jsdom can't decode or draw
// images, so the picture and the canvas are pretended: what's checked is which
// part of the picture is cut out, and the checks on the file.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PHOTO_SIZE } from '../constants'
import { preparePhoto } from '../photo'

let drawn
let decodes // whether the pretend picture can be opened

beforeEach(() => {
  drawn = null
  decodes = true
  // A 400×300 picture
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 400
      naturalHeight = 300
      set src(_) {
        queueMicrotask(() => (decodes ? this.onload() : this.onerror()))
      }
    },
  )
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    fillRect: vi.fn(),
    drawImage: (...args) => (drawn = args.slice(1)),
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,AAAA')
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const file = (type = 'image/png', size = 10) => new File([new Uint8Array(size)], 'me', { type })

describe('preparePhoto', () => {
  it('cuts the middle square out and shrinks it to a JPEG', async () => {
    expect(await preparePhoto(file())).toBe('data:image/jpeg;base64,AAAA')
    // From x=50 (the middle 300 of 400), the full height, into PHOTO_SIZE×PHOTO_SIZE
    expect(drawn).toEqual([50, 0, 300, 300, 0, 0, PHOTO_SIZE, PHOTO_SIZE])
    expect(HTMLCanvasElement.prototype.toDataURL).toHaveBeenCalledWith('image/jpeg', 0.85)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x')
  })

  it('refuses a file that is not a picture it can use', async () => {
    await expect(preparePhoto(file('image/svg+xml'))).rejects.toThrow('Pumili ng larawang JPEG, PNG, WebP o GIF')
    await expect(preparePhoto(file('application/pdf'))).rejects.toThrow('Pumili ng larawang JPEG, PNG, WebP o GIF')
  })

  it('refuses a huge file', async () => {
    await expect(preparePhoto(file('image/jpeg', 26 * 1024 * 1024))).rejects.toThrow('Masyadong malaki ang file na ito')
  })

  it("says so when the picture can't be opened", async () => {
    decodes = false
    await expect(preparePhoto(file())).rejects.toThrow('Hindi mabuksan ang larawang ito')
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x')
  })
})
