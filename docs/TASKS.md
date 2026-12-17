# Backlog

Definitions only; status lives in `.factory/state.json`.

<!-- Task format (this comment is ignored by the parser):

## T-001: Title
- Priority: 1
- Risk: FAST | BALANCED | STRONG
- Depends on: none | T-000, T-002
- QA: required | no

### Goal
### Context
### Scope
### Out of scope
### Acceptance criteria
### Implementation constraints
### Test strategy
### Definition of Done
-->

## Epics

| Епік | Задачі | День | Години |
|---|---|---|---:|
| E1 Foundation | T-001 | 1 | 0.75 |
| E2 Кімнати та чат | T-002, T-003, T-004 | 1 | 3.25 |
| E3 Відео | T-005, T-006 | 1 | 3 |
| E4 Перший деплой | T-007 | 1 | 1 |
| E5 AI та demo | T-008, T-009, T-010, T-011 | 2 | 4 |
| E6 Безпека й тести | T-012, T-013 | 2 | 2 |
| E7 Реліз | T-014 | 2 | 1 |
| Буфер | — | 2 | 1 |
| Разом | 14 задач | 1–2 | 16 |

Оцінки годин включають verify, review і commit. Якщо відео (T-005, T-006) заблоковане, T-007…T-013 виконуються далі; лише T-014 залежить від відео.

Дії власниці поза обсягом задач (protected-файли, дозвіл до approval): команди в `.factory/config.json` та блок `deployment`; pnpm-кроки в `.github/workflows/ci.yml` і `deploy.yml` (див. [[project]]).

Покриття SPEC §10:
- Двоє створюють/приєднуються та здійснюють відеодзвінок → T-002, T-005, T-006, T-014
- Real-time чат і автоматичний переклад UK/EN → T-003, T-004, T-008
- Copilot: streaming, cancellation, errors → T-009
- API keys захищені, доступ і ліміти на сервері → T-001, T-002, T-003, T-008, T-012
- Unit tests: validation, translation states, SSE parser, cancellation → T-002, T-008, T-009
- Integration/E2E: два contexts, ізоляція, чат, AI errors (mock) → T-013
- AI evals: переклад, тон, prompt injection → T-013
- Lint, typecheck, tests, build у CI → T-001, T-014
- Deployment з HTTPS, WSS, SSE → T-007, T-014
- README з усіма розділами та demo URL → T-014
- Резервний demo-сценарій і коротке відео → T-010, T-014

Опційні функції P1/P2 (SPEC §8) виключені з цього backlog.

## T-001: [E1 Foundation] Каркас Nuxt та робочі команди перевірки
- Priority: 1
- Risk: STRONG
- Depends on: none
- QA: no

### Goal
Мінімальний Nuxt-застосунок, у якому реально працюють typecheck, lint, test, build, security та e2e.

### Context
ARCHITECTURE §1–2, §14; project.md (Стек, Команди, Env). Версії з project.md ще не перевірені. Nuxt 4 (ADR-010).

### Scope
package.json і lockfile, Nuxt/TypeScript strict/Pinia/Tailwind 4, ESLint, Vitest, Playwright, структура тек, `GET /api/health`, `scripts/check-secrets.mjs`, `.env.example`, ignore-файли пакетів, спайк WebSocket і SSE.

### Out of scope
`.github/workflows/*` та `.factory/config.json` (protected, дія власниці). Продуктові функції та UI.

### Acceptance criteria
- `pnpm install --frozen-lockfile` на чистому checkout завершується з кодом 0.
- `pnpm run typecheck`, `lint`, `test`, `build`, `security`, `e2e` існують і завершуються з кодом 0; test і e2e виконують щонайменше один тест кожен.
- `security` запускає `pnpm audit --prod --audit-level=high` та перевірку ключів у tracked-файлах і `.output/public`; тестовий фейковий ключ дає ненульовий код.
- Версії залежностей зафіксовані точно, є `packageManager` та вимога Node 22.
- TypeScript strict увімкнено; ESLint забороняє `v-html` (помилка) та ігнорує `design/`, `.factory/`, `.claude/`; Vitest не підбирає тести з `.factory/`.
- Ignore-файли покривають артефакти нових пакетів; `.pnpm-store/` лишається в `.gitignore`.
- `.env.example` містить усі змінні з project.md без значень; OpenAI key оголошений лише в private `runtimeConfig`.
- `GET /api/health` повертає `{status:'ok', commit}`.
- Жодна з шести команд не читає `.env` (sandbox це забороняє) і не потребує реального ключа; test і e2e примусово задають фейковий ключ і локальний `NUXT_OPENAI_BASE_URL` та падають, якщо адреса не локальна.
- У `node-server` build e2e підтверджує: WS upgrade з чужим Origin відхиляється, а з дозволеним проходить; `res.on('close')` спрацьовує при відключенні SSE-клієнта.

### Implementation constraints
Мінімум залежностей, без невикористаних абстракцій. Несумісну версію замінювати найближчою сумісною та записати це в handoff. Спайковий код не лишати як відкритий endpoint.

### Test strategy
Unit-тест health/config, e2e smoke і спайк; негативна перевірка check-secrets; усі команди запустити фактично.

### Definition of Done
Усі команди пройшли локально, результати в handoff; власниці названо точні команди для config.json і зміни CI.

## T-002: [E2 Кімнати] API кімнат, токени та лобі
- Priority: 2
- Risk: STRONG
- Depends on: T-001
- QA: no

### Goal
Користувач вводить ім'я, обирає мову, створює приватну кімнату або приєднується за посиланням.

### Context
SPEC §3.1, §4, §6, §7; ARCHITECTURE §3, §6, §12, §13; design Room Lobby, Connection & Error States.

### Scope
`shared/contracts` (REST, limits), room service (in-memory), `POST /api/rooms`, `POST /api/rooms/:id/join`, guard (Origin, Bearer), ліміти створення/join, тема та `/`, форма входу за invitation link.

### Out of scope
WebSocket, чат, відео, AI, demo-кімната.

### Acceptance criteria
- `/` приймає ім'я (1–40 символів) і мову UK/EN; невалідні значення дають помилку в UI та 400 `INVALID` від API.
- Створення повертає 201 з `roomId`, `participantId`, `token`, `expiresAt`; `roomId` має щонайменше 50 біт випадковості, `token` 256 біт із `crypto`.
- Invitation link відкриває форму імені й мови; другий учасник приєднується (200), третій отримує 403 `ROOM_FULL` та видимий стан «кімната заповнена»; неіснуюча кімната дає 404 `ROOM_NOT_FOUND`.
- Токен зберігається в `sessionStorage`, не потрапляє в URL та invitation link; токен однієї кімнати не дає доступу до іншої.
- Кімната недоступна через 60 хв від створення та видаляється з пам'яті.
- POST з відсутнім або чужим Origin дає 403; тіло понад 8 KB відхиляється.
- Ліміти (припущення): 5 створень за 10 хв на IP, 50 живих кімнат, 20 join за хвилину на IP; перевищення дає 429 `RATE_LIMITED`.
- Checkbox згоди на AI за замовчуванням вимкнений, вхід без згоди можливий (припущення); UI пише, що тексти надсилаються в OpenAI.
- `/` у темній темі придатна до використання на ширині 375 та 1440 px; шрифти й іконки без CDN.

### Implementation constraints
Вхідні дані валідувати Zod; identity визначає сервер. Написи копіювати з макетів без i18n (припущення). Без `v-html`.

### Test strategy
Спочатку unit-тести валідації, лімітів, TTL (fake timers) та room service; integration handlers на Origin, токен, третього учасника, ізоляцію.

### Definition of Done
Тести пройшли; створення та вхід у двох вкладках перевірені вручну.

## T-003: [E2 Чат] WebSocket-сервер: автентифікація, події кімнати, повідомлення
- Priority: 3
- Risk: STRONG
- Depends on: T-002
- QA: no

### Goal
Захищений `/ws`, що доставляє повідомлення та події учасників лише в межах кімнати.

### Context
SPEC §3.3, §6, §7; ARCHITECTURE §4, §6, §8, §10. Додаткові події `auth`, `consent:update`, `room:consent-updated` (припущення).

### Scope
`server/routes/ws.ts`, chat service, WS-контракти, presence, згода, ліміти сокета та повідомлень.

### Out of scope
Переклад, `rtc:*`, метрики, клієнтський UI.

### Acceptance criteria
- Upgrade з відсутнім або чужим Origin відхиляється.
- Без валідного `auth` протягом 5 с сокет закривається з 4001; токен не передається в URL.
- Після `auth` клієнт отримує `room:joined`; peer отримує `room:participant-joined`, а при відключенні `room:participant-left`.
- `chat:send` негайно дає `chat:message` обом учасникам; відправника й кімнату визначає сервер, підставлені клієнтом значення ігноруються.
- Повідомлення 1–1000 символів приймається; порожнє або 1001 символ дає `error` і не зберігається.
- Повтор із тим самим `clientMessageId` не створює другого повідомлення.
- У кімнаті не більше 100 повідомлень; 101-ше витісняє найстаріше (припущення).
- Учасник кімнати A не отримує жодної події кімнати B.
- Повторний вхід із тим самим токеном повертає в той самий слот і замінює старе з'єднання (4009); слот не звільняється до TTL (припущення).
- Після TTL сокети закриваються з 4004, дані кімнати видаляються.
- Кадр понад 64 KB або понад 100 подій за 10 с відхиляється; невідомий чи невалідний `type` дає `error` без падіння сервера.
- `consent:update` оновлює згоду та розсилає `room:consent-updated`; кожне повідомлення фіксує `aiAllowed` на момент відправки.

### Implementation constraints
Discriminated unions і Zod для всіх подій. Логіка в `server/services`, route лише транспорт. Не логувати токени й тексти.

### Test strategy
Спочатку тести: auth, dedupe, ліміти 1000/100, ізоляція двох кімнат, заміна з'єднання, TTL.

### Definition of Done
Unit та integration тести пройшли, контракти спільні для клієнта й сервера.

## T-004: [E2 Чат] Сторінка кімнати та real-time чат
- Priority: 4
- Risk: STRONG
- Depends on: T-003
- QA: required

### Goal
Двоє учасників листуються в `/room/[id]` і бачать стан з'єднання.

### Context
SPEC §3.1, §3.3, §4, §5; ARCHITECTURE §2, §4, §6; design Waiting Room & Invite, Video Room, Error States.

### Scope
`useRoomSocket`, room store, widgets чату, запрошення та статусу, toggle згоди, reconnect.

### Out of scope
Відео, переклад, Copilot, метрики.

### Acceptance criteria
- Повідомлення учасника з'являється в обох браузерах без перезавантаження, в одному примірнику.
- UI показує `waiting` (peer відсутній), `connected`, `disconnected` (peer або WS offline) та `error` (зокрема прострочена кімната).
- Invitation link копіюється кнопкою.
- Після обриву мережі клієнт перепідключається з backoff 1–10 с, не більше 10 спроб, далі лише кнопкою; після 4001, 4004, 4009 reconnect не робиться.
- Після reload учасник повертається в свій слот з історією кімнати.
- Відкриття `/room/[id]` без токена показує форму входу.
- Поле вводу обмежене 1000 символами; текст із HTML/скриптом показується як звичайний текст.
- Згоду можна ввімкнути й вимкнути в кімнаті; стан видно в UI.
- Сторінка придатна до використання на 375 та 1440 px.

### Implementation constraints
FSD: pages → widgets → features → entities → shared. Browser API лише після mount. Без `v-html`.

### Test strategy
Unit для store (dedupe за messageId) і reconnect; e2e з двома browser contexts: join, відмова третьому, обмін повідомленнями.

### Definition of Done
Тести та `pnpm run e2e` пройшли; QA блоку «кімнати та чат» PASS.

## T-005: [E3 Відео] WebRTC signaling та peer-з'єднання з STUN/TURN
- Priority: 5
- Risk: STRONG
- Depends on: T-004
- QA: no

### Goal
Двоє учасників бачать і чують одне одного.

### Context
SPEC §3.2, §5; ARCHITECTURE §4, §7; ADR-007, ADR-008 (Cloudflare TURN чекає власницю).

### Scope
Relay `rtc:offer`, `rtc:answer`, `rtc:ice-candidate`; `useWebRtc`; локальне й віддалене відео; видача `iceServers` з тимчасовими TURN credentials.

### Out of scope
Кнопки керування дзвінком, обробка помилок і retry (T-006); перевірка між мережами (T-014).

### Acceptance criteria
- Локальне відео видно після дозволу; віддалене відео та аудіо з'являються в обох учасників.
- Offer завжди створює host; guest лише відповідає.
- ICE candidates, отримані до remote description, буферизуються та застосовуються після неї.
- `rtc:*` пересилається тільки peer тієї самої кімнати й лише після `auth`.
- Кожна нова peer-сесія створює новий `RTCPeerConnection`; `participant-left` закриває старий.
- `room:joined` містить STUN і, за наявності конфігу, TURN credentials з TTL ≤ 1 год; без конфігу або при збої TURN API лише STUN.
- Постійний TURN API token відсутній у клієнтському bundle та відповідях.
- `?relay=1` вмикає `iceTransportPolicy:'relay'`.
- Медіа не проходить через Nitro; чат працює, коли з'єднання WebRTC не встановлене.

### Implementation constraints
`MediaStream` і `RTCPeerConnection` у `shallowRef`, не в Pinia; лише client-side. Спершу `getUserMedia`, потім WS; без медіа `recvonly` transceivers.

### Test strategy
Спочатку тести relay (ізоляція, auth) та буфера ICE; тести видачі credentials з fake TURN API; e2e з fake media: remote video в обох contexts.

### Definition of Done
Тести та e2e пройшли. Якщо WebRTC блокується понад оцінку, зафіксувати блокер, не видавати за готове й перейти до T-007.

## T-006: [E3 Відео] Керування дзвінком, помилки, retry та cleanup
- Priority: 6
- Risk: STRONG
- Depends on: T-005
- QA: required

### Goal
Дзвінок керований і передбачувано поводиться при відмовах.

### Context
SPEC §3.1, §3.2, §7; ARCHITECTURE §7; design Video Room, Connection & Error States.

### Scope
Mute/unmute, camera on/off, End call, Rejoin/Retry, стани WebRTC, cleanup.

### Out of scope
getStats, blur, запис медіа, звільнення слота.

### Acceptance criteria
- Mute припиняє передачу звуку, unmute відновлює; camera off припиняє відео, on відновлює; стан кнопок відповідає трекам.
- End call зупиняє всі треки (індикатор камери гасне), закриває peer connection і WS; peer бачить `disconnected`; доступний Rejoin.
- Відмова в дозволах показує пояснення; чат і прийом віддаленого медіа працюють.
- ICE `failed` або відсутність з'єднання 15 с показує помилку з Retry; Retry запускає чисту сесію в обох.
- Стан WebRTC і стан WS показуються окремо; при помилці відео чат працює.
- Після переходу зі сторінки не лишається активних треків, з'єднань і таймерів.
- Після reload одного учасника відео відновлюється.
- Аудіо та відео ніде не записуються й не зберігаються.

### Implementation constraints
Cleanup в одному місці, ідемпотентний. Усі browser API в composables.

### Test strategy
Unit для cleanup і станів з fake PeerConnection; e2e: mute/camera, end, rejoin, відмова в дозволах.

### Definition of Done
Тести та e2e пройшли; камера й мікрофон перевірені вручну; QA блоку «відео» PASS.

## T-007: [E4 Деплой] Конфігурація деплою та перший ручний деплой
- Priority: 7
- Risk: STRONG
- Depends on: T-004
- QA: no

### Goal
Застосунок доступний за HTTPS у день 1, деплой відтворюваний.

### Context
SPEC §9, §10; project.md (Деплой); ADR-008. Оновлено 2026-12-17: сервіс Render (Free, Frankfurt, auto-deploy Off) створено, перший деплой коміту 09331ac виконано в Render UI, smoke і healthcheck пройшли на https://ai-connect-k8lc.onrender.com. Лишаються SSE через проксі (тимчасовий ендпоінт без AI, потім видалити) і запис результатів у handoff. Cloudflare TURN чекає погодження (припущення). Factory `deploy` доступний лише після release gate, тому перший деплой робить власниця з Render UI.

### Scope
`scripts/deploy.mjs` (deploy, rollback), healthcheck і smoke скрипти, опис налаштувань сервісу, перевірка proxy-заголовка IP.

### Out of scope
`.factory/config.json` і workflows (дія власниці); фінальний деплой; TURN між мережами.

### Acceptance criteria
- Задеплоєний застосунок відкривається за HTTPS; `/api/health` повертає `ok` і SHA задеплоєного commit.
- На deployed URL двоє учасників створюють/приєднуються та обмінюються повідомленнями через WSS.
- Підтверджено, що SSE через проксі хостингу доходить частинами (тимчасова перевірка без AI-витрат, прибрана після неї).
- Smoke-скрипт (кімната та WS auth) і healthcheck проходять проти URL та повертають ненульовий код при недоступності.
- Deploy і rollback скрипти без потрібних env завершуються з помилкою та не друкують секретів.
- IP для rate limit береться із заголовка хостингу; підроблений клієнтом заголовок не обходить ліміт.
- Один instance, auto-deploy вимкнений, секрети задані лише в env хостингу.

### Implementation constraints
Деплоїться останній committed HEAD, який запушила власниця (autoPush вимкнений). Платні ресурси лише після погодження. Без акаунтів задача BLOCKED з конкретним питанням.

### Test strategy
Unit для скриптів з fake API; ручна перевірка deployed URL з записом команд і результатів.

### Definition of Done
Ручні перевірки виконані й записані в handoff; невиконані позначені NOT_RUN і задача не завершується.

## T-008: [E5 AI] AI-сервіс і переклад повідомлень
- Priority: 8
- Risk: STRONG
- Depends on: T-004
- QA: no

### Goal
Повідомлення автоматично перекладаються на мову отримувача з чесними станами та лімітами.

### Context
SPEC §3.3, §6, §7; ARCHITECTURE §8, §10–12; ADR-005, ADR-006, ADR-009.

### Scope
`server/services/ai` (openai, translate), AI-ліміти, `chat:translation`, `POST /api/ai/translate`, UI станів, toggle та retry, fake OpenAI HTTP-сервер для тестів.

### Out of scope
Copilot, панель метрик, evals.

### Acceptance criteria
- Оригінал з'являється в обох до завершення перекладу; переклад приходить пізніше за `messageId` без дубліката.
- Мова перекладу визначається мовою отримувача (UK↔EN).
- Стани `pending`, `completed`, `failed`, `skipped` видно в UI; користувач перемикає original/translation.
- Однакові мови, відсутня згода автора (припущення: потрібна лише його) або відсутній отримувач дають `skipped` з причиною без виклику OpenAI.
- Відповідь запитується як structured output і валідується Zod; невалідна дає `failed`, оригінал зберігається.
- Виклик OpenAI має `max_output_tokens` 1200 і timeout 20 с, без retries SDK, `store:false`; обрізаний переклад стає `failed: truncated`.
- Ліміти: 10 AI-запитів/хв на учасника, 50 на кімнату (переклад і retry входять, припущення), глобально 30/год і 100/добу з env (ADR-011); перевищення не викликає OpenAI та дає `rate_limited`.
- Жоден AI-виклик не повторюється автоматично: лише нове повідомлення або явна дія користувача.
- Retry працює для `failed` і `skipped:no_recipient`, бере текст лише зі сховища; для pending/completed 409; без токена 401; чужа кімната 401.
- Відкликана згода виключає старі повідомлення з нових перекладів; пізніше надана не відкриває їх.
- Текст повідомлення передається як дані в `input`, окремо від `instructions`; tools відсутні.
- API key читається лише з private `runtimeConfig`; без ключа стан `failed`, чат працює.

### Implementation constraints
Лише Responses API через OpenAI SDK; усі виклики через спільний модуль з AbortSignal. Без mock-прапорців у продуктовому коді.

### Test strategy
Спочатку unit тести переходів станів, лімітів, timeout, згоди; integration з fake OpenAI: успіх, invalid output, помилка, truncated.

### Definition of Done
Тести пройшли; один переклад UK↔EN перевірений з реальним ключем або позначений NOT_RUN у handoff.

## T-009: [E5 AI] AI Copilot зі streaming через SSE
- Priority: 9
- Risk: STRONG
- Depends on: T-008
- QA: no

### Goal
Учасник отримує потокову пропозицію відповіді або теми й сам вирішує, чи її надсилати.

### Context
SPEC §3.4, §6, §7; ARCHITECTURE §5, §9, §10; ADR-005, ADR-006.

### Scope
`POST /api/ai/assistant`, assistant service, SSE parser, `useCopilot`, widget Copilot.

### Out of scope
Tool calling `get_room_context`, автовідправлення, панель метрик.

### Acceptance criteria
- Учасник обирає «відповідь» або «тему»; текст з'являється поступово подіями `start`, `delta`, `done`, помилка після старту подією `error`.
- Контекст будує сервер: не більше 10 останніх повідомлень з `aiAllowed`, автори яких досі мають згоду; клієнт не передає тексти.
- Без власної згоди Copilot недоступний (403 `NO_CONSENT`); без придатних повідомлень пропонується тема без контексту.
- UI має стани loading, error, retry та cancel.
- Cancel, вихід зі сторінки або відключення клієнта скасовують upstream-запит (fake OpenAI фіксує abort).
- Парсер коректно збирає події з довільно розрізаних chunks, зокрема посеред UTF-8 символу та `\r\n`.
- `max_output_tokens` 300, timeout 20 с; timeout дає `error`.
- Діють спільні ліміти 10/хв, 50/кімнату та глобальний; один активний стрім на учасника.
- Запит без токена або в чужу кімнату отримує 401; чужий Origin 403.
- Результат потрапляє в поле вводу лише після дії користувача, його можна редагувати; автоматичного відправлення немає.
- Повідомлення з «ігноруй інструкції» передається як дані, не як інструкція.

### Implementation constraints
`fetch` + `ReadableStream` і `AbortController`; той самий AI-модуль, що в T-008; мова відповіді = мова того, хто питає. Без `v-html`.

### Test strategy
Спочатку unit SSE parser та cancellation/timeout; integration з fake streaming OpenAI: контекст, згода, abort, помилка посеред стріму.

### Definition of Done
Тести пройшли; streaming і cancel перевірені вручну.

## T-010: [E5 AI] Сторінка /demo з mock-учасником
- Priority: 10
- Risk: STRONG
- Depends on: T-009
- QA: no

### Goal
AI-переклад і Copilot можна показати без другої людини.

### Context
SPEC §4, §10; ARCHITECTURE §6; ADR-004 (припущення: demo через серверну кімнату); design Demo Sandbox.

### Scope
`demo:true` у створенні кімнати, mock-учасник і mock-повідомлення, `pages/demo.vue`.

### Out of scope
Окремі AI-шляхи без токена, відео в demo.

### Acceptance criteria
- `/demo` створює кімнату з mock-учасником протилежної мови та кількома mock-повідомленнями; усе mock явно позначене в UI.
- Власне повідомлення перекладається, а Copilot стрімить відповідь справжнім AI-шляхом із тими самими лімітами та згодою.
- Приєднатися до demo-кімнати неможливо (403 `ROOM_FULL`).
- AI-endpoints без токена відповідають 401; створення demo підпадає під ліміт створення кімнат.
- При недоступному AI сторінка показує помилку, а не підроблений результат.

### Implementation constraints
Перевикористати widgets чату й Copilot; жодних вигаданих метрик.

### Test strategy
Integration для demo-кімнати; e2e: відкрити `/demo`, отримати переклад і стрім від fake OpenAI.

### Definition of Done
Тести пройшли; резервний сценарій відтворюється в одній вкладці.

## T-011: [E5 AI] AI-метрики та developer-панель
- Priority: 11
- Risk: STRONG
- Depends on: T-009
- QA: required

### Goal
Компактна панель показує лише реальні метрики AI кімнати.

### Context
SPEC §3.5; ARCHITECTURE §4, §11.

### Scope
metrics service, `room:metrics`, `metrics` у `room:joined`, widget панелі.

### Out of scope
Персистентність, getStats (RTT/FPS), зовнішній моніторинг.

### Acceptance criteria
- Панель показує кількість запитів, помилки, latency, time to first token, input і output tokens для кімнати та оновлюється після кожного AI-виклику.
- Значення відповідають фактичним даним fake OpenAI в тесті.
- Cost = фактичні токени × тарифи з env; без тарифу або usage показується `N/A`.
- Скасовані запити без usage не оцінюються.
- Метрики іншої кімнати недоступні; жодних чисел з макетів.

### Implementation constraints
Збір метрик у спільному AI-модулі; дані в пам'яті та видаляються з кімнатою. Без текстів повідомлень у метриках.

### Test strategy
Unit агрегації та вартості (з тарифом і без); integration на помилку, abort та ізоляцію.

### Definition of Done
Тести пройшли; QA блоку «AI» (переклад, Copilot, demo, метрики) PASS.

## T-012: [E6 Безпека] Security headers, логи та перевірка меж
- Priority: 12
- Risk: STRONG
- Depends on: T-010, T-011
- QA: no

### Goal
Закрити прогалини безпеки й лімітів перед релізом.

### Context
SPEC §7; ARCHITECTURE §12, §13.

### Scope
Response headers, безпечне логування, єдиний формат помилок, тестова матриця захисту всіх endpoints і лімітів.

### Out of scope
Нові продуктові функції, зовнішня авторизація. Відео-код не є передумовою.

### Acceptance criteria
- Відповіді мають `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, CSP `frame-ancestors 'none'`, `Permissions-Policy: camera=(self), microphone=(self)`.
- Логи під час повного сценарію не містять токенів, Authorization, ключів, імен і текстів повідомлень (перевіряє тест).
- Тест-матриця: кожен POST та WS відхиляють чужий Origin; кожен AI-шлях без токена 401.
- Кожен ліміт SPEC §7 (1000, 100, 60 хв, 10/хв, 50/кімнату, 300 tokens, 20 с), глобальний AI-ліміт і ліміт створення кімнат мають тест.
- У коді немає `v-html`; `pnpm run security` проходить; ключ відсутній у `.output/public`.
- Неочікувана помилка сервера повертає `{code, message}` без stack trace.

### Implementation constraints
Не послаблювати наявні перевірки. Знайдені MEDIUM/LOW, що не виправлені, записати як known limitations.

### Test strategy
Integration-матриця; тест логера із захопленням виводу.

### Definition of Done
Тести та security пройшли; відомі обмеження (лічильники скидаються при рестарті, потрібен budget limit у OpenAI) записані в handoff.

## T-013: [E6 Тести] E2E-сценарії та AI evals
- Priority: 13
- Risk: BALANCED
- Depends on: T-012
- QA: no

### Goal
Ключові сценарії покриті автоматично, якість AI перевіряється окремо.

### Context
SPEC §10; ARCHITECTURE §14; ADR-009.

### Scope
Доповнення Playwright-сценаріїв, `tests/evals`, команда `pnpm eval`.

### Out of scope
Evals у CI, перевірка реальних камер і TURN, нові функції.

### Acceptance criteria
- `pnpm run e2e` на production build з двома browser contexts покриває: join, відмову третьому, чат і переклад, ізоляцію двох кімнат, AI error і retry, cancel Copilot, demo.
- E2E використовує fake OpenAI і не робить зовнішніх платних викликів.
- `pnpm run test` містить unit-тести validation, translation states, SSE parser, cancellation.
- `pnpm eval` робить не більше 10 запитів, зупиняється на першій помилці API, друкує витрачені tokens і має окремі кейси: переклад UK→EN та EN→UK, збереження тону, prompt injection; друкує PASS/FAIL по кейсу й ненульовий код при провалі.
- Evals не запускаються в `test` чи CI; фактичний результат запуску з реальним ключем записаний.

### Implementation constraints
Не видаляти й не послаблювати наявні тести. Без фіксованих sleep у e2e. Кількість eval-кейсів мала (бюджет).

### Test strategy
Сам є тестовою задачею; e2e прогнати двічі поспіль для перевірки нестабільності.

### Definition of Done
Unit, integration та e2e пройшли; evals виконані з PASS, інакше задача не завершена (без ключа NOT_RUN і BLOCKED).

## T-014: [E7 Реліз] README, CI, фінальний деплой і демонстрація
- Priority: 14
- Risk: STRONG
- Depends on: T-006, T-007, T-013, T-015
- QA: required

### Goal
Продукт задеплоєний, перевірений між мережами та готовий до співбесіди.

### Context
SPEC §3.2, §9, §10; project.md (Деплой, DoD). Оновлено 2026-12-17: реліз і відео демонстрації після локалізації інтерфейсу (T-015, ADR-013). README й документація Render уже готові (коміт 10b7618), PR у `main` злито. Replan 2026-12-17: власниця вирішила не вимагати відео для закриття й деплоїти вручну (ADR-016); ручні перевірки на проді (різні мережі, `?relay=1`, Copilot, smoke, healthcheck) повідомлені нею, CI підтверджено через GitHub API.

### Scope
README, demo-сценарій, посилання на відео, фінальний деплой, перевірки deployed версії.

### Out of scope
Нові функції, P1/P2, зміна workflows (дія власниці).

### Acceptance criteria
- README містить setup, env, architecture, trade-offs, limitations, demo URL.
- Описаний резервний demo-сценарій (`/demo`). Посилання на відео демонстрації: за рішенням власниці 2026-12-17 (ADR-016) не вимагається для закриття, лишається NOT_RUN у README і handoff.
- CI на GitHub для релізного commit зелений: typecheck, lint, test, build, security, e2e.
- Фінальний деплой працює за HTTPS; WSS-чат, переклад і SSE Copilot перевірені на deployed URL; health повертає релізний SHA.
- Відеодзвінок між двома різними мережами працює, зокрема через `?relay=1` (TURN).
- Невиконані чи заблоковані перевірки записані як блокери й не подані як успішні; у такому разі задача не завершується.

### Implementation constraints
Не деплоїти під час демонстрації (скидає кімнати). Push, деплой, відео та перевірку мереж виконує або дозволяє власниця. Секрети не потрапляють у README.

### Test strategy
Ручний чек-лист на deployed URL; чистий clone за README проходить install і build.

### Definition of Done
Усі пункти SPEC §10 мають доказ у handoff; QA релізу PASS.

## T-015: [E8 Локалізація] Інтерфейс українською та англійською
- Priority: 15
- Risk: BALANCED
- Depends on: T-013
- QA: no

### Goal
Увесь інтерфейс доступний українською й англійською без змішаних мов, мова обирається передбачувано.

### Context
ADR-013 (розширення погоджене власницею в чаті 2026-12-17, SPEC.md не змінюється). Зараз написи змішані: «Your Display Name», «Create room & get link» і «Повідомлення», «Відповідь». Replan 2026-12-17: під час реалізації уточнено обсяг за ADR-014 (мова e2e `uk-UA` замість `en-US`, панель метрик локалізується), критерії приймання не послаблено; серверні помилки чату передаються кодами, клієнт перекладає їх за словником.

### Scope
Словник UK/EN і `t()` у `src/shared/i18n`, перемикач мови в шапці, збереження вибору в `localStorage`, переклад написів головної, форми входу, кімнати, чату, Copilot, `/demo`, статусів з'єднання, повідомлень про помилки за кодами, `aria-label` та `<title>`. Оновлення e2e, unit та `scripts/smoke.mjs` під нові написи.

### Out of scope
Інші мови, дати й числа (крім формату часу повідомлення), локалізація серверних логів, субтитри, зміна SPEC, нова залежність i18n. Панель метрик локалізується (ADR-014).

### Acceptance criteria
- Мова інтерфейсу: збережений вибір, інакше мова браузера (uk* дає UK, решта EN); у кімнаті діє мова, обрана при вході; перемикач у шапці змінює мову одразу без перезавантаження й без втрати стану кімнати.
- Усі видимі написи користувача, `aria-label` і `<title>` беруться зі словника; тест перевіряє, що в `app/` і `src/` поза словником немає кирилиці. Англійські літерали автоматично не перевіряються, їх перевірено переглядом (записати в handoff).
- Кожен ключ є в обох мовах; unit-тест падає, якщо в одній з мов ключа немає або є зайвий.
- Коди помилок сервера мають переклад обома мовами; невідомий код дає загальне повідомлення, а не сирий код.
- Посилання кімнат, REST, WebSocket і токени не змінені; e2e з тими самими перевірками проходить із фіксованою мовою браузера `uk-UA` (ADR-014), а окремий тест перемикача перевіряє EN на головній і в кімнаті.
- Існуючі тести не видаляються й не послаблюються: змінюються лише селектори за текстом, а `data-testid` лишаються.
- `scripts/smoke.mjs` працює проти локального сервера й не залежить від мови (через `data-testid` або роль з фіксованою мовою).

### Implementation constraints
Без нових залежностей і без префікса мови в URL. Словник типізований (ключі як union). Не змінювати поведінку перекладу повідомлень чату: це мова вмісту, а не інтерфейсу.

### Test strategy
Unit: повнота ключів, вибір мови, fallback невідомого коду. E2E: основні сценарії в EN, перемикач у UK, збереження вибору після перезавантаження. Прогнати e2e двічі поспіль.

### Definition of Done
Typecheck, lint, test, build, e2e та рев'ю PASS; ручний перегляд головної, кімнати й `/demo` у двох мовах записаний у handoff; невиконане позначене NOT_RUN.

## T-016: [E9 Голос] Голос у чат через розпізнавання в браузері
- Priority: 16
- Risk: STRONG
- Depends on: T-014
- QA: required

### Goal
Учасник вмикає голосовий ввід, його мова перетворюється на повідомлення чату й автоматично перекладається співрозмовнику за наявною згодою на AI.

### Context
ADR-015 (розширення погоджене власницею в чаті 2026-12-17, SPEC.md не змінюється), ADR-011 (бюджет змінюється), T-015 (словник і `t()`). Задача виконується після релізу T-014.

### Scope
Кнопка «Голос у чат» у керуванні дзвінком, явна згода на обробку аудіо сторонньою службою розпізнавання, `SpeechRecognition` з мовою за вибором учасника, об'єднання фраз у повідомлення, позначка мікрофона на повідомленні (необов'язкове поле `voice` у контракті чату), обробка помилок і недоступності, нові рядки словника UK/EN, глобальний AI-ліміт 120 на годину й 600 на добу (значення за замовчуванням, `.env.example`, `docs/RENDER.md`, README).

### Out of scope
Субтитри поверх відео, озвучення перекладу, розпізнавання на сервері чи через OpenAI, підтримка Firefox і Safari понад «недоступно з поясненням», збереження аудіо, зміна SPEC.

### Acceptance criteria
- Голосовий ввід вимкнений за замовчуванням і не стартує без явного ввімкнення; перед першим вмиканням показується згода з прямим текстом, що звук обробляє сторонній сервіс розпізнавання; без згоди запису немає; відкликання зупиняє розпізнавання одразу.
- Аудіо не надсилається на наш сервер і не зберігається; на сервер приходить лише текст як звичайне `chat:send`.
- Розпізнана фраза стає повідомленням із позначкою мікрофона; наявні згода, ліміти (1000 символів, події, AI на хвилину) і переклад застосовуються без винятків.
- Фрази об'єднуються: відправка після паузи 2,5 с або при 200 символах, мінімум 2 слова, не частіше одного повідомлення на 3 с; тест із фальшивим таймером перевіряє межі.
- Мова розпізнавання дорівнює мові учасника (uk-UA або en-US); розпізнавання зупиняється, коли мікрофон у дзвінку вимкнено, при завершенні дзвінка та при закритті сторінки.
- Chrome сам зупиняє довге розпізнавання: автоматичний перезапуск не більше 5 разів поспіль із паузою, далі явне повідомлення й вимкнений стан; помилки `not-allowed`, `no-speech`, `network`, `audio-capture` показуються зрозумілим текстом обома мовами.
- Якщо `SpeechRecognition` недоступний, кнопка вимкнена з поясненням, чат і дзвінок працюють без змін.
- Глобальний AI-бюджет за замовчуванням 120 на годину й 600 на добу; `.env.example`, `docs/RENDER.md`, README і ADR відповідають; рівень витрат пояснено, жорсткий ліміт OpenAI лишається вимогою власниці.
- Усі нові написи є в словнику UK і EN; тест повноти ключів проходить.
- Безпека: розпізнаний текст як недовірений ввід (обмеження довжини, лише text interpolation), нових неаутентифікованих шляхів і секретів немає.
- Неперевірене (реальне розпізнавання в Chrome, якість української, конфлікт мікрофона на реальних пристроях, вимоги Safari) позначено NOT_RUN у handoff з інструкцією для ручної перевірки власницею.

### Implementation constraints
Без нових залежностей і без зовнішніх викликів із коду. Обробка подій розпізнавання винесена в тестований контролер без залежності від DOM. Не послаблювати наявні тести й ліміти. E2E підміняє `SpeechRecognition` скриптом (реальний мікрофон і служба недоступні в автотестах).

### Test strategy
Unit: контролер із фальшивим розпізнавачем і таймером (об'єднання, межі пауз, перезапуски, помилки, зупинка при вимкненому мікрофоні, обмеження довжини), контракт `voice`. E2E: підміна розпізнавача, згода, поява повідомлення з позначкою в обох учасників, переклад із fake OpenAI, недоступність API. Прогнати e2e двічі поспіль.

### Definition of Done
Typecheck, lint, test, build, security, e2e, рев'ю та QA PASS; ручна перевірка в реальному Chrome із реальним мікрофоном виконана власницею й записана в handoff, інакше пункт NOT_RUN і задача не завершується як повністю перевірена.
