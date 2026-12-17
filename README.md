# AI Connect

Відеодзвінок для двох людей з перекладом чату між українською та англійською і AI Copilot, який підказує відповідь або тему розмови. Без реєстрації: хост створює кімнату й ділиться посиланням.

**Demo:** https://ai-connect-k8lc.onrender.com (безкоштовний тариф Render: після ~15 хвилин без запитів сервіс засинає, перший запит триває до хвилини, а кімнати зникають).
**Резервний сценарій без другої людини:** `/demo` створює серверну кімнату з позначеним mock-співрозмовником, чат і AI працюють на тому самому коді та лімітах.
**Відео демонстрації:** не записано, за рішенням власниці не входить до релізу (NOT_RUN).

## Швидкі посилання

| Де | Що відкрити |
| --- | --- |
| Render | [Головна](https://ai-connect-k8lc.onrender.com/) · [Демо](https://ai-connect-k8lc.onrender.com/demo) · [Стан сервера](https://ai-connect-k8lc.onrender.com/api/health) · [Панель /ops](https://ai-connect-k8lc.onrender.com/ops) після деплою E11 та налаштування токена |
| Локальний застосунок | [Панель /ops](http://127.0.0.1:4322/ops) · [Демо](http://127.0.0.1:4322/demo) · [Стан сервера](http://127.0.0.1:4322/api/health) |
| Інструменти розробки | [Звіт пам’яті](http://127.0.0.1:4323/) · [Пошук X-Ray](http://127.0.0.1:4324/) · [Grafana](http://127.0.0.1:3001/) |

Локальні посилання працюють на комп’ютері, де запущено відповідний сервіс. Для тестового запуску з порту 4322 виберіть власний локальний токен щонайменше з 16 символів. Введіть його у формі /ops. Не додавайте токен до URL.

```bash
pnpm build
HOST=127.0.0.1 PORT=4322 NUXT_OPS_ENABLED=true NUXT_OPS_TOKEN="${LOCAL_OPS_TOKEN:?set LOCAL_OPS_TOKEN}" node .output/server/index.mjs
# В окремому терміналі
pnpm run memory-report
python3 -m http.server 4323 --bind 127.0.0.1 --directory out/memory-report
```

## Що вміє

- Кімната на 2 учасників за посиланням, живе 60 хвилин, стан лише в пам'яті сервера.
- Відео й голос напряму між браузерами (WebRTC), із TURN як запасним шляхом (`?relay=1` примушує TURN).
- Чат через WebSocket: reconnect, повторна відправка, підтвердження, ліміти.
- Переклад повідомлень на мову одержувача (UK/EN) через OpenAI Responses API. **Мова визначається полем при вході в кімнату, а не мовою тексту.** Оригінал можна показати одним кліком.
- AI Copilot («Відповідь» і «Тема»): відповідь приходить потоком (SSE).
- **Голос у чат** (Chrome і Edge): кнопка в керуванні дзвінком. Браузер розпізнає мову, фрази об'єднуються й надсилаються як звичайні повідомлення з позначкою мікрофона, далі діють ті самі згода й переклад. Вимкнено за замовчуванням, перед першим вмиканням потрібна окрема згода (ADR-015).
- AI вимкнений за замовчуванням: працює лише після явної згоди автора повідомлення, яку можна відкликати.

## Швидкий старт

Потрібні Node ≥ 22.13 і pnpm.

```bash
pnpm install
cp .env.example .env     # заповніть значення локально, файл не потрапляє в git
pnpm dev                 # http://localhost:3000
```

Без `NUXT_OPENAI_API_KEY` чат і відео працюють, а переклад та Copilot показують «Сервіс не налаштовано».

| Команда | Дія |
|---|---|
| `pnpm test` | unit та integration (fake OpenAI сервер, без платних викликів) |
| `pnpm run e2e` | Playwright у Chromium, потрібен локальний браузер |
| `pnpm lint`, `pnpm typecheck` | статичні перевірки |
| `pnpm build`, `pnpm start` | production-збірка й запуск |
| `pnpm security` | `pnpm audit --prod` та перевірка секретів у репозиторії |
| `pnpm eval` | до 4 платних запитів до OpenAI (якість перекладу), запускається вручну з ключем у `.env` |

## Змінні середовища

Лише імена, значень у репозиторії немає (`.env.example`).

| Змінна | Призначення |
|---|---|
| `NUXT_OPENAI_API_KEY` | ключ OpenAI. Без нього AI вимкнений |
| `NUXT_OPENAI_MODEL` | модель, за замовчуванням `gpt-5.4-nano` |
| `NUXT_OPENAI_BASE_URL` | лише `https://api.openai.com/v1` або localhost (для тестів) |
| `NUXT_ALLOWED_ORIGIN` | точний origin застосунку. Для POST і WS upgrade обов'язковий |
| `NUXT_AI_GLOBAL_PER_HOUR`, `NUXT_AI_GLOBAL_PER_DAY` | глобальний бюджет AI-викликів (120 і 600) |
| `NUXT_OPS_ENABLED`, `NUXT_OPS_TOKEN` | спостереження за сервером (ADR-018), сторінка `/ops` у застосунку: вимкнено, доки `NUXT_OPS_ENABLED=true` і токен не коротший за 16 символів; токен передається лише заголовком `x-ops-token` або `Authorization: Bearer`, не в URL |
| `NUXT_PRICE_INPUT_PER_MTOK`, `NUXT_PRICE_OUTPUT_PER_MTOK` | ціни для лічильника витрат у метриках |
| `NUXT_TURN_KEY_ID`, `NUXT_TURN_API_TOKEN` | Cloudflare TURN, для відео між різними мережами |
| `RENDER_VERIFIED_CLIENT_IP` | `true` лише за Cloudflare/Render: довіряти `CF-Connecting-IP` для лімітів |

## Архітектура

Один Nuxt 4 застосунок (Vue + Nitro) в одному Node-процесі. Медіа йде між браузерами й не проходить через сервер.

```
Browser A <== WebRTC (P2P / TURN) ==> Browser B
    |  REST, WS /ws, SSE                 |
    +------------> Nitro <---------------+ ---> OpenAI Responses API, Cloudflare TURN API
                   rooms: Map (in-memory)
```

- **REST** створює кімнату й видає токен учасника, **WebSocket `/ws`** несе чат, сигналінг WebRTC й згоду, **SSE** стримить відповідь Copilot.
- Усі WebSocket-обробники зареєстровані на рівні сервера (`server/plugins/websocket.ts`), бо h3 приймає upgrade на будь-якому шляху (ADR-012).
- Клієнтський код за шарами: `src/features`, `src/entities`, `src/widgets`, `src/shared`; контракти й ліміти в `shared/contracts`.
- Повний опис: `docs/ARCHITECTURE.md`, рішення з аргументацією: `docs/decisions.md` (ADR-001…016).

## Безпека й ліміти (усі перевіряє сервер)

- Токен прив'язаний до однієї кімнати, Origin має точно збігатися з `NUXT_ALLOWED_ORIGIN`, неаутентифікованих AI-шляхів немає.
- 2 учасники на кімнату, 5 створень кімнат на IP за 10 хв, 50 живих кімнат, 20 входів на IP за хвилину.
- Повідомлення до 1000 символів, 100 в історії, 100 подій за 10 с на учасника, таймаут автентифікації сокета 5 с.
- AI: 10 викликів на хвилину й 50 на кімнату на учасника, глобально 120 на годину й 600 на добу (після ADR-015, раніше 30 і 100).
- Логи без текстів, імен і токенів. Заголовки: CSP `frame-ancestors 'none'`, `Referrer-Policy: no-referrer`, `Permissions-Policy`.
- IP для лімітів береться з `CF-Connecting-IP` лише за `RENDER_VERIFIED_CLIENT_IP=true`. Cloudflare відхиляє запити з підробленим заголовком, `X-Forwarded-For` не читається.

## Trade-offs

- **Стан у пам'яті.** Просто й швидко, але перезапуск чи засинання скидає кімнати та лічильники лімітів, а масштабування на кілька інстансів неможливе без спільного сховища. Один інстанс обраний свідомо.
- **Render Free.** Безкоштовно, але сервіс засинає. Для демонстрації відкрийте сайт заздалегідь і не деплойте під час показу.
- **Переклад за мовою входу, а не за мовою тексту.** Передбачувано й дешево, але інтерфейс поки не пояснює це біля вибору мови.
- **Переклад лише тексту; голос у чат через браузер.** Звук співрозмовнику йде як є. Голосовий ввід лише перетворює мову на текст у чаті, озвучення перекладу й субтитри поверх відео не реалізовані.
- **Приватність голосу.** Розпізнавання виконує браузер. У Chrome та Edge звук обробляє віддалена служба постачальника браузера (наприклад, Google), тож він залишає браузер. Наш сервер звуку не отримує й не зберігає, тому згода показується перед першим вмиканням і її можна відкликати.
- **Бюджет AI.** Голосові фрази об'єднуються (пауза 2,5 с або 200 символів, не частіше за 3 с), проте активна розмова швидко вичерпує AI-ліміти на учасника (10 на хвилину, 50 на кімнату): повідомлення тоді лишаються без перекладу з причиною «ліміт». Жорсткий ліміт витрат на стороні OpenAI виставляє власниця.
- **Тести з fake OpenAI.** Жодних платних викликів у CI. Реальну якість перевіряє `pnpm eval` вручну.

## Обмеження й статус перевірок

Підтверджено перевіркою на задеплоєному релізі `d360a9f` (2026-12-17): HTTPS і `/api/health` з SHA, мова сторінки за `Accept-Language`.

Підтверджено на попередньому деплої (`7370f10`, T-007): WSS-чат двох учасників (smoke), SSE через проксі, відмова на чужому Origin та без Origin, ліміт створення кімнат. Для `d360a9f` переклад, smoke і healthcheck повідомлено власницею, див. нижче.

NOT_RUN (не подаємо як успішне):

- відео демонстрації (власниця не записувала, ADR-016);
- голос у чат із реальним мікрофоном у Chrome і Edge (автотести підміняють `SpeechRecognition`, якість української, конфлікт мікрофона з дзвінком і Safari не перевірені);
- реальний rollback і `factory deploy` (деплой ручний у Render, ADR-016).

Повідомлено власницею після ручної перевірки на проді (автоматичних доказів немає): відеодзвінок між різними мережами, `?relay=1` (TURN), Copilot, переклад, smoke і healthcheck. Зелений CI підтверджено за публічним GitHub API (2026-12-17): `ci` для `d360a9f` на `main` і для `109c99b` на PR, обидва success.

Відомі обмеження: ліміти IPv6 рахуються за окремою адресою, а не за підмережею /64; спільна адреса (NAT) ділить ліміт створення кімнат; захист від мережевого DDoS лишається за Cloudflare і хостингом.

## Локальна спостережуваність через Grafana (T-030, за бажанням)
Не обов'язково й не для прод: на Render цей профіль не потрібен, у CI і factory-команди він не входить, Dockerfile застосунку не змінюється. Образи зафіксовані (`grafana/otel-lgtm:0.43.0`, `otel/opentelemetry-collector-contrib:0.167.0`), без профілю `observability` `docker compose` нічого не запускає.

```bash
# 1. Застосунок пише JSON-логи у файл (потрібне ввімкнення ops не вимагається; логи AI-запитів є завжди)
mkdir -p .data/logs
pnpm run build && node .output/server/index.mjs 2>&1 | tee -a .data/logs/app.jsonl
# 2. В іншому терміналі: Grafana й колектор
docker compose -f docker-compose.observability.yml --profile observability up
# 3. Зупинка (дані не зберігаються)
docker compose -f docker-compose.observability.yml --profile observability down
```
Відкрийте Grafana на `http://127.0.0.1:3001` (стандартний вхід образу, порт лише на локальній адресі). У Explore виберіть джерело Loki: рядки `ai.request` із `traceId`, `op`, `outcome`, `latencyMs` і токенами, без тексту повідомлень. Порти OTLP назовні не публікуються. Фактичний запуск Docker автоматично не перевірено (NOT_RUN): тести лише статично перевіряють файли; конфігурацію колектора варто підтвердити вручну, перегляньте `docker compose ... logs collector` на помилки парсингу.

## Звіт довготривалої пам'яті (T-029)
```bash
pnpm run memory-report            # docs/ і skills -> out/memory-report/index.html
node scripts/memory-report.mjs --out out/report --now 2026-12-17   # свій каталог і фіксований момент для віку
```
Один статичний HTML без скриптів і зовнішніх ресурсів: граф `[[посилань]]` за типами CoALA (знання, епізоди = handoffs, процедури = skills, робоча пам'ять = `now`), таблиця рядків, оцінки токенів (байти ÷ 4), віку, вхідних і вихідних посилань, а також биті посилання, сироти (файли знань без вхідних посилань) і файли понад бюджет. Скрипт лише читає, не змінює `docs/`, не пише в `.factory` і відмовляється писати в каталоги з джерелами. Показує імена й числа, вміст документів у звіт не потрапляє. Каталог `out/` у `.gitignore`.

## E13 · Локальна пам’ять X-Ray (T-032)

[Пошук](http://127.0.0.1:4324/) використовує [SDK X-Ray](https://github.com/tsisar/x-ray/tree/6c597aea7b875b78ba1ec27bb96b0ec5c2f9bf96) і локальну Ollama. Потрібні Bash, Git, Go ≥ 1.27.3, компілятор C, tar і Ollama. Перший запуск завантажує модель, код SDK та його залежності.

```bash
OLLAMA_HOST=127.0.0.1:11535 OLLAMA_NO_CLOUD=1 ollama serve
# Другий термінал
OLLAMA_HOST=127.0.0.1:11535 ollama pull nomic-embed-text
bash tools/xray/run.sh
# Третій термінал, після Ready
node tools/xray/smoke.mjs
bash tools/xray/run.sh test  # перевірка повторного відкриття індексу
```

Для MCP-клієнта виберіть Streamable HTTP і адресу `http://127.0.0.1:4324/mcp`. Доступні лише `search_memory` (спробуйте «Copilot») і `search_graph` («translate»). Обидва приймають рядок `query`. Підключення агента добровільне. На спільному комп’ютері інші локальні процеси також можуть читати індекс.

Після нового коміту перезапустіть скрипт. Він індексує вибрані Markdown-файли з docs, інструкції SKILL.md і TypeScript у src, shared, server зі знімка HEAD. Чернетки, файли .vue, приватні промпти та дані кімнат не індексуються. Рішення й специфікації, історія задач, процедури та поточні питання отримують різні типи пам’яті. X-Ray поєднує пошук за словами з HNSW, Tree-sitter будує граф коду. Результати варто звіряти з джерелом.

Файли пам’яті й графа зберігаються в `.data/xray/v1-<SHA>/` поза Git. Для очищення після зупинки видаліть відповідний каталог знімка. Код SDK є в `.factory/tmp/xray-upstream`. Render запускається окремо від цих інструментів.

## Деплой

Render Web Service (Node, один інстанс, auto-deploy вимкнений): build `pnpm install --frozen-lockfile && pnpm run build`, start `pnpm run start`, health check `/api/health`. Ключі задаються лише в Render. Деталі та порядок перевірок: `docs/RENDER.md`. Поточний реліз задеплоєно вручну в Render (Manual Deploy з гілки `main`). `scripts/deploy.mjs` із відкатом і workflow `deploy.yml` є необов'язковим шляхом через release gate фабрики, для цього релізу його не використано (NOT_RUN, ADR-016).

---

## Процес розробки: Lean Software Factory

Продукт зібрано через власну фабрику на Claude Code (детермінований state machine, evidence-based gates, незалежні review та QA). Нижче її опис.


### Старт

1. Відкрийте репозиторій у `claude` й підтвердіть **trust dialog** (без нього `permissions.allow` ігноруються). Потрібен Claude Code ≥ 2.1.295, Node ≥ 22.13, git.
2. Покладіть вимоги продукту в `docs/SPEC.md`.
3. `/factory bootstrap` → один звіт на погодження.
4. Після згоди виконайте самі: `! node .factory/scripts/factory.mjs approve` (фіксує hashes захищених файлів і backlog).
5. `/factory run`.

### Команди

У Claude Code (skill `factory`): `/factory bootstrap | run | continue | status | verify <T> | release <R>`.

Без LLM:

| Команда | Дія |
|---|---|
| `node .factory/scripts/factory.mjs status` | стан |
| `... factory.mjs approve` | погодження (лише людина) |
| `... factory.mjs integrity` | чи не змінені захищені файли |
| `... factory.mjs sync \| next` | оновити READY / наступна задача |
| `... factory.mjs start\|submit\|done <T>` | переходи |
| `... factory.mjs context <T>` | diff-пакет для reviewer/QA |
| `... factory.mjs block <T> <причина>` / `unblock <T>` | блокери; unblock лише після replanning |
| `... factory.mjs recover` | з чого продовжити |
| `node .factory/scripts/verify.mjs task <T>` | gate реалізації |
| `... verify.mjs release <R>` / `deploy <R>` | release gate / deploy + smoke + rollback |
| `... verify.mjs ci` | integrity + selftests + налаштовані перевірки |
| `node --test .factory/tests/*.test.mjs` | selftests фабрики |

### Як працює

`BACKLOG → READY → IN_PROGRESS → VERIFYING → REVIEWING → QA → DONE` (+ `BLOCKED`).

| Tier | Перевірки | Review | QA |
|---|---|---|---|
| FAST | lint | ні | за полем задачі |
| BALANCED | typecheck, lint, test | так | за полем задачі |
| STRONG | + build, security | так | за полем задачі |

- Ненастроєна обов'язкова команда (`commands` у `.factory/config.json`) = `NOT_RUN`, gate не проходить.
- Evidence прив'язане до hash коду (все, крім `docs/` та runtime-файлів), конфігурації та визначення задачі.
- Максимум 2 repair cycles, далі `BLOCKED`.
- Проти зациклення: не більше 4 запусків однієї ролі на задачу, `maxTurns` в агентів, timeout команди 5 хв.
- Проти витрат на AI: тести лише з fake OpenAI, `api.openai.com` не в allowlist sandbox, ліміти продукту в `docs/decisions.md` (ADR-011).
- Review/QA evidence записує hook `SubagentStop`; verdict обчислюється з findings.
- Повторний `approve` потрібен після зміни захищених файлів (зокрема `SPEC.md`, `config.json`).

Промпти: `docs/prompts/user/`, `docs/prompts/agents/`, `docs/prompts/reusable/`, metadata — `.factory/prompts/invocations.jsonl`. Knowledge base (`docs/`) відкривається як Obsidian vault.

### Що enforced, а що лише policy

| Обмеження | Механізм | Сила |
|---|---|---|
| Читання `.env*`, ключів (у т.ч. зі скриптів) | permissions deny → sandbox | OS-level для Bash, permissions для tools |
| Читання `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.config/gh` | sandbox `denyRead` | OS-level |
| Запис Bash у `CLAUDE.md`, `.claude/{hooks,agents,skills}`, `.factory/scripts` | sandbox `denyWrite` | OS-level |
| Мережа поза allowlist | sandbox | OS-level |
| Read-only reviewer | список tools + hook | enforced Claude Code |
| Ролі architect / task-manager / qa (Edit/Write) | hook | enforced для file tools, не для Bash QA |
| State, evidence, append-only ADR/lessons | hook | defence in depth |
| `SPEC.md`, `config.json`, workflows після approve | hook + hash-перевірка в gates і CI | запобігання частково, виявлення надійне |
| Force push, `--no-verify`, `approve` агентом | hook (аналіз тексту команди) | евристика, обходиться |
| Переходи станів, gates, stale evidence | CLI/verify | детерміновано, якщо ними користуватися |
| Не послаблювати тести й acceptance criteria | hash задачі, заборона видалення тестів, reviewer | послаблення assertions ловить лише reviewer |

### Обмеження

- Локальні hooks і Markdown **не є security boundary**. `state.json` та `evidence/` мають бути доступні скриптам, тож довільний скрипт агента може їх переписати. Справжній бар'єр — CI та branch protection на GitHub (увімкніть самі).
- Файли не immutable: зміни виявляються, а не фізично неможливі. Той, хто може виконати `approve`, може перезафіксувати hashes; дивіться diff `.factory/integrity.json`.
- `git push` / `git fetch` виконуються поза sandbox (потрібен SSH) і потребують підтвердження; `branchPolicy.autoPush = false`, доки не погоджено інше.
- `pnpm run e2e` також виконується поза sandbox (інакше Chromium не стартує; дозволено власницею). Код тестів і build під час цієї команди не має обмежень sandbox.
- Token usage доступний лише для foreground agent і лише за останній API-запит. Фонові агенти — без usage.
- Записуються user prompts від 40 символів; секрети редагуються за шаблонами (не гарантія). Репозиторій публічний, тому `docs/prompts/{user,agents}` та `.factory/prompts/` у `.gitignore` і лишаються тільки локально. Щоб версіонувати їх, приберіть ці рядки.
- Guard може помилково блокувати команду, що лише згадує `.env` чи захищений шлях поруч із `>`.
- Виконання послідовне: одна активна задача.
- Мережевий allowlist містить лише npm і GitHub; локальні порти дозволені. Live-перевірки з OpenAI і хостингом виконує власниця.

### Перевірено

**Selftests (23, fixtures + mock deploy):** вибір задач, залежності, переходи, DONE без evidence, failed tests/review/security, stale evidence, repair limit, blocked/незалежні задачі, recovery, protected artifacts, guard, release/post-deploy/rollback, відсутність дублювання стану, редакція секретів.

**Реальний Claude Code 2.1.348 (headless, одноразова копія, 2026-12-16):** блокування hook'ом, sandbox deny запису й мережі, непряме читання `.env`, запуск reviewer і запис evidence hook'ом, trace промптів, selftests усередині sandbox.

**Ще не перевірено:** `/factory` в інтерактивній сесії; агенти architect, task-manager, qa та browser testing; реальний deployment і rollback; GitHub Actions; `git push` через `excludedCommands`.
