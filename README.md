# AI-Connect

Lean Software Factory на Claude Code + (згодом) продукт AI Connect.

## Старт

1. Відкрийте репозиторій у `claude` й підтвердіть **trust dialog** (без нього `permissions.allow` ігноруються). Потрібен Claude Code ≥ 2.1.295, Node ≥ 22.13, git.
2. Покладіть вимоги продукту в `docs/SPEC.md`.
3. `/factory bootstrap` → один звіт на погодження.
4. Після згоди виконайте самі: `! node .factory/scripts/factory.mjs approve` (фіксує hashes захищених файлів і backlog).
5. `/factory run`.

## Команди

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

## Як працює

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

## Що enforced, а що лише policy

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

## Обмеження

- Локальні hooks і Markdown **не є security boundary**. `state.json` та `evidence/` мають бути доступні скриптам, тож довільний скрипт агента може їх переписати. Справжній бар'єр — CI та branch protection на GitHub (увімкніть самі).
- Файли не immutable: зміни виявляються, а не фізично неможливі. Той, хто може виконати `approve`, може перезафіксувати hashes; дивіться diff `.factory/integrity.json`.
- `git push` / `git fetch` виконуються поза sandbox (потрібен SSH) і потребують підтвердження; `branchPolicy.autoPush = false`, доки не погоджено інше.
- `pnpm run e2e` також виконується поза sandbox (інакше Chromium не стартує; дозволено власницею). Код тестів і build під час цієї команди не має обмежень sandbox.
- Token usage доступний лише для foreground agent і лише за останній API-запит. Фонові агенти — без usage.
- Записуються user prompts від 40 символів; секрети редагуються за шаблонами (не гарантія). Репозиторій публічний, тому `docs/prompts/{user,agents}` та `.factory/prompts/` у `.gitignore` і лишаються тільки локально. Щоб версіонувати їх, приберіть ці рядки.
- Guard може помилково блокувати команду, що лише згадує `.env` чи захищений шлях поруч із `>`.
- Виконання послідовне: одна активна задача.
- Мережевий allowlist містить лише npm і GitHub; локальні порти дозволені. Live-перевірки з OpenAI і хостингом виконує власниця.

## Перевірено

**Selftests (23, fixtures + mock deploy):** вибір задач, залежності, переходи, DONE без evidence, failed tests/review/security, stale evidence, repair limit, blocked/незалежні задачі, recovery, protected artifacts, guard, release/post-deploy/rollback, відсутність дублювання стану, редакція секретів.

**Реальний Claude Code 2.1.348 (headless, одноразова копія, 2026-12-16):** блокування hook'ом, sandbox deny запису й мережі, непряме читання `.env`, запуск reviewer і запис evidence hook'ом, trace промптів, selftests усередині sandbox.

**Ще не перевірено:** `/factory` в інтерактивній сесії; агенти architect, task-manager, qa та browser testing; реальний deployment і rollback; GitHub Actions; `git push` через `excludedCommands`.
