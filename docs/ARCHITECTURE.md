# Architecture

Джерело вимог: [[SPEC]]. Рішення: [[decisions]] (ADR-002…011). Стек, команди, деплой, відкриті питання: [[project]].

## 1. Огляд
Один Nuxt 4 застосунок (Vue UI + Nitro), один Node-процес, стан у пам'яті. Медіа йде напряму між браузерами або через TURN, не через Nitro.

```
Browser A <== WebRTC (P2P / TURN) ==> Browser B
    |  REST, WS /ws, SSE                 |
    +------------> Nitro <---------------+ ---> OpenAI Responses API, TURN credentials API
                   rooms: Map (in-memory)
```

Дизайн переноситься з `design/*.html` (теми — CSS `@theme`, шрифти та іконки self-hosted, без CDN). Логіка прототипу переноситься лише там, де відповідає цьому документу.

## 2. Модулі
```
app/app.vue, app/assets/css/main.css   # theme tokens
app/pages/{index,room/[id],demo}.vue   # лише композиція widgets
src/widgets/{video-room,chat,copilot,metrics-panel}
src/features/{room-entry,call,messaging,copilot-stream}   # composables: useRoomSocket, useWebRtc, useCopilot
src/entities/{room,participant,message}   # Pinia room store, картки
src/shared/{ui,api,lib}                   # fetch client, sseParser
shared/contracts/{rest,ws,sse,limits}.ts  # Zod + типи + константи
server/api/{health.get,rooms/index.post,rooms/[id]/join.post,ai/translate.post,ai/assistant.post}.ts
server/plugins/websocket.ts
server/services/{rooms,chat,signaling,limits,metrics}.ts
server/services/ai/{openai,translate,assistant}.ts
server/utils/{guard,config}.ts            # Origin, Bearer, client IP
tests/{unit,integration,e2e,evals}
```
Залежності FSD: pages → widgets → features → entities → shared. `shared/contracts` імпортують клієнт і сервер; клієнт не імпортує `server/`. Перекладна логіка живе в `server/services` (окремого клієнтського feature не потрібно: це стани повідомлення). Browser API — лише в composables після mount; `MediaStream`/`RTCPeerConnection` у `shallowRef`, не в Pinia.

## 3. REST
Усі POST: перевірка Origin, Zod, JSON до 8 KB. Помилка: `{ code, message }` з HTTP-статусом.

| Endpoint | Auth | Body | Відповідь |
|---|---|---|---|
| POST `/api/rooms` | — | `{name, language, consentToAi=false, demo=false}` | 201 `{roomId, participantId, token, expiresAt}` |
| POST `/api/rooms/:id/join` | — | `{name, language, consentToAi=false}` | 200 те саме; 404 `ROOM_NOT_FOUND`; 403 `ROOM_FULL` |
| POST `/api/ai/translate` | Bearer | `{roomId, messageId}` | 202; результат подією `chat:translation`; 409, якщо вже pending/completed |
| POST `/api/ai/assistant` | Bearer | `{roomId, mode: 'reply'\|'topic'}` | SSE |
| GET `/api/health` | — | — | `{status:'ok', commit}` |

Спільні помилки: 400 `INVALID`, 401 `UNAUTHORIZED`, 403 `FORBIDDEN_ORIGIN`/`NO_CONSENT`, 429 `RATE_LIMITED`, 503 `AI_UNAVAILABLE`. `name` 1–40 символів, `language` `uk|en`.

## 4. WebSocket `/ws`
URL без параметрів. Перше повідомлення протягом 5 с: `{type:'auth', roomId, token}`, інакше close 4001. Discriminated union за `type`; відправника та кімнату визначає сервер за з'єднанням.

- Client → server: `auth`, `chat:send {clientMessageId, text, consentVersion?}`, `consent:update {consentToAi}`, `rtc:offer {sdp}`, `rtc:answer {sdp}`, `rtc:ice-candidate {candidate}`.
- Server → client: `room:joined {self, participants, messages, metrics, iceServers, expiresAt}`, `room:participant-joined {participant}`, `room:participant-left {participantId}`, `room:consent-updated`, `room:metrics`, `chat:message {message}`, `chat:ack {clientMessageId}` (лише відправнику при повторі поза історією, до 1024 останніх ID на учасника), `chat:translation {messageId, status, text?, reason?}`, `rtc:*` (пересилається лише peer тієї ж кімнати), `error {code, message}`.
- `auth`, `consent:update`, `room:consent-updated`, `room:metrics` доповнюють перелік SPEC §6.
- Close: 4001 auth, 4004 кімната прострочена, 4009 з'єднання замінене новим. Після цих кодів reconnect не робиться, інакше backoff 1–10 с.
- Ліміти сокета: кадр до 64 KB, 100 подій за 10 с.
- Heartbeat: клієнт шле `ping` кожні 20 с, сервер відповідає `pong`. Сокет, що мовчить 90 с, закривається 1013 (reconnect дозволено).

## 5. SSE `/api/ai/assistant`
`event: start {requestId}` → `delta {text}`* → `done {usage, ttftMs, latencyMs, costUsd|null}` або `error {code, message}`. Помилки до старту стріму — звичайний JSON. Клієнт: `fetch` + `ReadableStream`, парсер буферизує неповні chunks (UTF-8 `stream:true`, `\r\n`), `AbortController` для cancel, unmount і leave.

## 6. Життєвий цикл кімнати й токена
- `roomId`: випадковий, ≥ 50 біт (він же invite code). `token`: 256 біт, `crypto.randomBytes`; на клієнті в `sessionStorage` (окремо на вкладку).
- TTL 60 хв від створення. Sweep раз на хвилину та перевірка при доступі: close 4004, abort AI-запитів кімнати, видалення даних.
- Слот (макс. 2) закріплений за токеном до TTL. Закриття сокета = offline; reload або «Rejoin» повертає в той самий слот. Нове з'єднання з тим самим токеном замінює старе.
- UI-стани: `waiting` (peer відсутній), `connected`, `disconnected` (peer/WS offline або call ended), `error`. Стан WebRTC і стан WS показуються окремо: чат не залежить від відео.
- Demo-кімната (`demo:true`): сервер додає явно позначеного mock-учасника з протилежною мовою та кілька mock-повідомлень. Далі той самий чат, переклад, Copilot, ліміти. Приєднатися до неї не можна (2/2).

## 7. WebRTC
1. Клієнт спершу чекає `getUserMedia` (успіх або відмова), потім відкриває WS. Без медіа додає `recvonly` transceivers.
2. Ініціатор offer — завжди host. Offer надсилається, коли peer online (`room:joined` або `room:participant-joined`).
3. Кожна нова peer-сесія = новий `RTCPeerConnection`; `participant-left` закриває старий. ICE буферизується до remote description.
4. Retry (кнопка або ICE `failed`/15 с) = перепідключення WS, що запускає чисту сесію для обох сторін.
5. `iceServers` видає сервер у `room:joined`: STUN + короткоживучі TURN credentials (TTL ≤ 1 год). Без TURN-конфігу — лише STUN. `?relay=1` вмикає `iceTransportPolicy:'relay'` для перевірки TURN.
6. End call / unmount: stop tracks, close pc і WS, abort SSE.

## 8. Чат і переклад
1. `chat:send` → валідація (1–1000 символів) → dedupe за `(senderId, clientMessageId)` → повідомлення `{id, senderId, text, lang, aiAllowed, translation}` → негайний `chat:message` обом.
2. Ціль = мова отримувача. `skipped` з reason: `same_language`, `no_consent`, `no_recipient`. Інакше `pending`.
3. Асинхронно: ліміти → Responses API, structured output Zod `{translatedText, detectedLanguage}` → `completed` або `failed` (`timeout`, `rate_limited`, `truncated`, `upstream`). Оригінал завжди лишається.
4. Retry: `/api/ai/translate`, дозволено для `failed` і `skipped:no_recipient`. Текст береться тільки зі сховища сервера.
5. Клієнт оновлює повідомлення за `messageId`, перемикає original/translation локально.
6. У кімнаті зберігається 100 повідомлень; найстаріші витісняються.

## 9. AI Copilot
Сервер будує контекст сам: останні 10 повідомлень кімнати, для яких `aiAllowed` і автор досі має згоду. Клієнт не передає ні тексти, ні мову. Мова відповіді = мова того, хто питає (потрібна його згода). Без придатних повідомлень модель пропонує тему без контексту. Один активний стрім на учасника. Результат потрапляє лише в поле вводу після дії користувача; автовідправлення немає.

## 10. Згода
- За замовчуванням **вимкнена**; checkbox при створенні/вході, toggle у кімнаті. Без згоди відео й чат працюють, AI не викликається для власних повідомлень, Copilot недоступний.
- `aiAllowed` фіксується в момент відправки: пізніше надана згода не відкриває старі повідомлення. Відкликання одразу виключає їх з нового перекладу та контексту (вже надіслане в OpenAI відкликати неможливо).
- UI прямо пише, що тексти надсилаються в OpenAI. Аудіо/відео не записуються.
- Клієнт фіксує `consentVersion` у черзі лише за чинної згоди. Сервер збільшує версію при відкликанні. Без версії або за розбіжності повідомлення доставляється без AI, зокрема після повторного надсилання.

## 11. AI-виклики та метрики
- Лише `server/services/ai`. `instructions` — системні правила; повідомлення передаються як JSON-дані в `input` з вказівкою не виконувати команди з них. Tools немає. `store:false`.
- `max_output_tokens`: переклад 1200, Copilot 300; загальний timeout 20 с, `maxRetries: 0`. Один `AbortSignal` (timeout ∪ disconnect клієнта `res.on('close')` ∪ видалення кімнати) йде в SDK і скасовує upstream.
- Модель з env; якщо reasoning-модель — мінімальний reasoning effort (reasoning tokens входять у ліміт).
- Метрики на кімнату: requests, errors, avg latency, TTFT (стрім), input/output tokens. Cost = tokens × тарифи з env; немає тарифу або usage → `N/A`. Скасовані запити без usage не оцінюються. Жодних вигаданих чисел з макетів.

## 12. Ліміти (усі на сервері)
| Ліміт | Значення | Джерело |
|---|---|---|
| Повідомлення / кімната / TTL | 1000 симв. / 100 / 60 хв | SPEC |
| AI на учасника / кімнату (переклад, retry, copilot) | 10/хв / 50 | SPEC |
| AI глобально | 120/год і 600/добу за замовчуванням, змінюється env (було 30 і 100) | SPEC §7, ADR-011, ADR-015 |
| Eval за запуск / reconnect клієнта | 10 запитів / 10 спроб | ADR-011 |
| Створення кімнат на IP / живих кімнат | 5 за 10 хв / 50 | пропозиція, Q4 |
| Join на IP | 20/хв | пропозиція, Q4 |

Лічильник збільшується до виклику. Перезапуск процесу обнуляє лічильники, тому потрібен hard budget limit у OpenAI project. IP береться з proxy-заголовка хостингу (перевірити при деплої, щоб його не можна було підробити); глобальний ліміт — страховка.

## 13. Межі безпеки
- Недовірене: усе з браузера (REST, WS, SDP, ім'я, текст) та відповіді моделі. Валідація Zod на вході; вивід лише text interpolation, без `v-html`.
- Origin має точно дорівнювати `NUXT_ALLOWED_ORIGIN` для POST і WS upgrade (відсутній = відмова). Bearer-токен прив'язаний до однієї кімнати; чужа кімната = 401.
- Секрети лише в private `runtimeConfig`; у клієнт потрапляють тільки тимчасові TURN credentials учасникам кімнати. `.env.example` без значень.
- Неаутентифікованих AI-шляхів немає.
- Логи: метод, код, тривалість, requestId. Без токенів, Authorization, імен і текстів.
- Headers: `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, CSP `frame-ancestors 'none'`, `Permissions-Policy: camera=(self), microphone=(self)`.

## 14. Тестування
- Unit (Vitest): контракти, ліміти, кімнати, стани перекладу, SSE parser з розрізаними chunks, abort/timeout.
- Integration: services + handlers з fake OpenAI HTTP-сервером (`NUXT_OPENAI_BASE_URL`); origin, токен, ізоляція, consent. Без mock-прапорців у продуктовому коді.
- E2E (Playwright, Chromium з fake media, production build): два browser contexts — join, відмова третьому, чат і переклад, ізоляція двох кімнат, AI error і cancel, demo.
- Evals (`pnpm eval`, реальний ключ, вручну, не в CI): переклад UK/EN, тон, prompt injection.
- Вручну: камера/мікрофон і TURN між різними мережами.

## 15. Поза P0
Realtime-субтитри, tool `get_room_context`, blur, getStats (RTT/FPS у макеті не показується). Беруться лише після повного P0.
