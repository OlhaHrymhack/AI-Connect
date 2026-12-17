import type { Language } from '../../../shared/contracts/rest'

/**
 * Cheap checks that run before the model. They are conservative on purpose:
 * when unsure the text goes to the model, never the other way round.
 */
export type SkipReason = 'empty' | 'same_language'

// Words that other languages share (no, in, is, do, am, to, it, not, i...) are left out on purpose.
const ENGLISH_WORDS = new Set([
  'the', 'and', 'are', 'you', 'that', 'for', 'what', 'how', 'hello', 'thanks', 'thank', 'please', 'with', 'this',
  'have', 'your', 'can', 'will', 'there', 'they', 'would', 'about', 'because', 'where', 'when',
])

export function skipReason(text: string, target: Language): SkipReason | null {
  if (!/\p{L}/u.test(text)) return 'empty'
  const cyrillic = /\p{Script=Cyrillic}/u.test(text)
  const latin = /\p{Script=Latin}/u.test(text)
  if (cyrillic && latin) return null
  if (target === 'uk') {
    // Russian-only letters rule it out; Ukrainian-only letters make it likely.
    return cyrillic && !/[ыэъё]/iu.test(text) && /[іїєґ]/iu.test(text) ? 'same_language' : null
  }
  if (!latin || /[^\p{Script=Common}a-z]/iu.test(text.replace(/\p{M}/gu, ''))) return null
  const words = text.toLowerCase().match(/[a-z']+/g) ?? []
  // Two different English words: one shared word is not proof.
  return new Set(words.filter(word => ENGLISH_WORDS.has(word))).size >= 2 ? 'same_language' : null
}
