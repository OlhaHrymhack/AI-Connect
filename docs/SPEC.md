# AI Connect — MVP Specification

## 1. Мета

Створити вебзастосунок для відеоспілкування без мовних бар'єрів: приватні відеодзвінки, текстовий чат з автоматичним перекладом та AI-асистент.

- Термін: 2 робочі дні (16 годин).
- Формат: функціональний Proof of Concept для технічної співбесіди.
- Максимум 2 учасники в кімнаті.

## 2. Technology Stack

- Nuxt 4, Vue 3, Composition API, TypeScript strict.
- Pinia, Tailwind CSS 4, Vite, адаптований Feature-Sliced Design.
- Nitro — backend, REST API, WebSocket.
- Native WebRTC — аудіо та відео; STUN/TURN.
- OpenAI SDK, Responses API — переклад та AI-асистент.
- SSE через Fetch/ReadableStream — потокові AI-відповіді.
- Zod, Vitest, Playwright, pnpm, GitHub Actions.
- OpenAI Realtime API та MediaPipe — опціонально.

Зафіксувати сумісні версії залежностей перед реалізацією.

## 3. Функціональні вимоги (P0)

### 3.1. Кімнати
- Введення імені та вибір мови (UK/EN).
- Створення приватної кімнати та invitation link.
- Приєднання другого учасника за посиланням; відхилення третього.
- Серверний токен учасника, перевірка доступу, ізоляція кімнат.
- Стани waiting, connected, disconnected, error.

### 3.2. Відеодзвінок
- Камера, мікрофон, локальне та віддалене відео.
- WebRTC: SDP offer/answer, ICE candidates через WebSocket signaling.
- Один визначений ініціатор offer; буферизація ICE до remote description.
- Mute/unmute, camera on/off, завершення дзвінка.
- Обробка відмови в дозволах, помилок з'єднання та cleanup ресурсів.
- STUN і конфігурований TURN; перевірка між різними мережами.
- Чат працює незалежно від стану відеозв'язку.

### 3.3. Real-time чат та AI-переклад
- Двостороння доставка повідомлень через WebSocket.
- Оригінал доставляється одразу; переклад асинхронно через OpenAI.
- Мова перекладу визначається налаштуваннями отримувача.
- Стани перекладу: pending, completed, failed, skipped.
- Structured output з валідацією Zod.
- Оновлення повідомлення за messageId, захист від дублікатів.
- Перемикання між оригіналом і перекладом; retry після помилки.
- Не викликати AI для однакових вибраних мов. У разі помилки зберігати оригінал.

### 3.4. AI Copilot
- Запропонувати відповідь або тему для розмови.
- Контекст: максимум 10 останніх повідомлень за згодою учасників.
- OpenAI Responses API зі streaming через Nitro SSE endpoint.
- Поступове відображення тексту, loading, error, retry, cancel.
- AbortController та скасування upstream-запиту при відключенні.
- SSE parser підтримує неповні network chunks.
- AI не надсилає повідомлення автоматично: користувач підтверджує та редагує текст.

### 3.5. AI Observability
- Кількість запитів, latency, time to first token, token usage, помилки.
- Орієнтовна вартість за фактичними токенами та налаштованими тарифами; N/A за відсутності даних.
- Компактна developer-панель; лише реальні метрики.

## 4. UI/UX

Сучасний адаптивний social video chat, темна тема.

- `/` — створення кімнати, ім'я, мова.
- `/room/[id]` — відео, call controls, чат, AI Copilot, статуси з'єднання.
- `/demo` — резервна демонстрація AI без другого учасника; mock-дані явно позначені.

## 5. Архітектура

```mermaid
flowchart TD
    A[Vue Client A] <-->|WebRTC media| B[Vue Client B]
    A <-->|WebSocket / REST / SSE| N[Nitro Server]
    B <-->|WebSocket / REST / SSE| N
    N <-->|OpenAI SDK| O[OpenAI API]
    N --> M[In-memory storage]
```

- WebRTC — медіа між браузерами напряму або через TURN, не через Nitro.
- WebSocket — signaling, чат, події кімнати.
- SSE — потокові відповіді AI.
- REST — створення кімнат та AI-запити.
- Pinia — спільний стан; composables — browser API та lifecycle.
- Browser API ініціалізувати лише на клієнті; MediaStream/RTCPeerConnection зберігати у shallowRef.
- Серверні сервіси відокремлені від UI; спільні типізовані контракти.
- Один Node.js інстанс, in-memory storage, без окремої БД.

```text
pages/                     # Nuxt routes
src/widgets/               # Video room, chat, copilot
src/features/              # Calls, messaging, translation, AI
src/entities/              # Room, participant, message
src/shared/                # UI, client API, utilities
shared/contracts/          # Client/server schemas and types
server/api/                # REST and SSE endpoints
server/routes/             # WebSocket
server/services/           # Rooms, chat, signaling, AI
tests/                    # Unit, integration, E2E, evals
```

FSD: pages → widgets → features → entities → shared. Не створювати невикористані абстракції.

## 6. API Contracts

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/rooms` | Create room |
| POST | `/api/rooms/:id/join` | Join room |
| WS | `/ws` | Chat and signaling |
| POST | `/api/ai/translate` | Translation retry/demo |
| POST | `/api/ai/assistant` | SSE streaming |
| GET | `/api/health` | Health check |

WebSocket events: `room:joined`, `room:participant-joined`, `room:participant-left`, `chat:send`, `chat:message`, `chat:translation`, `rtc:offer`, `rtc:answer`, `rtc:ice-candidate`, `error`.

SSE events: `start`, `delta`, `done`, `error`.

Використовувати discriminated unions та Zod для валідації вхідних подій і відповідей. Sender/room identity визначає сервер.

## 7. Security & Limits

- OpenAI API key тільки в private runtimeConfig; `.env.example` без секретів.
- HTTPS/WSS, перевірка Origin та токенів, room isolation.
- Недовірений текст відокремлювати від AI-інструкцій; не виконувати команди з повідомлень.
- Не використовувати v-html для користувацького контенту.
- Згода учасників на AI-обробку повідомлень; не записувати аудіо/відео за замовчуванням.
- Ліміти: 1000 символів/повідомлення, 100 повідомлень/кімнату, TTL кімнати 60 хв, 10 AI-запитів/хв на учасника, 50/кімнату, 300 output tokens (переклад — до 1200), timeout 20 с.
- Глобальний ліміт AI-запитів і обмеження створення кімнат для публічного demo.
- Захист витрат: тести й CI працюють лише з fake OpenAI; без автоматичних retries; глобально 30 AI-запитів/год і 100/добу за замовчуванням (налаштовується); eval — не більше 10 запитів за запуск.
- Не логувати секрети, токени доступу та приватні повідомлення.

## 8. Optional Features (P1/P2)

Реалізовувати лише після завершення P0:

- P1: голосові субтитри з перекладом через OpenAI Realtime API; короткоживучий client secret із Nitro, окрема згода на передачу аудіо. Перевірити підтримку мов та API перед реалізацією.
- P1: read-only tool calling `get_room_context` з перевіркою доступу.
- P2: розмиття фону через MediaPipe, WebRTC getStats (RTT, FPS).

Out of scope: авторизація через сторонні сервіси, платежі, соціальна мережа, RAG, MCP, мультиагентна система, Kubernetes, окремий backend.

## 9. Implementation Plan

| День | Задача | Години |
|---|---|---:|
| 1 | Foundation, UI, rooms | 2 |
| 1 | WebSocket chat and signaling | 2 |
| 1 | WebRTC | 3 |
| 1 | First deployment | 1 |
| 2 | AI translation | 1.5 |
| 2 | AI Copilot SSE | 1.5 |
| 2 | Security and metrics | 1.5 |
| 2 | Tests | 1.5 |
| 2 | README, deployment, demo | 1 |
| 2 | Buffer | 1 |

Якщо WebRTC заблокований, не витрачати весь час на debugging: завершити чат та AI, зафіксувати блокер і повернутися до відео. Не видавати непрацюючу функцію за готову.

## 10. Definition of Done

- [ ] Два користувачі створюють/приєднуються до кімнати та здійснюють відеодзвінок.
- [ ] Чат працює в реальному часі, переклад UK/EN автоматичний.
- [ ] AI Copilot підтримує streaming, cancellation та error handling.
- [ ] API keys захищені, доступ та ліміти перевіряються сервером.
- [ ] Unit tests: validation, translation states, SSE parser, cancellation.
- [ ] Integration/E2E: дві browser contexts, ізоляція кімнат, чат, AI errors (mock).
- [ ] Окремі AI evals: переклад, збереження тону, prompt injection.
- [ ] Lint, typecheck, tests та build проходять у CI.
- [ ] Deployment на Node.js hosting з HTTPS, WSS та SSE.
- [ ] README: setup, env, architecture, trade-offs, limitations, demo URL.
- [ ] Резервний demo-сценарій та коротке відео демонстрації.

## 11. Development Rules

Реалізовувати поетапно, після кожної фічі запускати перевірки. Використовувати TypeScript strict, Vue Composition API та мінімальні залежності. Не змінювати scope або підключати платну інфраструктуру без погодження. Документувати архітектурні рішення, блокери та результати тестів. Не заявляти про успішні перевірки без фактичного виконання.
