import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { detectLocale, errorKey, format, messages, parseAcceptLanguage, translate, type MessageKey } from '../../src/shared/i18n/messages'

const keys = Object.keys(messages.uk) as MessageKey[]
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort()
// Wording that is the same in both languages on purpose: brand, codes and the language names themselves.
const SAME = new Set<MessageKey>(['app.title', 'lang.uk', 'lang.en', 'entry.langUk', 'entry.langEn', 'demo.langUk', 'demo.langEn'])

describe('dictionary', () => {
  it('has the same keys in both languages', () => {
    expect(Object.keys(messages.en).sort()).toEqual([...keys].sort())
  })

  it('has no empty text', () => {
    for (const locale of ['uk', 'en'] as const) {
      for (const key of keys) expect(messages[locale][key].trim(), `${locale}:${key}`).not.toBe('')
    }
  })

  it('uses the same placeholders in both languages', () => {
    for (const key of keys) expect(placeholders(messages.en[key]), key).toEqual(placeholders(messages.uk[key]))
  })

  it('does not leave a text untranslated', () => {
    const copied = keys.filter(key => messages.uk[key] === messages.en[key] && !SAME.has(key))
    expect(copied).toEqual([])
  })

  it('writes Ukrainian text in Cyrillic and English text without it', () => {
    const cyrillic = /[А-Яа-яІіЇїЄєҐґ]/
    const wronglyLatin = keys.filter(key => !SAME.has(key) && !cyrillic.test(messages.uk[key]) && /[A-Za-z]{4}/.test(messages.uk[key]) && !/^(\/\/ )?[A-Z· ]+$/.test(messages.uk[key]))
    // Brand names and units may appear in Ukrainian text, whole sentences in English may not.
    expect(wronglyLatin).toEqual([])
    const wronglyCyrillic = keys.filter(key => !SAME.has(key) && cyrillic.test(messages.en[key]))
    expect(wronglyCyrillic).toEqual([])
  })
})

describe('format', () => {
  it('fills placeholders and keeps unknown ones visible', () => {
    expect(format('Room #{id}', { id: 'abc' })).toBe('Room #abc')
    expect(format('{a} and {b}', { a: 1 })).toBe('1 and {b}')
    expect(format('plain')).toBe('plain')
  })

  it('translates by locale', () => {
    expect(translate('uk', 'room.label', { id: 'x1' })).toBe('Кімната #x1')
    expect(translate('en', 'room.label', { id: 'x1' })).toBe('Room #x1')
  })
})

describe('locale choice', () => {
  it('prefers a stored choice over the browser', () => {
    expect(detectLocale('en', ['uk-UA'])).toBe('en')
    expect(detectLocale('uk', ['en-US'])).toBe('uk')
  })

  it('ignores a stored value it does not know', () => {
    expect(detectLocale('de', ['uk'])).toBe('uk')
    expect(detectLocale('<script>', [])).toBe('en')
  })

  it('takes the first supported browser language', () => {
    expect(detectLocale(null, ['de-DE', 'uk-UA', 'en-US'])).toBe('uk')
    expect(detectLocale(null, ['en-GB', 'uk'])).toBe('en')
    expect(detectLocale(null, ['de'])).toBe('en')
    expect(detectLocale(null, [])).toBe('en')
  })

  it('reads Accept-Language in order and tolerates junk', () => {
    expect(parseAcceptLanguage('uk-UA,uk;q=0.9,en;q=0.8')).toEqual(['uk-UA', 'uk', 'en'])
    expect(parseAcceptLanguage('')).toEqual([])
    expect(parseAcceptLanguage(undefined)).toEqual([])
    expect(detectLocale(null, parseAcceptLanguage('de;q=0.9, uk;q=0.8'))).toBe('uk')
  })
})

describe('error wording', () => {
  it('has a text for every known code in both languages', () => {
    for (const code of ['INVALID', 'FORBIDDEN_ORIGIN', 'ROOM_NOT_FOUND', 'ROOM_FULL', 'RATE_LIMITED', 'UNREACHABLE']) {
      for (const locale of ['uk', 'en'] as const) expect(translate(locale, errorKey(code)).length).toBeGreaterThan(5)
    }
  })

  it('never shows an unknown or inherited code', () => {
    for (const code of ['SOMETHING_NEW', '', 'constructor', '__proto__', 'toString']) {
      expect(errorKey(code)).toBe('error.INVALID')
    }
  })
})

describe('literals', () => {
  function files(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) return files(path)
      return /\.(vue|ts)$/.test(name) ? [path] : []
    })
  }

  it('keeps Ukrainian wording out of components and scripts', () => {
    const offenders = ['app', 'src']
      .flatMap(files)
      .filter(path => !path.includes(join('src', 'shared', 'i18n')))
      .filter(path => /[А-Яа-яІіЇїЄєҐґ]/.test(readFileSync(path, 'utf8')))
    expect(offenders).toEqual([])
  })
})
