import { Router } from 'express';
import Joi from 'joi';
import { sql } from '../../db/client.js';
import { CURRENCIES, CURRENCY_LIST, ROLES } from '../../shared/index.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { requireRole } from '../middleware/requireRole.js';

const RATE_CURRENCIES = CURRENCY_LIST.filter((code) => code !== CURRENCIES.GBP);

const rateBodySchema = Joi.object({
  currency: Joi.string()
    .valid(...RATE_CURRENCIES)
    .required(),
  rateToGbp: Joi.number().positive().required(),
  effectiveDate: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .required(),
});

const ratePatchSchema = Joi.object({
  rateToGbp: Joi.number().positive(),
  effectiveDate: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/),
}).min(1);

function formatDate(value) {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return String(value).slice(0, 10);
}

function toPublicRate(row) {
  return {
    id: row.id,
    currency: row.currency,
    rateToGbp: Number(row.rate_to_gbp),
    effectiveDate: formatDate(row.effective_date),
  };
}

function isUniqueViolation(err) {
  return err?.code === '23505';
}

export const ratesRouter = Router();

ratesRouter.use(requireAuth);
ratesRouter.use(requireRole(ROLES.ACCOUNTANT));

ratesRouter.get('/', async (_req, res, next) => {
  try {
    const rows = await sql`
      SELECT id, currency, rate_to_gbp, effective_date
      FROM exchange_rates
      ORDER BY effective_date DESC, currency ASC
    `;
    res.json({ rates: rows.map(toPublicRate) });
  } catch (err) {
    next(err);
  }
});

ratesRouter.post('/', async (req, res, next) => {
  try {
    const { error, value } = rateBodySchema.validate(req.body, { abortEarly: false });
    if (error) {
      res.status(400).json({ error: 'Некорректные данные курса' });
      return;
    }

    const [row] = await sql`
      INSERT INTO exchange_rates (currency, rate_to_gbp, effective_date)
      VALUES (${value.currency}, ${value.rateToGbp}, ${value.effectiveDate})
      ON CONFLICT (currency, effective_date) DO UPDATE
        SET rate_to_gbp = EXCLUDED.rate_to_gbp
      RETURNING id, currency, rate_to_gbp, effective_date
    `;

    res.status(201).json({ rate: toPublicRate(row) });
  } catch (err) {
    next(err);
  }
});

ratesRouter.patch('/:id', async (req, res, next) => {
  try {
    const { error, value } = ratePatchSchema.validate(req.body, { abortEarly: false });
    if (error) {
      res.status(400).json({ error: 'Некорректные данные курса' });
      return;
    }

    const [existing] = await sql`
      SELECT id, currency, rate_to_gbp, effective_date
      FROM exchange_rates
      WHERE id = ${req.params.id}
    `;
    if (!existing) {
      res.status(404).json({ error: 'Курс не найден' });
      return;
    }

    const nextRate = value.rateToGbp ?? Number(existing.rate_to_gbp);
    const nextDate = value.effectiveDate ?? formatDate(existing.effective_date);

    try {
      const [row] = await sql`
        UPDATE exchange_rates
        SET
          rate_to_gbp = ${nextRate},
          effective_date = ${nextDate}
        WHERE id = ${existing.id}
        RETURNING id, currency, rate_to_gbp, effective_date
      `;
      res.json({ rate: toPublicRate(row) });
    } catch (err) {
      if (isUniqueViolation(err)) {
        res.status(409).json({
          error: 'Курс для этой валюты и даты уже существует',
        });
        return;
      }
      throw err;
    }
  } catch (err) {
    next(err);
  }
});

ratesRouter.delete('/:id', async (req, res, next) => {
  try {
    const [row] = await sql`
      DELETE FROM exchange_rates
      WHERE id = ${req.params.id}
      RETURNING id
    `;
    if (!row) {
      res.status(404).json({ error: 'Курс не найден' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
