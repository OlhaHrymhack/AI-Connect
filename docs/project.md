# Project

- Product: AI Connect — приватні 1-на-1 відеокімнати з чатом, AI-перекладом UK/EN та AI Copilot ([[SPEC]]).
- Knowledge: [[SPEC]] · [[ARCHITECTURE]] · [[TASKS]] · [[decisions]] · [[lessons]] · [[now]]
- Бюджет часу: 16 год. P1/P2 лише після завершення P0.

## Стек
Перевірено встановленням у T-001 (точні версії — `package.json` і lockfile).

| Що | Версія |
|---|---|
| Node.js / pnpm | ≥ 22.13 / 11.10.0 |
| nuxt / vue / vue-router | 4.7.1 / 3.5.47 / 5.7.1 |
| typescript / vue-tsc | 5.9.3 / 3.4.1 |
| pinia / @pinia/nuxt | 4.1.0 / 1.0.3 |
| tailwindcss / @tailwindcss/vite | 4.3.5 |
| vitest / @playwright/test | 5.1.2 / 1.65.0 |
| eslint / @nuxt/eslint | 10.17.0 / 1.17.0 |
| zod, openai | додаються в задачі, де вперше потрібні |

WebSocket: `nitro.experimental.websocket` (crossws). Перша задача також перевіряє, що в `node-server` build працюють upgrade з перевіркою Origin і `res.on('close')` для SSE.

## Команди
| Factory key | Команда | package.json script |
|---|---|---|
| typecheck | `pnpm run typecheck` | `nuxt typecheck` + `tsc -p tsconfig.tests.json` |
| lint | `pnpm run lint` | `eslint .` (ігнорує `design/`, `.factory/`, `.claude/`) |
| test | `pnpm run test` | `vitest run` (unit + integration) |
| build | `pnpm run build` | `nuxt build` |
| security | `pnpm run security` | `pnpm audit --prod --audit-level=high && node scripts/check-secrets.mjs` (ключі в tracked-файлах і `.output/public`; після build) |
| e2e | `pnpm run e2e` | build застосунку та спайку, далі `playwright test` (поза sandbox) |

Поза factory: `pnpm dev`, `pnpm eval` (реальний ключ, вручну).

### Зміни в protected-файлах (потребують дозволу власниці, до approval)
- `.factory/config.json`: команди з таблиці та блок `deployment`.
- `.github/workflows/ci.yml` і `deploy.yml`: зараз ставлять залежності лише за `package-lock.json`, тому з pnpm CI не встановить нічого. Потрібно: `pnpm/action-setup`, `pnpm install --frozen-lockfile`, `pnpm exec playwright install --with-deps chromium`.

## Env (`.env.example` без значень)
`NUXT_OPENAI_API_KEY`, `NUXT_OPENAI_MODEL`, `NUXT_OPENAI_BASE_URL` (лише тести), `NUXT_PRICE_INPUT_PER_MTOK`, `NUXT_PRICE_OUTPUT_PER_MTOK`, `NUXT_ALLOWED_ORIGIN`, `NUXT_TURN_KEY_ID`, `NUXT_TURN_API_TOKEN`, `NUXT_AI_GLOBAL_PER_HOUR` (120, було 30, ADR-015), `NUXT_AI_GLOBAL_PER_DAY` (600, було 100, ADR-015), `NUXT_OPS_ENABLED` і `NUXT_OPS_TOKEN` (T-027, ADR-018; без значень за замовчуванням, `/api/ops/*` вимкнені).

Ключ лежить лише локально та в env хостингу під назвою `NUXT_OPENAI_API_KEY`. Команди перевірки не читають `.env`: live-запуски й `pnpm eval` виконує власниця.

## Деплой (погоджено; ціни не перевірені)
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

## Рішення власниці (2026-12-16)
- Nuxt 4; переклад до 1200 output tokens; Render + Cloudflare TURN; локальний порт дозволено.
- Ліміти проти зациклення та витрат: [[decisions]] ADR-011. Жорсткий ліміт витрат у кабінеті OpenAI (пропозиція $10) задає власниця.
- Припущення, прийняті без заперечень: переклад входить у 10/хв і 50/кімнату; потрібна згода лише автора; вхід без згоди можливий; 101-ше повідомлення витісняє найстаріше; слот не звільняється до TTL; написи з макетів без i18n; додаткові WS-події та demo-кімната.
- Відкрито: модель OpenAI й тарифи (вибрати в T-008 за документацією), акаунти Render і Cloudflare (T-007).
