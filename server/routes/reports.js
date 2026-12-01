import { unlink } from 'node:fs/promises';
import { Router } from 'express';
import Joi from 'joi';
import { sql } from '../../db/client.js';
import { REPORT_STATUSES, ROLES } from '../../shared/index.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { requireRole } from '../middleware/requireRole.js';

const clarificationSchema = Joi.object({
  body: Joi.string().trim().min(1).max(2000).required(),
});

function formatDate(value) {
  if (value == null) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return String(value).slice(0, 10);
}

function toPublicComment(row) {
  return {
    id: row.id,
    body: row.body,
    createdAt: row.created_at,
    author: {
      id: row.author_id,
      fullName: row.author_full_name,
      role: row.author_role,
    },
  };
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

function buildTotals(expenses) {
  const byCurrencyMap = new Map();
  let amountGbp = 0;

  for (const expense of expenses) {
    amountGbp += Number(expense.amount_gbp);
    const current = byCurrencyMap.get(expense.currency) ?? 0;
    byCurrencyMap.set(expense.currency, current + Number(expense.amount));
  }

  return {
    amountGbp: Math.round(amountGbp * 100) / 100,
    byCurrency: [...byCurrencyMap.entries()].map(([currency, amount]) => ({
      currency,
      amount: Math.round(amount * 100) / 100,
    })),
  };
}

async function loadReportAccess(reportId, session) {
  const [row] = await sql`
    SELECT
      r.id,
      r.status,
      r.submitted_at,
      r.updated_at,
      r.trip_id,
      t.employee_id,
      t.title AS trip_title,
      t.destination AS trip_destination,
      t.start_date AS trip_start_date,
      t.end_date AS trip_end_date,
      u.full_name AS employee_full_name,
      u.email AS employee_email
    FROM expense_reports r
    INNER JOIN trips t ON t.id = r.trip_id
    INNER JOIN users u ON u.id = t.employee_id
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

async function loadComments(reportId) {
  return sql`
    SELECT
      c.id,
      c.body,
      c.created_at,
      c.author_id,
      u.full_name AS author_full_name,
      u.role AS author_role
    FROM report_comments c
    INNER JOIN users u ON u.id = c.author_id
    WHERE c.report_id = ${reportId}
    ORDER BY c.created_at ASC
  `;
}

export const reportsRouter = Router();

reportsRouter.use(requireAuth);

reportsRouter.get('/', async (req, res, next) => {
  try {
    const rows =
      req.session.role === ROLES.ACCOUNTANT
        ? await sql`
            SELECT
              r.id,
              r.status,
              r.submitted_at,
              r.updated_at,
              t.id AS trip_id,
              t.title AS trip_title,
              t.destination AS trip_destination,
              u.full_name AS employee_full_name
            FROM expense_reports r
            INNER JOIN trips t ON t.id = r.trip_id
            INNER JOIN users u ON u.id = t.employee_id
            WHERE r.status = ANY(${[
              REPORT_STATUSES.SUBMITTED,
              REPORT_STATUSES.CLARIFICATION_REQUESTED,
              REPORT_STATUSES.APPROVED,
            ]})
            ORDER BY r.submitted_at ASC NULLS LAST, r.updated_at DESC
          `
        : await sql`
            SELECT
              r.id,
              r.status,
              r.submitted_at,
              r.updated_at,
              t.id AS trip_id,
              t.title AS trip_title,
              t.destination AS trip_destination,
              u.full_name AS employee_full_name
            FROM expense_reports r
            INNER JOIN trips t ON t.id = r.trip_id
            INNER JOIN users u ON u.id = t.employee_id
            WHERE t.employee_id = ${req.session.userId}
            ORDER BY r.updated_at DESC
          `;

    res.json({
      reports: rows.map((row) => ({
        id: row.id,
        status: row.status,
        submittedAt: row.submitted_at,
        updatedAt: row.updated_at,
        trip: {
          id: row.trip_id,
          title: row.trip_title,
          destination: row.trip_destination,
        },
        employee: {
          fullName: row.employee_full_name,
        },
      })),
    });
  } catch (err) {
    next(err);
  }
});

reportsRouter.get('/:reportId/comments', async (req, res, next) => {
  try {
    const report = await loadReportAccess(req.params.reportId, req.session);
    if (!report) {
      res.status(404).json({ error: 'Отчёт не найден' });
      return;
    }

    const comments = await loadComments(report.id);
    res.json({ comments: comments.map(toPublicComment) });
  } catch (err) {
    next(err);
  }
});

reportsRouter.get('/:reportId', async (req, res, next) => {
  try {
    const report = await loadReportAccess(req.params.reportId, req.session);
    if (!report) {
      res.status(404).json({ error: 'Отчёт не найден' });
      return;
    }

    const expenses = await sql`
      SELECT *
      FROM expenses
      WHERE report_id = ${report.id}
      ORDER BY expense_date ASC, created_at ASC
    `;
    const comments = await loadComments(report.id);

    res.json({
      report: {
        id: report.id,
        status: report.status,
        submittedAt: report.submitted_at,
        updatedAt: report.updated_at,
        trip: {
          id: report.trip_id,
          title: report.trip_title,
          destination: report.trip_destination,
          startDate: formatDate(report.trip_start_date),
          endDate: formatDate(report.trip_end_date),
        },
        employee: {
          id: report.employee_id,
          fullName: report.employee_full_name,
          email: report.employee_email,
        },
        expenses: expenses.map(toPublicExpense),
        comments: comments.map(toPublicComment),
        totals: buildTotals(expenses),
      },
    });
  } catch (err) {
    next(err);
  }
});

reportsRouter.post('/:reportId/submit', requireRole(ROLES.EMPLOYEE), async (req, res, next) => {
  try {
    const report = await loadReportAccess(req.params.reportId, req.session);
    if (!report || report.employee_id !== req.session.userId) {
      res.status(404).json({ error: 'Отчёт не найден' });
      return;
    }

    const allowed = [
      REPORT_STATUSES.DRAFT,
      REPORT_STATUSES.CLARIFICATION_REQUESTED,
    ];
    if (!allowed.includes(report.status)) {
      res.status(409).json({ error: 'Отчёт нельзя отправить из текущего статуса' });
      return;
    }

    const [{ count }] = await sql`
      SELECT count(*)::int AS count
      FROM expenses
      WHERE report_id = ${report.id}
    `;
    if (count < 1) {
      res.status(400).json({ error: 'Добавьте хотя бы один расход перед отправкой' });
      return;
    }

    const [updated] = await sql`
      UPDATE expense_reports
      SET
        status = ${REPORT_STATUSES.SUBMITTED},
        submitted_at = now(),
        updated_at = now()
      WHERE id = ${report.id}
      RETURNING id, status, submitted_at, updated_at
    `;

    res.json({ report: updated });
  } catch (err) {
    next(err);
  }
});

reportsRouter.delete('/:reportId', requireRole(ROLES.EMPLOYEE), async (req, res, next) => {
  try {
    const report = await loadReportAccess(req.params.reportId, req.session);
    if (!report || report.employee_id !== req.session.userId) {
      res.status(404).json({ error: 'Отчёт не найден' });
      return;
    }

    if (report.status !== REPORT_STATUSES.DRAFT) {
      res.status(409).json({ error: 'Удалить можно только черновик' });
      return;
    }

    const receipts = await sql`
      SELECT receipt_path
      FROM expenses
      WHERE report_id = ${report.id}
        AND receipt_path IS NOT NULL
    `;

    await sql`
      DELETE FROM trips
      WHERE id = ${report.trip_id}
    `;

    for (const row of receipts) {
      try {
        await unlink(row.receipt_path);
      } catch {
        // ignore missing file
      }
    }

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

reportsRouter.post(
  '/:reportId/request-clarification',
  requireRole(ROLES.ACCOUNTANT),
  async (req, res, next) => {
    try {
      const { error, value } = clarificationSchema.validate(req.body, { abortEarly: false });
      if (error) {
        res.status(400).json({ error: 'Некорректный текст замечания' });
        return;
      }

      const report = await loadReportAccess(req.params.reportId, req.session);
      if (!report) {
        res.status(404).json({ error: 'Отчёт не найден' });
        return;
      }

      if (report.status !== REPORT_STATUSES.SUBMITTED) {
        res.status(409).json({
          error: 'Уточнение можно запросить только для отчёта на проверке',
        });
        return;
      }

      const result = await sql.begin(async (tx) => {
        const [comment] = await tx`
          INSERT INTO report_comments (report_id, author_id, body)
          VALUES (${report.id}, ${req.session.userId}, ${value.body})
          RETURNING id, body, created_at, author_id
        `;

        const [updated] = await tx`
          UPDATE expense_reports
          SET
            status = ${REPORT_STATUSES.CLARIFICATION_REQUESTED},
            updated_at = now()
          WHERE id = ${report.id}
          RETURNING id, status, submitted_at, updated_at
        `;

        return { comment, updated };
      });

      const [author] = await sql`
        SELECT full_name, role FROM users WHERE id = ${req.session.userId}
      `;

      res.json({
        report: result.updated,
        comment: toPublicComment({
          ...result.comment,
          author_full_name: author.full_name,
          author_role: author.role,
        }),
      });
    } catch (err) {
      next(err);
    }
  },
);

reportsRouter.post('/:reportId/approve', requireRole(ROLES.ACCOUNTANT), async (req, res, next) => {
  try {
    const report = await loadReportAccess(req.params.reportId, req.session);
    if (!report) {
      res.status(404).json({ error: 'Отчёт не найден' });
      return;
    }

    if (report.status !== REPORT_STATUSES.SUBMITTED) {
      res.status(409).json({ error: 'Утвердить можно только отчёт на проверке' });
      return;
    }

    const [updated] = await sql`
      UPDATE expense_reports
      SET
        status = ${REPORT_STATUSES.APPROVED},
        updated_at = now()
      WHERE id = ${report.id}
      RETURNING id, status, submitted_at, updated_at
    `;

    res.json({ report: updated });
  } catch (err) {
    next(err);
  }
});
