# Expense Trip Tracker

Локальный трекер командировочных расходов для двух ролей: **сотрудник** оформляет командировку и отчёт с чеками, **бухгалтер** проверяет, запрашивает уточнения и утверждает. Версия v1 рассчитана на запуск через Docker Compose на машине разработчика.

## Стек

| Слой | Технологии |
| --- | --- |
| Runtime | Node.js 24, ESM, единый `package.json` в корне |
| API | Express, Joi, multer |
| БД | PostgreSQL 16, драйвер [`postgres`](https://github.com/porsager/postgres) (чистый SQL, без ORM) |
| Auth | cookie-session, csrf-csrf, argon2, express-rate-limit (login) |
| UI | React 19, React Router, Vite 6, Tailwind CSS 4 |
| Инфра | Docker Compose (`db` + `app`) |
| Качество | Biome, Vitest (API), Playwright (E2E, Chromium в образе) |

## Требования

- Docker и Docker Compose
- Свободные порты: **5173** (Vite), **3001** (API), **5432** (Postgres)
- Node.js на хосте **не нужен** — зависимости и скрипты выполняются в контейнере `app`

## Быстрый старт

```bash
cp .env.example .env
docker compose up --build
```

В другом терминале (после готовности контейнеров):

```bash
docker compose exec app npm run db:migrate
docker compose exec app npm run db:seed
```

- UI: http://localhost:5173  
- API: http://localhost:3001 (`GET /api/health` → `{ "ok": true }`)

Vite слушает `0.0.0.0:5173` (`host: true` в `client/vite.config.js`) и проксирует `/api` на `http://127.0.0.1:3001` внутри контейнера `app`. Оба процесса поднимает `npm run dev`. Остановка: `Ctrl+C` в процессе compose или `docker compose down`.

## Переменные окружения

Файл `.env` (не коммитится). Образец — [`.env.example`](.env.example).

| Переменная | Назначение |
| --- | --- |
| `DATABASE_URL` | Строка подключения Postgres (в Compose по умолчанию `postgres://expense:expense@db:5432/expense_tracker`) |
| `SESSION_SECRET` | Ключ cookie `session` (`httpOnly`, `SameSite=Lax`, 24 часа, `secure: false`). Без переменной процесс падает при старте |
| `CSRF_SECRET` | Секрет csrf-csrf. Без переменной процесс падает при загрузке middleware |
| `SEED_PASSWORD` | Пароль демо-пользователей; **обязателен** для `npm run db:seed` |
| `PORT` | Порт HTTP API (по умолчанию `3001`) |
| `UPLOAD_DIR` | Каталог загруженных чеков (по умолчанию `uploads`) |

В `docker-compose.yml` для сервиса `app` `DATABASE_URL` дополнительно задаётся через `environment` на хост `db`.

## Демо-данные (seed)

`docker compose exec app npm run db:seed` (`db/seed.js`):

- Пользователи (upsert по email, пароль = `SEED_PASSWORD`):
  - `employee@example.com` — Anna Employee, роль `employee`
  - `accountant@example.com` — Boris Accountant, роль `accountant`
- Курсы на `2025-11-01`: GBP=1, USD=0.78, EUR=0.86, BYN=0.24
- Демо-командировка «London client meetings» (London, 2025-11-10…14) со статусом отчёта `submitted`, двумя расходами (отель GBP + такси EUR) и комментарием бухгалтера
- Файлы чеков копируются из `db/fixtures/receipts/` в `UPLOAD_DIR`

Повторный seed обновляет пароли и профили пользователей по email. Затем удаляет у employee только trip с заголовком «London client meetings» и создаёт его заново. Остальные командировки, в том числе оставленные Vitest, не удаляются.

Демо-отчёт остаётся в `submitted`. Комментарий бухгалтера вставляется напрямую и не переводит статус в `clarification_requested`, поэтому отчёт всё ещё можно утвердить или вернуть на уточнение. Строка курса GBP в seed для расчёта не нужна: `resolveRateToGbp` для GBP всегда возвращает `1`.

## Архитектура

Monorepo: один корневой `package.json`, скрипт `dev` поднимает API (`node --watch server/index.js`) и Vite одновременно через `concurrently`.

```text
docker compose
├── db   — postgres:16-alpine, volume pgdata, healthcheck
└── app  — сборка из Dockerfile (Node 24 + Playwright Chromium)
           volumes: .:/app , named volume для /app/node_modules
           command: npm run dev
```

| Каталог | Роль |
| --- | --- |
| `server/` | Express API: `app.js`, маршруты, middleware, FX |
| `client/` | React SPA |
| `shared/` | Константы ролей, статусов, валют (импорт и на сервере, и в UI через alias `@shared`) |
| `db/` | клиент SQL, миграции, seed, фикстуры чеков |
| `tests/` | Vitest |
| `e2e/` | Playwright |
| `uploads/` | runtime-файлы чеков (в git только `.gitkeep`) |

### Схема БД

Миграция: [`db/migrations/001_init.sql`](db/migrations/001_init.sql).

```text
users(id, email, password_hash, full_name, role, created_at)
trips(id, employee_id, title, destination, start_date, end_date, created_at)
expense_reports(id, trip_id UNIQUE, status, submitted_at, updated_at)
report_comments(id, report_id, author_id, body, created_at)
expenses(id, report_id, description, amount, currency, expense_date,
         exchange_rate, amount_gbp, receipt_path, receipt_mime, created_at)
exchange_rates(id, currency, rate_to_gbp, effective_date,
               UNIQUE(currency, effective_date))
```

Создание командировки в одной транзакции создаёт связанный `expense_reports` со статусом `draft` (один отчёт на trip). Повторный `npm run db:migrate` безопасен: `db/migrate.js` пишет имя файла в `schema_migrations` и пропускает уже применённый SQL. Поля командировки: `title` и `destination` по 1–200 символов, даты `YYYY-MM-DD`, `end_date >= start_date`.

## Роли и бизнес-процесс

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> submitted: submit
  submitted --> approved: approve
  submitted --> clarification_requested: requestClarification
  clarification_requested --> submitted: resubmit
  approved --> [*]
```

### Сотрудник (`employee`)

- Список и создание своих командировок; `GET /api/trips` фильтрует по `employee_id` сессии
- Правка trip и расходов (создание, изменение, удаление, замена чека) только в `draft` и `clarification_requested`. В `submitted` и `approved` API отвечает `409`
- Отправка (`submit` и повторная отправка) только из `draft` или `clarification_requested` и только если в отчёте есть хотя бы один расход. Повторная отправка заново записывает `submitted_at`
- Удаление отчёта **только** в статусе `draft`: удаляется trip, отчёт каскадом и файлы чеков
- Видит историю комментариев

### Бухгалтер (`accountant`)

- Inbox (`GET /api/reports`) — статусы `submitted`, `clarification_requested`, `approved`, сортировка по `submitted_at`. Черновики в inbox не попадают. Своих командировок у бухгалтера нет: `GET /api/trips` для него пустой, `POST /api/trips` — `403`
- Просмотр деталей, сумм в GBP и чеков владельца
- Запрос уточнения и утверждение — **только из `submitted`**. Отчёт в `clarification_requested` виден в inbox, но `approve` и повторный запрос возвращают `409`, пока сотрудник не отправит отчёт снова
- Текст замечания обязателен, 1–2000 символов. Он пишется в `report_comments`, статус становится `clarification_requested`
- Курсы валют (см. ниже)

Регистрации нет. `POST /api/auth/logout` не проверяет сессию, но как и остальные мутации требует CSRF.

## Валюты и курсы

- Валюты расходов: **GBP, USD, EUR, BYN** (`shared/currencies.js`)
- При сохранении расхода сервер берёт курс из `exchange_rates`: последняя запись с `effective_date` ≤ `expense_date`. Для **GBP** курс всегда **1**, строка GBP в таблице не читается (`server/services/fx.js`)
- В строке фиксируются snapshot `exchange_rate` и `amount_gbp = round(amount * rate, 2)`. Поздняя правка или удаление курса уже сохранённые строки не пересчитывает. Новый snapshot пишется только при создании или `PATCH` этого расхода
- Нет подходящего курса — `400` «Нет курса валюты на дату расхода». Дата расхода не обязана попадать в интервал командировки
- Внешних FX API нет — курсы задаёт бухгалтер
- `POST /api/rates` — upsert по `(currency, effective_date)` и всегда отвечает `201`, в том числе когда строка уже была. Валюты создания: **USD, EUR, BYN**. `PATCH` валюту не меняет; пересечение с другой датой той же валюты — `409`. `GET /api/rates` возвращает все строки таблицы, включая GBP, если его записал seed

## Чеки

- Чек необязателен. Файл передаётся только полем `receipt` в `multipart/form-data`. Без файла достаточно JSON `{ description, amount, currency, expenseDate }`: multer пропускает запрос, если это не multipart, а `express.json()` уже заполнил `req.body`. Поля: `description` 1–500 символов, `amount` > 0, `currency`, `expenseDate` в формате `YYYY-MM-DD`
- MIME: `image/jpeg`, `image/png`, `application/pdf`. Иной тип — `400` «Чек должен быть в формате JPEG, PNG или PDF»
- Лимит ровно 5 МБ (`5 * 1024 * 1024`). Превышение — `400` «Размер файла чека не должен превышать 5 МБ»
- Имя файла `{uuid}{расширение}` в `UPLOAD_DIR`. Замена чека удаляет предыдущий файл с диска
- Выдача: `GET /api/reports/:reportId/expenses/:expenseId/receipt` для владельца или бухгалтера. Нет файла — `404` «Чек не найден»

## HTTP API (обзор)

Базовый префикс `/api`. Сессия — cookie `session`. Мутации (`POST`, `PATCH`, `DELETE`) требуют заголовок `x-csrf-token`. Токен — поле `csrfToken` из `GET /api/csrf`. Cookie `x-csrf-token` выставлена как `httpOnly`, из JS её не прочитать. `GET` / `HEAD` / `OPTIONS` заголовок не шлют (`client/src/api.js`).

Ответы об ошибках — JSON `{ "error": "…" }` на русском. Исключение: `POST` и `PATCH /api/trips` отдают первую ошибку Joi. Для длины и формата даты она на английском; для `endDate < startDate` — «Дата окончания не может быть раньше даты начала». Лимит логина (`20` запросов за `15` минут) отвечает `429` текстом `express-rate-limit`, не этим JSON. При `NODE_ENV=test` лимит выключен.

| Метод | Путь | Кто | Смысл |
| --- | --- | --- | --- |
| GET | `/health` | — | liveness |
| GET | `/csrf` | — | CSRF-токен |
| POST | `/auth/login` | — | вход (rate-limit) |
| POST | `/auth/logout` | CSRF, сессия не обязательна | сброс cookie `session` |
| GET | `/auth/me` | авторизованный | текущий пользователь |
| GET | `/trips` | авторизованный | свои командировки (`employee_id` = текущий пользователь) |
| POST | `/trips` | employee | создать trip + draft report |
| GET | `/trips/:id` | владелец trip | детали |
| PATCH | `/trips/:id` | employee, владелец | правка в `draft` или `clarification_requested` |
| GET | `/reports` | по роли | список отчётов (inbox / свои) |
| GET | `/reports/:reportId` | по доступу | отчёт + trip + expenses + totals |
| GET | `/reports/:reportId/comments` | по доступу | история замечаний |
| POST | `/reports/:reportId/submit` | employee | submit / resubmit, нужен ≥1 расход |
| DELETE | `/reports/:reportId` | employee | удалить draft |
| POST | `/reports/:reportId/request-clarification` | accountant | замечание, только из `submitted` |
| POST | `/reports/:reportId/approve` | accountant | утвердить, только из `submitted` |
| GET | `/reports/:reportId/expenses` | по доступу | список расходов |
| POST | `/reports/:reportId/expenses` | employee | создать, multipart, только черновик или уточнение |
| PATCH | `/reports/:reportId/expenses/:expenseId` | employee | правка / замена чека, те же статусы |
| DELETE | `/reports/:reportId/expenses/:expenseId` | employee | удалить, те же статусы |
| GET | `/reports/:reportId/expenses/:expenseId/receipt` | по доступу | файл чека |
| GET | `/rates` | accountant | список курсов |
| POST | `/rates` | accountant | upsert по валюте и дате, ответ `201` |
| PATCH | `/rates/:id` | accountant | изменить |
| DELETE | `/rates/:id` | accountant | удалить |

Точные правила доступа и валидации — в `server/routes/*` и Vitest.

## UI-маршруты

| Путь | Роль | Страница |
| --- | --- | --- |
| `/login` | — | вход |
| `/` | авторизованный | редирект: employee → `/trips`, accountant → `/inbox` |
| `/trips` | employee | список командировок |
| `/trips/new` | employee | новая командировка |
| `/reports/:reportId` | обе роли | отчёт, расходы, действия по статусу |
| `/inbox` | accountant | очередь отчётов |
| `/rates` | accountant | курсы валют |

Тексты интерфейса — на русском. Чужая роль на `/trips`, `/inbox` и `/rates` уходит на `/`, а оттуда — на домашний маршрут роли. Страница отчёта открыта обеим ролям; чужой отчёт API отдаёт как `404`.

## Команды

Все команды — **внутри** контейнера `app` (сервисы должны быть запущены):

```bash
docker compose exec app npm run db:migrate   # применить SQL-миграции
docker compose exec app npm run db:seed      # демо-данные (нужен SEED_PASSWORD)
docker compose exec app npm test             # Vitest
docker compose exec app npm run test:e2e     # Playwright
docker compose exec app npm run lint         # Biome check
```

Локальный `npm run dev` на хосте в workflow проекта не используется.

## Тесты

### API (Vitest)

Каталог `tests/`. Хелпер `tests/helpers/http.js` поднимает `createApp()` на случайном порту и ходит в ту же `DATABASE_URL`, что и приложение. Отдельной тестовой базы нет. Нужны миграции, seed и `SEED_PASSWORD`. `fileParallelism: false`. Тесты создают командировки (`Test trip …` и другие) и не удаляют их.

| Файл | Покрытие |
| --- | --- |
| `auth.test.js` | login / logout / me, CSRF |
| `trips.test.js` | командировки и draft report |
| `expenses.test.js` | расходы и чеки |
| `reports-workflow.test.js` | submit → clarification → resubmit → approve |
| `rates.test.js` | курсы бухгалтера |

### E2E (Playwright)

- Конфиг: [`playwright.config.js`](playwright.config.js) — `testDir: e2e`, `baseURL: http://127.0.0.1:5173`, один проект Chromium, `workers: 1`, таймаут теста 180 с, без `webServer` (UI и API уже в Compose)
- Сценарий: [`e2e/full-workflow.spec.js`](e2e/full-workflow.spec.js) — сотрудник создаёт отчёт с BYN+EUR и PDF/PNG → бухгалтер clarification → сотрудник меняет чек и resubmit → бухгалтер approve
- Chromium ставится в образе: `npx playwright install --with-deps chromium` в [`Dockerfile`](Dockerfile)

Перед E2E нужны migrate + seed и работающие UI/API в compose.

## Структура репозитория

```text
/
  AGENTS.md                 # контракт для ИИ-агента
  AGENT_SUMMARY.md          # сводка передачи проекта, не ранбук
  README.md
  package.json
  docker-compose.yml
  Dockerfile
  biome.json
  playwright.config.js
  vitest.config.js
  .env.example
  shared/
    roles.js
    reportStatuses.js
    currencies.js
    index.js
  db/
    client.js
    migrate.js
    seed.js
    migrations/001_init.sql
    fixtures/receipts/
  server/
    app.js
    index.js
    middleware/
    routes/
    services/fx.js
  client/
    index.html
    vite.config.js
    src/
      App.jsx
      api.js
      auth.jsx
      pages/
  uploads/
  tests/
  e2e/
```

## Типичные сбои

| Симптом | Откуда в коде |
| --- | --- |
| `409` при правке командировки или расхода | Статус не `draft` и не `clarification_requested` (`server/routes/trips.js`, `server/routes/expenses.js`) |
| `409` на approve или уточнении | Статус не `submitted`. Отчёт на уточнении ждёт повторной отправки (`server/routes/reports.js`) |
| `400` «Добавьте хотя бы один расход перед отправкой» | `submit` пустого отчёта |
| `400` «Нет курса валюты на дату расхода» | Для USD/EUR/BYN нет строки с `effective_date` ≤ даты расхода |
| `400` при загрузке чека | MIME не JPEG/PNG/PDF или файл больше 5 МБ. Поле файла — `receipt` |
| `403` «Недействительный CSRF-токен» | Нет заголовка `x-csrf-token` на мутации. Токен каждый раз запрашивается у `GET /api/csrf` |
| `401` «Требуется вход» | Нет `session` или пользователь с `userId` из cookie уже удалён |
| `403` «Недостаточно прав» | Роль не совпала: расходы и submit — `employee`, курсы, approve и уточнение — `accountant` |
| Процесс падает на старте | Нет `SESSION_SECRET` или `CSRF_SECRET` |
| С хоста открывается не тот порт | UI — `5173`, API напрямую — `3001`. Прокси Vite смотрит на loopback **внутри** `app`, не на хост |
| В списке сотрудника появились `Test trip` | `npm test` пишет в рабочую базу и строки не чистит |
| Повторный seed откатил демо-отчёт | Удаляется trip employee с title `London client meetings` |
| Курс поменяли, сумма в GBP у старой строки та же | Snapshot не пересчитывается задним числом |

## Ограничения v1

- Нет регистрации, OCR чеков, email-уведомлений, 2FA
- Нет публичного деплоя и внешних API курсов
- Разработка и прогон тестов — через Docker Compose
- Один отчёт на командировку; утверждённый отчёт не редактируется сотрудником

## Замечания по разработке

- Не коммитить `.env`, содержимое `uploads/`, `dist/`, отчёты Playwright (`test-results/`, `playwright-report/`)
- Роли, статусы, валюты — только из `shared/`
- SQL без ORM
- UI и пользовательские ошибки API — на русском
- Подробный контракт для агентов: [`AGENTS.md`](AGENTS.md)
