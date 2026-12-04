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
  AGENT_SUMMARY.md        # сводка передачи, не ранбук
  README.md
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
- Пользовательские тексты UI и сообщения ошибок API — на русском. Исключение: `POST`/`PATCH /api/trips` отдают первую ошибку Joi (английский текст для длины и формата даты).
- Vitest использует рабочую `DATABASE_URL` и оставляет созданные строки. Не заводить вторую схему и не чистить чужие trip в тесте, если задача этого не требует.
- Файла `plan.md` в репозитории нет. Не восстанавливать его как источник поведения.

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
- Правка trip и расходов — только `draft` и `clarification_requested` (`409` иначе). Удаление отчёта — только `draft`, вместе с trip.
- `submit` / resubmit — те же два статуса и минимум один расход. Resubmit перезаписывает `submitted_at`.
- `approve` и `request-clarification` — только из `submitted`. Inbox показывает ещё `clarification_requested` и `approved`, но действий на них нет, пока сотрудник не отправит отчёт снова. Текст замечания: 1–2000 символов.
- Курсы: `POST /api/rates` — upsert по `(currency, effective_date)` для USD/EUR/BYN, ответ `201`. GBP через rates API не создаётся. В FX GBP всегда `1`, строка в таблице игнорируется. Snapshot `exchange_rate` и `amount_gbp` не пересчитывается, пока расход не сохранят снова.
- Чек необязателен. Поле `receipt`, multipart, MIME JPEG/PNG/PDF, лимит `5 * 1024 * 1024` байт.
- Дата расхода не проверяется на попадание в даты командировки.
- Seed: `employee@example.com`, `accountant@example.com`, пароль = `SEED_PASSWORD`. Демо-отчёт «London client meetings» остаётся `submitted`, даже если у него уже есть комментарий. Повторный seed удаляет только этот title.
