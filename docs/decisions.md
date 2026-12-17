# Architecture Decision Records

Append-only.

## ADR-001 (2026-12-16): Lean factory with deterministic control layer
- Context: autonomous SDLC with low token cost.
- Decision: one Sonnet session, four subagents, five skills, JSON state behind a Node CLI, evidence files, two hooks, native sandbox.
- Alternatives: external workflow engine, worktrees, parallel writers, database.
- Reasoning: owner's specification; simplest mechanisms that keep correctness and safety.
- Consequences: sequential execution; local enforcement is defence in depth, not a security boundary.
- Related tasks: factory Phase A.

## ADR-002 (2026-12-16): Один Nuxt 3 застосунок з in-memory станом
- Context: SPEC вимагає Nuxt 3 + Nitro + OpenAI; прототип на React/Express/Gemini; 16 годин.
- Decision: один Nuxt/Nitro процес, `Map` кімнат, без БД; з прототипу й макетів переносяться дизайн і придатна логіка, не стек.
- Alternatives: портувати прототип як є; окремий backend; Redis; Nuxt 4.
- Reasoning: SPEC є джерелом істини; найменше рухомих частин.
- Consequences: рівно один instance; restart/deploy втрачає кімнати. Ризик підтримки Nuxt 3 винесено в питання власниці.
- Related tasks: backlog ще не створений.

## ADR-003 (2026-12-16): Автентифікація і перевірка Origin
- Context: прототип передавав токен у query і не перевіряв Origin.
- Decision: токен кімнати в `Authorization: Bearer` (REST/SSE) та в першому WS-повідомленні `auth`; точна перевірка Origin на POST і WS upgrade.
- Alternatives: HttpOnly cookie (ускладнює дві вкладки та CSRF); `Sec-WebSocket-Protocol`; query string.
- Reasoning: токен не потрапляє в URL і логи proxy, без cookie-інфраструктури.
- Consequences: додаткова подія `auth`; неавтентифіковані сокети закриваються за 5 с.
- Related tasks: backlog ще не створений.

## ADR-004 (2026-12-16): Жодного неаутентифікованого AI; demo як серверна кімната
- Context: у прототипі translate/assistant без токена давали необмежені платні виклики.
- Decision: AI-endpoints лише з токеном; `/demo` створює `demo:true` кімнату з позначеним mock-peer і тим самим чатом та лімітами.
- Alternatives: публічна demo-гілка з IP-лімітом; повністю фейкова demo без AI.
- Reasoning: один шлях коду й одна модель лімітів, demo показує реальний AI.
- Consequences: demo залежить від WS; зловживання обмежують ліміт створення кімнат і глобальний AI-ліміт.
- Related tasks: backlog ще не створений.

## ADR-005 (2026-12-16): Opt-in згода та серверний контекст Copilot
- Context: згода за замовчуванням true, переклад її ігнорував, контекст надсилав клієнт.
- Decision: згода default false; `aiAllowed` фіксується на кожному повідомленні й перевіряється разом з поточною згодою автора; контекст будує лише сервер.
- Alternatives: вимагати згоду обох учасників; обов'язкова згода для входу.
- Reasoning: захищає дані автора й не блокує звичайний чат. Трактування SPEC треба підтвердити.
- Consequences: без згоди повідомлення `skipped`; додаються події consent.
- Related tasks: backlog ще не створений.

## ADR-006 (2026-12-16): Єдина політика AI-викликів
- Context: не було ліміту output, abort upstream, реальних тарифів і глобального ліміту.
- Decision: усі виклики через `server/services/ai`: 300 output tokens, 20 с, `maxRetries:0`, спільний AbortSignal, ліміти participant/room/global до виклику, тарифи з env або N/A.
- Alternatives: retries SDK; зашитий blended rate.
- Reasoning: передбачувані витрати та чесні метрики.
- Consequences: тимчасові збої видно користувачу (retry вручну); довгі переклади можуть обрізатися (питання 1).
- Related tasks: backlog ще не створений.

## ADR-007 (2026-12-16): Простий WebRTC-цикл і тимчасові TURN credentials
- Context: гонка media/signaling, TURN лише опційно зі статичними значеннями в клієнтському bundle.
- Decision: спершу media, потім WS; offer завжди від host; новий PeerConnection на кожну peer-сесію; retry = перепідключення WS; credentials видає сервер.
- Alternatives: perfect negotiation; ICE restart без перестворення; `VITE_TURN_*`.
- Reasoning: детерміновано, мало станів, секрети не в bundle.
- Consequences: retry коротко перериває WS; залежність від TURN API (fallback — STUN).
- Related tasks: backlog ще не створений.

## ADR-008 (2026-12-16): Render та Cloudflare TURN (пропозиція, чекає власницю)
- Context: потрібні один Node instance, HTTPS/WSS/SSE і TURN.
- Decision: Render Web Service (auto-deploy вимкнено) і Cloudflare Realtime TURN.
- Alternatives: Railway, Fly.io; Metered, Twilio, coturn (порівняння в [[project]]).
- Reasoning: найменше конфігурації; тимчасові credentials.
- Consequences: потрібні акаунти, секрети й підтвердження вартості; сплячий free-інстанс ламає in-memory кімнати.
- Related tasks: backlog ще не створений.

## ADR-009 (2026-12-16): Тести з fake OpenAI сервером
- Context: у прототипі тестів немає; CI не повинен витрачати гроші.
- Decision: Vitest (unit, integration), Playwright з двома contexts; OpenAI замінюється локальним HTTP-сервером через `NUXT_OPENAI_BASE_URL`; evals окремо з реальним ключем.
- Alternatives: mock-прапорець у коді; мок SDK лише в unit.
- Reasoning: перевіряє справжні SDK, стрім і abort без mock-гілок у продукті.
- Consequences: треба написати невеликий fake server; evals не є gate.
- Related tasks: backlog ще не створений.

## ADR-010 (2026-12-16): Nuxt 4 замість Nuxt 3 (погоджено власницею; замінює частину ADR-002)
- Context: Nuxt 3 з 31.07.2026 не отримує виправлень безпеки.
- Decision: Nuxt 4 зі стандартною структурою `app/`; FSD-шари `src/` лишаються в корені.
- Alternatives: Nuxt 3; комерційна extended support.
- Reasoning: підтримувана версія без додаткової вартості.
- Consequences: SPEC §2 оновлено; версії перевіряються в T-001.
- Related tasks: T-001.

## ADR-011 (2026-12-16): Ліміти проти зациклення та витрачання токенів (замінює числа ADR-006)
- Context: власниця вимагає ліміти, щоб тестування не з'їло бюджет і нічого не зациклилось.
- Decision: переклад до 1200 output tokens, Copilot 300; глобально 30/год і 100/добу; тести лише з fake OpenAI; eval до 10 запитів; reconnect до 10 спроб; фабрика: 2 repair cycles, 4 запуски ролі на задачу, maxTurns агентів, timeout команд 5 хв; api.openai.com не в allowlist sandbox.
- Alternatives: лише ліміти SPEC; покладатися на ліміт у кабінеті OpenAI.
- Reasoning: обмеження діють у коді, а не лише в інструкціях.
- Consequences: live-перевірки й eval запускає власниця; ліміт витрат у OpenAI все одно потрібен.
- Related tasks: T-001, T-004, T-008, T-009, T-013.

## ADR-012 (2026-12-16): WebSocket-обробники на рівні сервера
- Context: h3 у Nitro 2.14 приймає upgrade на будь-якому шляху, а хуки маршруту обирає власним парсером URL. Перевірки в route `/ws` обходились іншим шляхом і заголовком `Host` зі зворотним слешем (знайдено review T-003, відтворено E2E).
- Decision: усі хуки та `maxPayload` задаються в `server/plugins/websocket.ts` через `h3App.options.websocket`; route-файлу немає.
- Alternatives: перевірка шляху в глобальному хуку поверх route (залежить від збігу двох парсерів); приватне поле `ws._receiver` (не захищає інші шляхи).
- Reasoning: перевірки не залежать від того, як розібрано URL.
- Consequences: другий WebSocket-ендпоінт потребує розгалуження в цьому плагіні. При оновленні Nitro перевіряти E2E.
- Related tasks: T-003, T-005.

## ADR-013 (2026-12-17): Локалізація інтерфейсу UK/EN як погоджене власницею розширення
- Context: інтерфейс містить змішані англійські та українські написи. SPEC.md цього не вимагає й належить власниці, його не змінюємо. Власниця у чаті 2026-12-17 попросила додати локалізацію окремою задачею.
- Decision: власний невеликий словник і `t()` без нової залежності (`src/shared/i18n`). Мова інтерфейсу: збережений вибір, інакше мова браузера (uk* дає UK, решта EN), у кімнаті мова, обрана при вході; перемикач у шапці. Серверні помилки лишаються кодами, клієнт перекладає за кодом. Developer-панель метрик і внутрішні логи лишаються англійською.
- Alternatives: `@nuxtjs/i18n` (стандартно, але нова залежність і маршрути з префіксом мови, що ламає посилання кімнат); не локалізувати.
- Reasoning: маршрути й токени кімнат не змінюються, посилання лишаються сумісними, обсяг рядків малий.
- Consequences: e2e та smoke шукають елементи за видимим текстом, тому їх оновлюємо разом з UI без послаблення перевірок; фіксуємо мову `en-US` у Playwright. Субтитри з голосу (окрема майбутня функція) додадуть тексти в цей словник.
- Related tasks: T-015.

## ADR-014 (2026-12-17): Уточнення ADR-013 під час реалізації T-015
- Context: ADR-013 фіксує `en-US` для Playwright й залишає панель метрик англійською. Реалізація показала два конфлікти. Мова за замовчуванням форми входу тепер дорівнює мові інтерфейсу, а наявні e2e без явного вибору мови покладаються на UK для обох учасників. Панель метрик, що лишилась би українською в англійському UI, створює саме ті змішані мови, яких локалізація має позбутися.
- Decision: Playwright фіксує `locale: 'uk-UA'` (мова за замовчуванням форми й інтерфейсу збігається з нинішньою поведінкою тестів), окремий тест перемикача перевіряє EN. Панель метрик локалізується, як і решта інтерфейсу. Решта ADR-013 діє без змін.
- Alternatives: `en-US` для тестів і явний вибір мови в кожному тесті (змінює семантику тестів, а не лише селектори); залишити метрики українською.
- Reasoning: тести змінюються лише в селекторах, перевірки не слабшають; інтерфейс не змішує мови.
- Consequences: це змінює лише обсяг T-015. Нові ключі словника для метрик додаються в обидві мови.
- Related tasks: T-015. Уточнює ADR-013.
