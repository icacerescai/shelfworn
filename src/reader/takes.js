// Written by tools/reader/sounds.mjs: where each take begins in public/paper/pages.mp3, and how long it is, in seconds.
/** @type {Record<'turns' | 'quick' | 'flicks' | 'rustle' | 'open' | 'close' | 'out' | 'back', [from: number, long: number][]>} */
export const TAKES = {
  turns: [[0.1200, 0.6600], [0.9000, 0.8400], [1.8600, 0.6200], [2.6000, 0.5000]],
  quick: [[3.2200, 0.3200], [3.6600, 0.3600], [4.1400, 0.3400], [4.6000, 0.3600]],
  flicks: [[5.0800, 0.0700], [5.2700, 0.0700], [5.4600, 0.0700], [5.6500, 0.0700], [5.8400, 0.0700], [6.0300, 0.0700], [6.2200, 0.0700], [6.4100, 0.0700]],
  rustle: [[6.6000, 0.8500]],
  open: [[7.5700, 0.9500], [8.6400, 0.8300]],
  close: [[9.5900, 0.4800], [10.1900, 0.4600]],
  out: [[10.7700, 1.1000], [11.9900, 0.9700]],
  back: [[13.0800, 0.9300], [14.1300, 1.0000]]
}
