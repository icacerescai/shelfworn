// A page of a book of text as a picture: what the volume wears as it opens at it and as it shuts. The browser has laid the
// words out already, so each is painted where it is, in its own letters, and only those that are on the page are looked at.

/** @param {DOMRect} a @param {DOMRect} b */
const meet = (a, b) => a.width > 0 && a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom

/**
 * Paints what is seen of `flow` through `view` where it is on the screen, as large as the canvas is scaled.
 * @param {CanvasRenderingContext2D} ctx @param {HTMLElement} flow @param {HTMLElement} view
 */
export function paintText(ctx, flow, view) {
  const seen = view.getBoundingClientRect()
  const range = document.createRange()
  const tall = ctx.getTransform().d // the browser puts a line of letters on a whole pixel of the screen
  ctx.save()
  ctx.beginPath()
  ctx.rect(seen.left, seen.top, seen.width, seen.height)
  ctx.clip()
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  /** @param {Text} text @param {CSSStyleDeclaration} style */
  const words = (text, style) => {
    ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    ctx.fillStyle = style.color
    ctx.direction = /** @type {CanvasDirection} */ (style.direction)
    // A line's box is as high as the letters go up and down, each in whole pixels: that is where the browser puts them too.
    const up = Math.round(ctx.measureText('x').fontBoundingBoxAscent)
    for (const { 0: word, index } of text.data.matchAll(/\S+/g)) {
      range.setStart(text, index)
      range.setEnd(text, index + word.length)
      const lines = [...range.getClientRects()]
      // A word cut at the end of a line is painted at each of its places, as much of it as fits there.
      let from = 0
      for (const [i, line] of lines.entries()) {
        let to = word.length
        if (i < lines.length - 1) for (to = from + 1; to < word.length && ctx.measureText(word.slice(from, to + 1)).width <= line.width + 0.5; to++);
        if (meet(line, seen)) ctx.fillText(word.slice(from, to), line.left, Math.round((line.top + up) * tall) / tall)
        from = to
      }
    }
  }
  /** @param {Element} inside */
  const paint = (inside) => {
    /** @type {CSSStyleDeclaration | null} */
    let style = null
    for (const node of inside.childNodes) {
      if (node instanceof Text) {
        if (node.data.trim()) words(node, style ??= getComputedStyle(inside))
      } else if (node instanceof Element && [...node.getClientRects()].some((r) => meet(r, seen))) {
        if (node instanceof HTMLImageElement) {
          const { left, top, width, height } = node.getBoundingClientRect()
          if (node.complete && node.naturalWidth) ctx.drawImage(node, left, top, width, height)
        } else paint(node)
      }
    }
  }
  paint(flow)
  ctx.restore()
}
