import { detectLocale, parseAcceptLanguage, translate, type Locale, type MessageKey } from './messages'

const STORAGE_KEY = 'ai-connect:locale'

function readStored() {
  try {
    return localStorage.getItem(STORAGE_KEY)
  }
  catch {
    return null
  }
}

/**
 * Interface language. The server renders it from Accept-Language, the browser then applies a stored choice after
 * hydration, so the first client render always matches the server HTML.
 */
export function useI18n() {
  const locale = useState<Locale>('locale', () => {
    const header = import.meta.server ? useRequestHeaders(['accept-language'])['accept-language'] : undefined
    const languages = import.meta.client ? navigator.languages : parseAcceptLanguage(header)
    return detectLocale(null, languages)
  })

  function setLocale(next: Locale) {
    locale.value = next
    try {
      localStorage.setItem(STORAGE_KEY, next)
    }
    catch { /* The choice still applies until reload when storage is unavailable. */ }
  }

  function restore() {
    const stored = readStored()
    if (stored === 'uk' || stored === 'en') locale.value = stored
  }

  const t = (key: MessageKey, params?: Record<string, string | number>) => translate(locale.value, key, params)
  return { locale, setLocale, restore, t }
}
