import { unlink } from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import Joi from 'joi';
import { sql } from '../../db/client.js';
import { CURRENCY_LIST, REPORT_STATUSES, ROLES } from '../../shared/index.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { requireRole } from '../middleware/requireRole.js';
import { uploadReceipt } from '../middleware/upload.js';
import { computeAmountGbp, resolveRateToGbp } from '../services/fx.js';

const expenseBodySchema = Joi.object({
  description: Joi.string().trim().min(1).max(500).required(),
  amount: Joi.number().positive().required(),
  currency: Joi.string()
    .valid(...CURRENCY_LIST)
    .required(),
  expenseDate: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .required(),
});

const expensePatchSchema = Joi.object({
  description: Joi.string().trim().min(1).max(500),
  amount: Joi.number().positive(),
  currency: Joi.string().valid(...CURRENCY_LIST),
  expenseDate: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/),
}).min(1);

function isEditableStatus(status) {
  return (
    status === REPORT_STATUSES.DRAFT || status === REPORT_STATUSES.CLARIFICATION_REQUESTED
  );
}

function formatDate(value) {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return String(value).slice(0, 10);
}

function toPublicExpense(row) {
  return {
    id: row.id,
    reportId: row.report_id,
    description: row.description,
    amount: Number(row.amount),
    currency: row.currency,
    expenseDate: formatDate(row.expense_date),
    exchangeRate: Number(row.exchange_rate),
    amountGbp: Number(row.amount_gbp),
    hasReceipt: Boolean(row.receipt_path),
    receiptMime: row.receipt_mime ?? null,
    createdAt: row.created_at,
  };
}

async function findOwnedReport(reportId, userId) {
  const [row] = await sql`
    SELECT r.id, r.status, r.trip_id, t.employee_id
    FROM expense_reports r
    INNER JOIN trips t ON t.id = r.trip_id
    WHERE r.id = ${reportId}
      AND t.employee_id = ${userId}
  `;
  return row ?? null;
}

async function findAccessibleReport(reportId, session) {
  const [row] = await sql`
    SELECT r.id, r.status, r.trip_id, t.employee_id
    FROM expense_reports r
    INNER JOIN trips t ON t.id = r.trip_id
    WHERE r.id = ${reportId}
  `;
  if (!row) {
    return null;
  }
  const isOwner = row.employee_id === session.userId;
  const isAccountant = session.role === ROLES.ACCOUNTANT;
  if (!isOwner && !isAccountant) {
    return null;
  }
  return row;
}

export const expensesRouter = Router({ mergeParams: true });

expensesRouter.use(requireAuth);

expensesRouter.get('/:reportId/expenses', async (req, res, next) => {
  try {
    const report = await findAccessibleReport(req.params.reportId, req.session);
    if (!report) {
      res.status(404).json({ error: 'Отчёт не найден' });
      return;
    }

    const rows = await sql`
      SELECT *
      FROM expenses
      WHERE report_id = ${report.id}
      ORDER BY expense_date ASC, created_at ASC
    `;

    res.json({ expenses: rows.map(toPublicExpense) });
  } catch (err) {
    next(err);
  }
});

expensesRouter.post(
  '/:reportId/expenses',
  requireRole(ROLES.EMPLOYEE),
  uploadReceipt,
  async (req, res, next) => {
    try {
      const report = await findOwnedReport(req.params.reportId, req.session.userId);
      if (!report) {
        res.status(404).json({ error: 'Отчёт не найден' });
        return;
      }

      if (!isEditableStatus(report.status)) {
        res.status(409).json({ error: 'Расходы можно менять только в черновике или при уточнении' });
        return;
      }

      const raw = {
        description: req.body.description,
        amount: req.body.amount === undefined || req.body.amount === '' ? undefined : Number(req.body.amount),
        currency: req.body.currency,
        expenseDate: req.body.expenseDate,
      };

      const { error, value } = expenseBodySchema.validate(raw, { abortEarly: false });
      if (error) {
        res.status(400).json({ error: 'Некорректные данные расхода' });
        return;
      }

      const rate = await resolveRateToGbp(value.currency, value.expenseDate);
      if (rate === null) {
        res.status(400).json({ error: 'Нет курса валюты на дату расхода' });
        return;
      }

      const amountGbp = computeAmountGbp(value.amount, rate);
      const receiptPath = req.file ? path.join(req.file.destination, req.file.filename) : null;
      const receiptMime = req.file?.mimetype ?? null;

      const [expense] = await sql`
        INSERT INTO expenses (
          report_id, description, amount, currency, expense_date,
          exchange_rate, amount_gbp, receipt_path, receipt_mime
        ) VALUES (
          ${report.id},
          ${value.description},
          ${value.amount},
          ${value.currency},
          ${value.expenseDate},
          ${rate},
          ${amountGbp},
          ${receiptPath},
          ${receiptMime}
        )
        RETURNING *
      `;

      await sql`
        UPDATE expense_reports
        SET updated_at = now()
        WHERE id = ${report.id}
      `;

      res.status(201).json({ expense: toPublicExpense(expense) });
    } catch (err) {
      next(err);
    }
  },
);

expensesRouter.patch(
  '/:reportId/expenses/:expenseId',
  requireRole(ROLES.EMPLOYEE),
  uploadReceipt,
  async (req, res, next) => {
    try {
      const report = await findOwnedReport(req.params.reportId, req.session.userId);
      if (!report) {
        res.status(404).json({ error: 'Отчёт не найден' });
        return;
      }

      if (!isEditableStatus(report.status)) {
        res.status(409).json({ error: 'Расходы можно менять только в черновике или при уточнении' });
        return;
      }

      const [existing] = await sql`
        SELECT *
        FROM expenses
        WHERE id = ${req.params.expenseId}
          AND report_id = ${report.id}
      `;
      if (!existing) {
        res.status(404).json({ error: 'Расход не найден' });
        return;
      }

      const raw = {};
      if (req.body.description !== undefined) {
        raw.description = req.body.description;
      }
      if (req.body.amount !== undefined && req.body.amount !== '') {
        raw.amount = Number(req.body.amount);
      }
      if (req.body.currency !== undefined) {
        raw.currency = req.body.currency;
      }
      if (req.body.expenseDate !== undefined) {
        raw.expenseDate = req.body.expenseDate;
      }

      const hasFile = Boolean(req.file);
      if (Object.keys(raw).length === 0 && !hasFile) {
        res.status(400).json({ error: 'Некорректные данные расхода' });
        return;
      }

      let value = {};
      if (Object.keys(raw).length > 0) {
        const validated = expensePatchSchema.validate(raw, { abortEarly: false });
        if (validated.error) {
          res.status(400).json({ error: 'Некорректные данные расхода' });
          return;
        }
        value = validated.value;
      }

      const nextDescription = value.description ?? existing.description;
      const nextAmount = value.amount ?? Number(existing.amount);
      const nextCurrency = value.currency ?? existing.currency;
      const nextExpenseDate = value.expenseDate ?? formatDate(existing.expense_date);

      const rate = await resolveRateToGbp(nextCurrency, nextExpenseDate);
      if (rate === null) {
        res.status(400).json({ error: 'Нет курса валюты на дату расхода' });
        return;
      }
      const amountGbp = computeAmountGbp(nextAmount, rate);

      let receiptPath = existing.receipt_path;
      let receiptMime = existing.receipt_mime;
      const oldReceiptPath = existing.receipt_path;

      if (hasFile) {
        receiptPath = path.join(req.file.destination, req.file.filename);
        receiptMime = req.file.mimetype;
      }

      const [expense] = await sql`
        UPDATE expenses
        SET
          description = ${nextDescription},
          amount = ${nextAmount},
          currency = ${nextCurrency},
          expense_date = ${nextExpenseDate},
          exchange_rate = ${rate},
          amount_gbp = ${amountGbp},
          receipt_path = ${receiptPath},
          receipt_mime = ${receiptMime}
        WHERE id = ${existing.id}
        RETURNING *
      `;

      if (hasFile && oldReceiptPath && oldReceiptPath !== receiptPath) {
        try {
          await unlink(oldReceiptPath);
        } catch {
          // ignore missing file
        }
      }

      await sql`
        UPDATE expense_reports
        SET updated_at = now()
        WHERE id = ${report.id}
      `;

      res.json({ expense: toPublicExpense(expense) });
    } catch (err) {
      next(err);
    }
  },
);

expensesRouter.delete(
  '/:reportId/expenses/:expenseId',
  requireRole(ROLES.EMPLOYEE),
  async (req, res, next) => {
    try {
      const report = await findOwnedReport(req.params.reportId, req.session.userId);
      if (!report) {
        res.status(404).json({ error: 'Отчёт не найден' });
        return;
      }

      if (!isEditableStatus(report.status)) {
        res.status(409).json({ error: 'Расходы можно менять только в черновике или при уточнении' });
        return;
      }

      const [expense] = await sql`
        DELETE FROM expenses
        WHERE id = ${req.params.expenseId}
          AND report_id = ${report.id}
        RETURNING receipt_path
      `;

      if (!expense) {
        res.status(404).json({ error: 'Расход не найден' });
        return;
      }

      if (expense.receipt_path) {
        try {
          await unlink(expense.receipt_path);
        } catch {
          // ignore missing file
        }
      }

      await sql`
        UPDATE expense_reports
        SET updated_at = now()
        WHERE id = ${report.id}
      `;

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);

expensesRouter.get('/:reportId/expenses/:expenseId/receipt', async (req, res, next) => {
  try {
    const report = await findAccessibleReport(req.params.reportId, req.session);
    if (!report) {
      res.status(404).json({ error: 'Отчёт не найден' });
      return;
    }

    const [expense] = await sql`
      SELECT receipt_path, receipt_mime
      FROM expenses
      WHERE id = ${req.params.expenseId}
        AND report_id = ${report.id}
    `;

    if (!expense?.receipt_path) {
      res.status(404).json({ error: 'Чек не найден' });
      return;
    }

    res.setHeader('Content-Type', expense.receipt_mime || 'application/octet-stream');
    res.sendFile(path.resolve(expense.receipt_path));
  } catch (err) {
    next(err);
  }
});
