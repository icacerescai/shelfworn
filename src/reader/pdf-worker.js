// The worker of pdf.js, with another way to read the photographs of a page. pdf.js reads a JPEG into a video frame, and Chrome
// draws those on the graphics card, which keeps a copy of each: some 190 MB after twenty pages of photographs on a telephone.
// @ts-expect-error it is served there, and found nowhere else
export { WorkerMessageHandler } from '/vendor/pdfjs/build/pdf.worker.min.mjs'

if ('ImageDecoder' in globalThis) {
  // What pdf.js asks of it, and no more. A picture made from a file is decoded away from the card, and as fast.
  Object.assign(globalThis, { ImageDecoder: class {
    static async isTypeSupported() { return true }
    /** @param {{ data: Uint8Array<ArrayBuffer>, type: string, desiredWidth?: number, desiredHeight?: number }} init */
    constructor({ data, type, desiredWidth, desiredHeight }) {
      this.file = new Blob([data], { type })
      this.size = desiredWidth ? { resizeWidth: desiredWidth, resizeHeight: desiredHeight } : {}
    }
    async decode() { return { image: await createImageBitmap(this.file, this.size) } }
    close() {}
  } })
}
