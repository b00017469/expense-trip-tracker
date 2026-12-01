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

Vite проксирует `/api` на сервер внутри контейнера. Остановка: `Ctrl+C` в процессе compose или `docker compose down`.

## Переменные окружения

Файл `.env` (не коммитится). Образец — [`.env.example`](.env.example).

| Переменная | Назначение |
| --- | --- |
| `DATABASE_URL` | Строка подключения Postgres (в Compose по умолчанию `postgres://expense:expense@db:5432/expense_tracker`) |
| `SESSION_SECRET` | Секрет cookie-session |
| `CSRF_SECRET` | Секрет csrf-csrf; без него приложение не стартует корректно |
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

Повторный seed обновляет пароли/профили пользователей и пересоздаёт демо-trip с тем же title для employee.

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

Создание командировки автоматически создаёт связанный `expense_reports` со статусом `draft` (один отчёт на trip).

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

- Список и создание командировок; просмотр/правка своей trip
- Расходы в отчёте: создание, правка, удаление; вложение/замена чека
- Отправка отчёта (`submit`) из `draft` или повторная отправка (`resubmit`) из `clarification_requested`
- Удаление отчёта **только** в статусе `draft` (каскадно с trip/файлами чеков)
- Видит историю комментариев бухгалтера

### Бухгалтер (`accountant`)

- Inbox отчётов в статусах `submitted`, `clarification_requested`, `approved`
- Просмотр деталей, сумм в GBP, открытие чеков
- Запрос уточнения: тело замечания → запись в `report_comments`, статус `clarification_requested`
- Утверждение → `approved`
- Управление курсами валют (см. ниже)

Регистрации нет: только login / logout / me.

## Валюты и курсы

- Валюты расходов: **GBP, USD, EUR, BYN** (`shared/currencies.js`)
- При сохранении расхода сервер берёт курс из `exchange_rates`: последняя запись с `effective_date` ≤ `expense_date`; для **GBP** курс всегда **1** (`server/services/fx.js`)
- В строке расхода фиксируются snapshot `exchange_rate` и `amount_gbp`
- Внешних FX API нет — курсы задаёт бухгалтер
- CRUD `/api/rates` и страница `/rates`: валюты **USD, EUR, BYN** (GBP в UI/API курсов не создаётся)

## Чеки

- Форматы: JPEG, PNG, PDF
- Лимит размера: ~5 MB (`multer` в `server/middleware/upload.js`)
- Хранение: файлы в `UPLOAD_DIR`, путь и MIME в `expenses`
- Выдача: `GET /api/reports/:reportId/expenses/:expenseId/receipt` (с проверкой доступа)

## HTTP API (обзор)

Базовый префикс `/api`. Сессия — cookie. Мутации требуют заголовок `x-csrf-token` (токен с `GET /api/csrf`). Сообщения об ошибках — на русском.

| Метод | Путь | Кто | Смысл |
| --- | --- | --- | --- |
| GET | `/health` | — | liveness |
| GET | `/csrf` | — | CSRF-токен |
| POST | `/auth/login` | — | вход (rate-limit) |
| POST | `/auth/logout` | авторизованный | выход |
| GET | `/auth/me` | авторизованный | текущий пользователь |
| GET | `/trips` | авторизованный | свои командировки (`employee_id` = текущий пользователь) |
| POST | `/trips` | employee | создать trip + draft report |
| GET | `/trips/:id` | владелец trip | детали |
| PATCH | `/trips/:id` | employee (владелец) | правка |
| GET | `/reports` | по роли | список отчётов (inbox / свои) |
| GET | `/reports/:reportId` | по доступу | отчёт + trip + expenses + totals |
| GET | `/reports/:reportId/comments` | по доступу | история замечаний |
| POST | `/reports/:reportId/submit` | employee | submit / resubmit |
| DELETE | `/reports/:reportId` | employee | удалить draft |
| POST | `/reports/:reportId/request-clarification` | accountant | замечание + статус |
| POST | `/reports/:reportId/approve` | accountant | утвердить |
| GET | `/reports/:reportId/expenses` | по доступу | список расходов |
| POST | `/reports/:reportId/expenses` | employee | создать (multipart) |
| PATCH | `/reports/:reportId/expenses/:expenseId` | employee | правка / замена чека |
| DELETE | `/reports/:reportId/expenses/:expenseId` | employee | удалить |
| GET | `/reports/:reportId/expenses/:expenseId/receipt` | по доступу | файл чека |
| GET | `/rates` | accountant | список курсов |
| POST | `/rates` | accountant | создать |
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

Тексты интерфейса — на русском.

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

Каталог `tests/`. Поднимают приложение через хелпер `tests/helpers/http.js` без отдельного браузера.

| Файл | Покрытие |
| --- | --- |
| `auth.test.js` | login / logout / me, CSRF |
| `trips.test.js` | командировки и draft report |
| `expenses.test.js` | расходы и чеки |
| `reports-workflow.test.js` | submit → clarification → resubmit → approve |
| `rates.test.js` | курсы бухгалтера |

### E2E (Playwright)

- Конфиг: [`playwright.config.js`](playwright.config.js) — `testDir: e2e`, `baseURL: http://127.0.0.1:5173`, один проект Chromium, без `webServer` (приложение уже в Compose)
- Сценарий: [`e2e/full-workflow.spec.js`](e2e/full-workflow.spec.js) — сотрудник создаёт отчёт с BYN+EUR и PDF/PNG → бухгалтер clarification → сотрудник меняет чек и resubmit → бухгалтер approve
- Chromium ставится в образе: `npx playwright install --with-deps chromium` в [`Dockerfile`](Dockerfile)

Перед E2E нужны migrate + seed и работающие UI/API в compose.

## Структура репозитория

```text
/
  AGENTS.md                 # контракт для ИИ-агента
  README.md
  plan.md                   # временный план разработки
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
