# Project

- Product: AI Connect — приватні 1-на-1 відеокімнати з чатом, AI-перекладом UK/EN та AI Copilot ([[SPEC]]).
- Knowledge: [[SPEC]] · [[ARCHITECTURE]] · [[TASKS]] · [[decisions]] · [[lessons]] · [[now]]
- Бюджет часу: 16 год. P1/P2 лише після завершення P0.

## Стек
Версії нижче вважаються сумісними, але **не перевірені**: перша задача встановлює їх, проганяє всі команди та фіксує lockfile і `packageManager`.

| Що | Версія |
|---|---|
| Node.js / pnpm | 22 LTS / 10 |
| nuxt / vue | ^3 (остання 3.x) / ^3.5 |
| typescript / vue-tsc | ~5.9 / ^3 |
| pinia / @pinia/nuxt | ^3 / ^0.11 |
| tailwindcss / @tailwindcss/vite | ^4 |
| zod / openai | ^4 / ^6 |
| vitest / @playwright/test | ^3 / ^1 |
| eslint / @nuxt/eslint | ^9 / ^1 |

WebSocket: `nitro.experimental.websocket` (crossws). Перша задача також перевіряє, що в `node-server` build працюють upgrade з перевіркою Origin і `res.on('close')` для SSE.

## Команди
| Factory key | Команда | package.json script |
|---|---|---|
| typecheck | `pnpm run typecheck` | `nuxt typecheck` |
| lint | `pnpm run lint` | `eslint .` (ігнорує `design/`, `.factory/`, `.claude/`) |
| test | `pnpm run test` | `vitest run` (unit + integration) |
| build | `pnpm run build` | `nuxt build` |
| security | `pnpm run security` | `pnpm audit --prod --audit-level=high && node scripts/check-secrets.mjs` (ключі в tracked-файлах і `.output/public`; після build) |
| e2e | `pnpm run e2e` | `playwright test` (після build; запускає `.output/server/index.mjs` і fake OpenAI) |

Поза factory: `pnpm dev`, `pnpm eval` (реальний ключ, вручну).

### Зміни в protected-файлах (потребують дозволу власниці, до approval)
- `.factory/config.json`: команди з таблиці та блок `deployment`.
- `.github/workflows/ci.yml` і `deploy.yml`: зараз ставлять залежності лише за `package-lock.json`, тому з pnpm CI не встановить нічого. Потрібно: `pnpm/action-setup`, `pnpm install --frozen-lockfile`, `pnpm exec playwright install --with-deps chromium`.

## Env (`.env.example` без значень)
`NUXT_OPENAI_API_KEY`, `NUXT_OPENAI_MODEL`, `NUXT_OPENAI_BASE_URL` (лише тести), `NUXT_PRICE_INPUT_PER_MTOK`, `NUXT_PRICE_OUTPUT_PER_MTOK`, `NUXT_ALLOWED_ORIGIN`, `NUXT_TURN_KEY_ID`, `NUXT_TURN_API_TOKEN`, `NUXT_AI_GLOBAL_PER_HOUR`.

## Деплой (пропозиція, чекає погодження)
Ціни, free-тарифи та обмеження нижче — з загальних знань, їх треба перевірити на сайтах провайдерів.

| Хостинг (1 Node instance, WSS, SSE) | Плюси | Мінуси |
|---|---|---|
| **Render (рекомендую)** | Web Service з GitHub без Dockerfile, TLS/WSS, health check, rollback у UI/API | безкоштовний інстанс засинає (втрата кімнат, cold start) |
| Railway | так само простий, redeploy попередньої версії | оплата за споживання, менш передбачувана сума |
| Fly.io | регіон ближче до користувачів, image-rollback | Dockerfile і `fly.toml`; треба вручну тримати рівно 1 machine і вимкнути auto-stop |

| TURN | Оцінка |
|---|---|
| **Cloudflare Realtime TURN (рекомендую)** | тимчасові credentials через API, є безкоштовний обсяг |
| Metered | швидкий старт, але статичні credentials зручніше вкрасти |
| Twilio NTS | зрілий, оплата за трафік |
| власний coturn | потрібна VM з UDP, не вкладається в строк |

**Вартість (підтвердити):** Render — найменший платний інстанс на час демо (орієнтовно одиниці доларів на місяць) або free з засинанням; TURN — очікувано в межах безкоштовного обсягу; OpenAI — за токенами, встановити hard budget limit.

**Акаунти й секрети (підтвердити):** GitHub repo; Render (`RENDER_API_KEY`, `RENDER_SERVICE_ID`, `APP_URL` у GitHub environment `production`; runtime env з розділу Env — у Render); Cloudflare (TURN key id і API token; можливо потрібна картка); OpenAI project з ключем і лімітом витрат.

**Налаштування:** 1 instance, auto-deploy вимкнено, build `pnpm install --frozen-lockfile && pnpm build`, start `node .output/server/index.mjs`, health check `/api/health`.

**Factory `deployment`:** `target: render`; `deploy` — `node scripts/deploy.mjs deploy` (API, commit `DEPLOY_SHA`); `healthcheck` — чекає `/api/health` з `commit == DEPLOY_SHA`; `smoke` — створення кімнати й WS auth; `rollback` — `node scripts/deploy.mjs rollback` (попередній успішний deploy).

**Rollback:** перед deploy записати id попереднього успішного; при провалі healthcheck/smoke factory викликає rollback, вручну — «Rollback» у Render, потім health і smoke. БД і міграцій немає. Кожен deploy/rollback скидає всі кімнати й лічильники — не деплоїти під час демо.

Ранній деплой дня 1 власниця робить вручну з Render UI: factory `deploy` доступний лише після повного release gate.

## Definition of Done
SPEC §10, а також: немає неаутентифікованих AI-викликів; згода вимкнена за замовчуванням; усі шість команд проходять у CI; TURN перевірений через `?relay=1` між двома мережами (або чесно записаний як блокер).

## Питання до власниці
Поруч — припущення, за яким спроєктовано.

1. 300 output tokens замало для перекладу 1000 символів українською (орієнтовно 400–600 токенів). Припущення: 300 усюди, довгий переклад стає `failed: truncated`. Рекомендую дозволити 1200 для перекладу.
2. Чи входить переклад у 10/хв і 50/кімнату? Припущення: так; тоді після 50 AI-запитів переклад у кімнаті зупиняється.
3. Згода: лише автора повідомлення (припущення) чи обох? У макеті «REQUIRED ON JOIN»: чи можна ввійти без згоди (припущення: так)?
4. Числа глобального ліміту та ліміту створення кімнат (пропозиція в ARCHITECTURE §12).
5. 101-ше повідомлення: витіснити найстаріше (припущення) чи заборонити відправку?
6. Чи звільняти слот після End call? Припущення: ні, до TTL; TTL рахується від створення.
7. Яка OpenAI-модель, тарифи та місячний бюджет?
8. SPEC вимагає Nuxt 3, але за моїми даними його підтримка завершилась у 2026 (перевірити). Лишаємо Nuxt 3 (припущення) чи переходимо на Nuxt 4?
9. Макети змішують UK та EN у написах. Припущення: копіюємо як є, i18n не робимо.
10. Чи прийнятні додаткові WS-події (ARCHITECTURE §4) і demo через спеціальну серверну кімнату (§6)?
