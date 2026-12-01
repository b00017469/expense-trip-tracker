import { Router } from 'express';
import Joi from 'joi';
import { sql } from '../../db/client.js';
import { REPORT_STATUSES, ROLES } from '../../shared/index.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { requireRole } from '../middleware/requireRole.js';

const tripBodySchema = Joi.object({
  title: Joi.string().trim().min(1).max(200).required(),
  destination: Joi.string().trim().min(1).max(200).required(),
  startDate: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .required(),
  endDate: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .required(),
}).custom((value, helpers) => {
  if (value.endDate < value.startDate) {
    return helpers.message({ custom: 'Дата окончания не может быть раньше даты начала' });
  }
  return value;
});

const tripPatchSchema = Joi.object({
  title: Joi.string().trim().min(1).max(200),
  destination: Joi.string().trim().min(1).max(200),
  startDate: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/),
  endDate: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/),
})
  .min(1)
  .custom((value, helpers) => {
    if (value.startDate && value.endDate && value.endDate < value.startDate) {
      return helpers.message({ custom: 'Дата окончания не может быть раньше даты начала' });
    }
    return value;
  });

function formatDate(value) {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return String(value).slice(0, 10);
}

function toPublicReport(row) {
  return {
    id: row.report_id ?? row.id,
    status: row.report_status ?? row.status,
    submittedAt: row.submitted_at ?? row.report_submitted_at ?? null,
    updatedAt: row.updated_at ?? row.report_updated_at ?? null,
  };
}

function toPublicTrip(row) {
  return {
    id: row.id,
    title: row.title,
    destination: row.destination,
    startDate: formatDate(row.start_date),
    endDate: formatDate(row.end_date),
    createdAt: row.created_at,
    report: toPublicReport(row),
  };
}

export const tripsRouter = Router();

tripsRouter.use(requireAuth);

tripsRouter.get('/', async (req, res, next) => {
  try {
    const rows = await sql`
      SELECT
        t.id,
        t.title,
        t.destination,
        t.start_date,
        t.end_date,
        t.created_at,
        r.id AS report_id,
        r.status AS report_status,
        r.submitted_at,
        r.updated_at AS report_updated_at
      FROM trips t
      INNER JOIN expense_reports r ON r.trip_id = t.id
      WHERE t.employee_id = ${req.session.userId}
      ORDER BY t.created_at DESC
    `;
    res.json({ trips: rows.map(toPublicTrip) });
  } catch (err) {
    next(err);
  }
});

tripsRouter.post('/', requireRole(ROLES.EMPLOYEE), async (req, res, next) => {
  try {
    const { error, value } = tripBodySchema.validate(req.body, { abortEarly: false });
    if (error) {
      res.status(400).json({
        error: error.details[0]?.message || 'Некорректные данные командировки',
      });
      return;
    }

    const result = await sql.begin(async (tx) => {
      const [trip] = await tx`
        INSERT INTO trips (employee_id, title, destination, start_date, end_date)
        VALUES (
          ${req.session.userId},
          ${value.title},
          ${value.destination},
          ${value.startDate},
          ${value.endDate}
        )
        RETURNING id, title, destination, start_date, end_date, created_at
      `;

      const [report] = await tx`
        INSERT INTO expense_reports (trip_id, status)
        VALUES (${trip.id}, ${REPORT_STATUSES.DRAFT})
        RETURNING id, status, submitted_at, updated_at
      `;

      return { trip, report };
    });

    res.status(201).json({
      trip: {
        ...toPublicTrip({
          ...result.trip,
          report_id: result.report.id,
          report_status: result.report.status,
          submitted_at: result.report.submitted_at,
          report_updated_at: result.report.updated_at,
        }),
      },
    });
  } catch (err) {
    next(err);
  }
});

tripsRouter.get('/:id', async (req, res, next) => {
  try {
    const [row] = await sql`
      SELECT
        t.id,
        t.title,
        t.destination,
        t.start_date,
        t.end_date,
        t.created_at,
        r.id AS report_id,
        r.status AS report_status,
        r.submitted_at,
        r.updated_at AS report_updated_at
      FROM trips t
      INNER JOIN expense_reports r ON r.trip_id = t.id
      WHERE t.id = ${req.params.id}
        AND t.employee_id = ${req.session.userId}
    `;

    if (!row) {
      res.status(404).json({ error: 'Командировка не найдена' });
      return;
    }

    res.json({ trip: toPublicTrip(row) });
  } catch (err) {
    next(err);
  }
});

tripsRouter.patch('/:id', requireRole(ROLES.EMPLOYEE), async (req, res, next) => {
  try {
    const { error, value } = tripPatchSchema.validate(req.body, { abortEarly: false });
    if (error) {
      res.status(400).json({
        error: error.details[0]?.message || 'Некорректные данные командировки',
      });
      return;
    }

    const [existing] = await sql`
      SELECT
        t.id,
        t.title,
        t.destination,
        t.start_date,
        t.end_date,
        r.id AS report_id,
        r.status AS report_status
      FROM trips t
      INNER JOIN expense_reports r ON r.trip_id = t.id
      WHERE t.id = ${req.params.id}
        AND t.employee_id = ${req.session.userId}
    `;

    if (!existing) {
      res.status(404).json({ error: 'Командировка не найдена' });
      return;
    }

    if (
      existing.report_status !== REPORT_STATUSES.DRAFT &&
      existing.report_status !== REPORT_STATUSES.CLARIFICATION_REQUESTED
    ) {
      res.status(409).json({
        error: 'Командировку можно менять только в черновике или при уточнении',
      });
      return;
    }

    const nextTitle = value.title ?? existing.title;
    const nextDestination = value.destination ?? existing.destination;
    const nextStart = value.startDate ?? formatDate(existing.start_date);
    const nextEnd = value.endDate ?? formatDate(existing.end_date);

    if (nextEnd < nextStart) {
      res.status(400).json({ error: 'Дата окончания не может быть раньше даты начала' });
      return;
    }

    const [trip] = await sql`
      UPDATE trips
      SET
        title = ${nextTitle},
        destination = ${nextDestination},
        start_date = ${nextStart},
        end_date = ${nextEnd}
      WHERE id = ${existing.id}
      RETURNING id, title, destination, start_date, end_date, created_at
    `;

    const [report] = await sql`
      SELECT id, status, submitted_at, updated_at
      FROM expense_reports
      WHERE id = ${existing.report_id}
    `;

    res.json({
      trip: toPublicTrip({
        ...trip,
        report_id: report.id,
        report_status: report.status,
        submitted_at: report.submitted_at,
        report_updated_at: report.updated_at,
      }),
    });
  } catch (err) {
    next(err);
  }
});
