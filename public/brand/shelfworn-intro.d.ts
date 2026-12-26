// The signature comes from the brand as it is; this says what the page uses of it.
export type Version = 'stack' | 'still' | 'short'
export interface Intro {
  readonly element: SVGSVGElement
  readonly duration: number
  readonly version: Version
  readonly time: number
  play(from?: number): Promise<void>
  skip(): void
  seek(time: number): void
  destroy(): void
}
export function createIntro(host: Element, options?: { version?: Version, theme?: 'dark' | 'light', sound?: boolean, volume?: number, audioContext?: AudioContext | null, sounds?: Record<string, { src: Float32Array, start: number, gain: number }> }): Intro
export function loadSounds(context: AudioContext): Promise<Record<string, { data: Float32Array<ArrayBuffer>, start: number, gain: number }>>
export function duration(version: Version): number
export function mix(version: Version, rate: number, files: Record<string, { data: Float32Array, start: number, gain: number }>): Float32Array<ArrayBuffer>
/** Draws an instant in units of the stage, 1400 by 420. */
export function canvasIntro(version: Version, theme?: 'dark' | 'light'): (context: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D, time: number) => void
