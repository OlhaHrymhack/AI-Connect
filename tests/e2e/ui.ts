import { messages, type Locale, type MessageKey } from '../../src/shared/i18n/messages'

// The suite runs with the browser language fixed to uk-UA (ADR-014), so selectors read the Ukrainian wording.
// A participant who picks English in the entry form gets the English interface, so tests can ask for it explicitly.
export const uiIn = (locale: Locale, key: MessageKey, params?: Record<string, string | number>) => {
  let text: string = messages[locale][key]
  for (const [name, value] of Object.entries(params ?? {})) text = text.replace(`{${name}}`, String(value))
  return text
}
export const ui = (key: MessageKey, params?: Record<string, string | number>) => uiIn('uk', key, params)
