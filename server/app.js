import express from 'express';
import { doubleCsrfProtection, generateToken, invalidCsrfTokenError } from './middleware/csrf.js';
import { sessionMiddleware } from './middleware/session.js';
import { authRouter } from './routes/auth.js';
import { expensesRouter } from './routes/expenses.js';
import { ratesRouter } from './routes/rates.js';
import { reportsRouter } from './routes/reports.js';
import { tripsRouter } from './routes/trips.js';

export function createApp() {
  const app = express();

  app.use(express.json());
  app.use(...sessionMiddleware());
  app.use(doubleCsrfProtection);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/csrf', (req, res) => {
    const csrfToken = generateToken(req, res);
    res.json({ csrfToken });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/trips', tripsRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api/reports', expensesRouter);
  app.use('/api/rates', ratesRouter);

  app.use((err, _req, res, next) => {
    if (err === invalidCsrfTokenError || err.code === 'EBADCSRFTOKEN') {
      res.status(403).json({ error: 'Недействительный CSRF-токен' });
      return;
    }
    next(err);
  });

  app.use((err, _req, res, _next) => {
    console.error(err);
    res.status(500).json({ error: 'Внутренняя ошибка сервера' });
  });

  return app;
}
