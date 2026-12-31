// The signature comes from the brand as it is; this says what the page uses of it.
export type Version = 'stack' | 'still' | 'short'
export interface Intro {
  readonly element: SVGSVGElement
  readonly duration: number
  readonly version: Version
  readonly time: number
  play(from?: number): Promise<void>
  /** Ends early what is playing. Answers in how many seconds that begins, or null when it goes on to its end. */
  leave(): number | null
  skip(): void
  seek(time: number): void
  destroy(): void
}
export function createIntro(host: Element, options?: { version?: Version, theme?: 'dark' | 'light', sound?: boolean, volume?: number, audioContext?: AudioContext | null, sounds?: Record<string, { src: Float32Array, start: number, gain: number }> }): Intro
export function loadSounds(context: AudioContext): Promise<Record<string, { data: Float32Array<ArrayBuffer>, start: number, gain: number }>>
/** How long it lasts, or would if it began to end early at `from`. */
export function duration(version: Version, from?: number | null): number
/** The second at which it begins to end early if that is asked at `t`, or null when it goes on to its end. */
export function leavesAt(version: Version, t: number): number | null
export function mix(version: Version, rate: number, files: Record<string, { data: Float32Array, start: number, gain: number }>): Float32Array<ArrayBuffer>
export interface Bar { x: number, y: number, r: number, o: number }
/** One instant. `from`: when it began to end early, if it did. */
export function pose(version: Version, time: number, from?: number | null): { bars: Bar[], trail: Bar[], tint: number, word: number[], wordOn: boolean, mask: { from: number, soft: number, to: number, softTo: number }, tag: { x: number, to: number, on: boolean } }
/** Draws an instant in units of the stage, 1400 by 420. `from`: when it began to end early, if it did. */
export function canvasIntro(version: Version, theme?: 'dark' | 'light'): (context: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D, time: number, from?: number | null) => void
