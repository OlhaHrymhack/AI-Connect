import { expect, test, type Browser, type Page } from '@playwright/test'
import { ui, uiIn } from './ui'

declare global {
  interface Window {
    voice: { instances: { lang: string, starts: number, aborted: number, onresult: ((e: unknown) => void) | null, onerror: ((e: { error: string }) => void) | null }[] }
  }
}

// Real recognition needs a microphone and a remote service, so the browser API is replaced by a script.
async function fakeRecognition(page: Page, supported = true) {
  await page.addInitScript((enabled) => {
    window.voice = { instances: [] }
    class Fake {
      lang = ''
      continuous = false
      interimResults = true
      starts = 0
      aborted = 0
      onresult = null
      onerror = null
      onend = null
      constructor() { window.voice.instances.push(this) }
      start() { this.starts++ }
      stop() {}
      abort() { this.aborted++ }
    }
    for (const name of ['SpeechRecognition', 'webkitSpeechRecognition'])
      Object.defineProperty(window, name, { value: enabled ? Fake : undefined, configurable: true, writable: true })
  }, supported)
}

const recognised = (page: Page, transcript: string) => page.evaluate((text) => {
  const current = window.voice.instances.at(-1)!
  current.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal: true })] })
}, transcript)

const failure = (page: Page, error: string) => page.evaluate(code => window.voice.instances.at(-1)!.onerror?.({ error: code }), error)
const sessions = (page: Page) => page.evaluate(() => window.voice.instances.map(i => ({ lang: i.lang, starts: i.starts, aborted: i.aborted })))

async function pair(browser: Browser, options: { supported?: boolean, guestEnglish?: boolean } = {}) {
  const open = async () => {
    const page = await (await browser.newContext()).newPage()
    await fakeRecognition(page, options.supported ?? true)
    return page
  }
  const host = await open()
  await host.goto('/')
  await host.getByLabel(ui('entry.name')).fill('Olena')
  await host.getByRole('button', { name: ui('home.create') }).click()
  await expect(host.getByTestId('invite-link')).toBeVisible()

  const guest = await open()
  await guest.goto(host.url())
  await guest.getByLabel(ui('entry.name')).fill('John')
  if (options.guestEnglish) await guest.getByRole('button', { name: /English/ }).click()
  await guest.getByRole('button', { name: options.guestEnglish ? uiIn('en', 'entry.join') : ui('entry.join') }).click()
  for (const page of [host, guest]) await expect(page.getByTestId('status')).toHaveAttribute('data-status', 'connected')
  return { host, guest }
}

test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map(context => context.close()))
})

// This spec creates fewer rooms than one address may (5): share a room before adding a test.
test('voice needs an explicit consent, then recognised speech reaches the other side as a marked message', async ({ browser }) => {
  const { host, guest } = await pair(browser)
  const toggle = host.getByTestId('voice-toggle')
  await expect(toggle).toBeEnabled()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')

  await expect(host.getByTestId('voice-hint')).toHaveText(ui('voice.hint'))
  await expect(host.getByTestId('voice-rules')).toContainText(ui('voice.rule1Title'))
  await expect(host.getByTestId('voice-language')).toContainText(ui('entry.langUk'))
  await expect(host.getByTestId('chat-voice-live')).toHaveCount(0)
  await toggle.click()
  const consent = host.getByTestId('voice-consent')
  await expect(consent).toContainText(ui('voice.consentBody'))
  for (const point of ['voice.consentPoint1', 'voice.consentPoint2', 'voice.consentPoint3'] as const)
    await expect(consent).toContainText(ui(point))
  // The answer that starts listening is focused, Escape closes the question without starting anything.
  await expect(host.getByTestId('voice-accept')).toBeFocused()
  expect(await sessions(host)).toEqual([])
  await host.keyboard.press('Escape')
  await expect(consent).toHaveCount(0)
  expect(await sessions(host)).toEqual([])
  await toggle.click()
  await expect(consent).toBeVisible()

  await host.getByTestId('voice-decline').click()
  await expect(host.getByTestId('voice-consent')).toHaveCount(0)
  await expect(host.getByTestId('voice-live')).toHaveCount(0)
  expect(await sessions(host)).toEqual([])

  await toggle.click()
  await host.getByTestId('voice-accept').click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  expect(await sessions(host)).toEqual([{ lang: 'uk-UA', starts: 1, aborted: 0 }])
  await expect(host.getByTestId('voice-live')).toBeVisible()
  await expect(host.getByTestId('voice-hint')).toHaveCount(0)
  // The chat shows that it is being listened to, and the rules about pauses stay on screen.
  await expect(host.getByTestId('chat-voice-live')).toContainText(ui('voice.chatListening'))
  await expect(host.getByTestId('voice-rules')).toContainText(ui('voice.rule2Title'))

  await recognised(host, 'привіт як')
  await recognised(host, 'справи у вас')
  for (const page of [host, guest]) {
    const message = page.getByTestId('message').filter({ hasText: 'привіт як справи у вас' })
    await expect(message).toHaveCount(1, { timeout: 8000 })
    await expect(message.getByTestId('voice-mark')).toHaveCount(1)
  }

  await host.getByRole('textbox', { name: ui('chat.input') }).fill('надруковано')
  await host.getByRole('button', { name: ui('chat.send'), exact: true }).click()
  const typed = guest.getByTestId('message').filter({ hasText: 'надруковано' })
  await expect(typed).toHaveCount(1)
  await expect(typed.getByTestId('voice-mark')).toHaveCount(0)
})

test('turning the microphone off or withdrawing the consent stops listening, errors are explained', async ({ browser }) => {
  const { host } = await pair(browser)
  const toggle = host.getByTestId('voice-toggle')
  await toggle.click()
  await host.getByTestId('voice-accept').click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')

  await host.getByRole('button', { name: ui('room.microphone') }).click()
  await expect(toggle).toBeDisabled()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(host.getByTestId('voice-note')).toHaveText(ui('voice.needMic'))
  await expect(host.getByTestId('chat-voice-live')).toHaveCount(0)
  await expect(host.getByTestId('voice-live')).toHaveCount(0)
  expect((await sessions(host))[0]!.aborted).toBe(1)

  await host.getByRole('button', { name: ui('room.microphone') }).click()
  await expect(toggle).toBeEnabled()
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  expect((await sessions(host)).at(-1)!.starts).toBe(1)
  await failure(host, 'not-allowed')
  await expect(host.getByTestId('voice-error')).toHaveText(ui('voice.error.denied'))
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')

  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await host.getByTestId('voice-revoke').click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(host.getByTestId('voice-revoke')).toHaveCount(0)
  await toggle.click()
  await expect(host.getByTestId('voice-consent')).toBeVisible()
})

test('the recognition language follows the language of the participant and the consent is remembered', async ({ browser }) => {
  const { host, guest } = await pair(browser, { guestEnglish: true })
  await guest.getByTestId('voice-toggle').click()
  await guest.getByTestId('voice-accept').click()
  expect(await sessions(guest)).toEqual([{ lang: 'en-US', starts: 1, aborted: 0 }])
  // The interface language does not change the language that is recognised, and the card says which one it is.
  await expect(guest.getByTestId('voice-language')).toContainText(uiIn('en', 'entry.langEn'))
  await guest.getByRole('button', { name: 'UK', exact: true }).click()
  await expect(guest.getByTestId('voice-language')).toContainText(ui('entry.langEn'))

  await recognised(guest, 'hello how are you')
  await expect(host.getByTestId('message').filter({ hasText: 'hello how are you' }).getByTestId('voice-mark')).toHaveCount(1, { timeout: 8000 })

  await guest.reload()
  await expect(guest.getByTestId('voice-revoke')).toBeVisible()
  await guest.getByTestId('voice-toggle').click()
  await expect(guest.getByTestId('voice-consent')).toHaveCount(0)
  await expect(guest.getByTestId('voice-toggle')).toHaveAttribute('aria-pressed', 'true')
})

test('without speech recognition the button is disabled with an explanation and chat still works', async ({ browser }) => {
  const { host, guest } = await pair(browser, { supported: false })
  await expect(host.getByTestId('voice-toggle')).toBeDisabled()
  await expect(host.getByTestId('voice-note')).toHaveText(ui('voice.unsupported'))
  await host.getByRole('textbox', { name: ui('chat.input') }).fill('працює без голосу')
  await host.getByRole('button', { name: ui('chat.send'), exact: true }).click()
  await expect(guest.getByTestId('message').filter({ hasText: 'працює без голосу' })).toHaveCount(1)
})
