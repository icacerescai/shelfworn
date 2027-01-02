// How the pages of a book with letters look: what there is to choose, and its words. The reader's own panel has it, and Settings.

/** @typedef {{ size: number, margin: 'narrow' | 'medium' | 'wide', leading: number, font: 'serif' | 'hyper' | 'sans', theme: 'warm' | 'dark' }} TextTastes */

export const DEFAULT_TEXT = /** @type {TextTastes} */ ({ size: 19, margin: 'medium', leading: 1.62, font: 'serif', theme: 'warm' })
/** Of the letters, in pixels. */
export const TEXT_SIZE = { min: 14, max: 30, step: 2 }
export const TEXT_CHOICES = /** @type {const} */ ({ font: ['serif', 'hyper', 'sans'], margin: ['narrow', 'medium', 'wide'], theme: ['warm', 'dark'] })
export const TEXT_WORDS = {
  en: { size: 'Letter size', font: 'Font', serif: 'Literata', hyper: 'Atkinson', sans: 'Grotesk', margin: 'Margins', narrow: 'Narrow', medium: 'Medium', wide: 'Wide', theme: 'Paper', warm: 'Warm', dark: 'Night' },
  es: { size: 'Tamaño', font: 'Fuente', serif: 'Literata', hyper: 'Atkinson', sans: 'Grotesk', margin: 'Márgenes', narrow: 'Angosto', medium: 'Medio', wide: 'Amplio', theme: 'Papel', warm: 'Cálido', dark: 'Noche' },
  // Of the letters of a Japanese book these are the ones each choice comes to: only the Latin ones are in the files.
  ja: { size: '文字サイズ', font: 'フォント', serif: '明朝', hyper: 'Atkinson', sans: 'ゴシック', margin: '余白', narrow: '狭い', medium: '標準', wide: '広い', theme: '紙の色', warm: 'クリーム', dark: '夜' }
}
