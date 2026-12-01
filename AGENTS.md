# AGENTS.md — Expense Trip Tracker

Контракт для ИИ-агента и разработчика. Приложение: локальный трекер командировочных расходов (сотрудник + бухгалтер).

## Стек

- Node.js 24 (ESM), Express, Joi, multer
- PostgreSQL, драйвер `postgres` (чистый SQL, без ORM)
- Auth: cookie-session, csrf-csrf, argon2, express-rate-limit (login)
- Frontend: React, React Router, Vite, Tailwind CSS
- Lint/format: Biome
- Docker Compose (Postgres 16 + app Node 24)
- Тесты: Vitest (API), Playwright (E2E, Chromium в образе)
- Единый `package.json` в корне

## Структура

```text
/
  AGENTS.md
  README.md
  plan.md                 # временный план разработки
  package.json
  docker-compose.yml
  Dockerfile
  biome.json
  playwright.config.js
  vitest.config.js
  .env.example
  shared/                 # roles, reportStatuses, currencies
  db/
    client.js
    migrate.js
    seed.js               # argon2 + фикстуры чеков; нужен SEED_PASSWORD
    migrations/
    fixtures/receipts/
  server/
    app.js
    index.js
    middleware/           # session, csrf, requireAuth, requireRole, upload
    routes/               # auth, trips, reports, expenses, rates
    services/fx.js
  client/
    vite.config.js
    src/
      pages/              # Login, Trips, NewTrip, Report, Inbox, Rates, HomeRedirect
      api.js
      auth.jsx
  uploads/                # runtime, в git не коммитить
  tests/                  # Vitest: auth, trips, expenses, reports-workflow, rates
  e2e/                    # Playwright: full-workflow + helpers
```

## Правила

- Чистый SQL через `postgres`; ORM не использовать.
- Константы ролей, статусов и валют — только из `shared/`.
- Vitest уже есть по слоям API (auth, trips, expenses, reports, rates); при изменениях API обновлять тесты.
- E2E: один сквозной сценарий в `e2e/full-workflow.spec.js`.
- Не коммитить секреты, `.env`, сборки (`dist/`), образы Docker, содержимое `uploads/`.
- Не добавлять зависимости без явной необходимости.
- Регистрация не нужна: только login / logout / me + CSRF; rate-limit на login.
- v1 без OCR, email, 2FA и публичного деплоя.
- Пользовательские тексты UI и сообщения ошибок API — на русском.

## Команды

Запуск только через Docker Compose (образ Node 24). Локальный `npm run dev` на хосте не используем. Для seed обязателен `SEED_PASSWORD` в `.env`.

```bash
cp .env.example .env
docker compose up --build
# API http://localhost:3001 , Vite http://localhost:5173
docker compose exec app npm run db:migrate
docker compose exec app npm run db:seed
docker compose exec app npm test
docker compose exec app npm run test:e2e
docker compose exec app npm run lint
```

## Домен v1

- Роли: `employee`, `accountant`.
- Статусы отчёта: `draft` → `submitted` → `approved` | `clarification_requested` → снова `submitted` → `approved`.
- Employee: командировки; расходы (create / patch / delete + чек); submit / resubmit; удаление только `draft`-отчёта.
- Accountant: inbox (`submitted` / `clarification_requested` / `approved`); просмотр чеков; request-clarification → `report_comments` (история); approve; CRUD курсов (`/api/rates`, UI `/rates`) для USD/EUR/BYN — **GBP в rates API/UI не создаётся** (в FX GBP = 1).
- Валюты позиций: GBP, USD, EUR, BYN; курс — последний `effective_date` ≤ даты расхода; в позиции — snapshot `exchange_rate` и `amount_gbp`.
- Чеки: JPEG/PNG/PDF до ~5 MB.
- Seed: `employee@example.com`, `accountant@example.com`, пароль = `SEED_PASSWORD`.
