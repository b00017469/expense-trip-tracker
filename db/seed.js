import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import argon2 from 'argon2';
import { CURRENCIES, REPORT_STATUSES, ROLES } from '../shared/index.js';
import { closeDb, sql } from './client.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.join(__dirname, 'fixtures', 'receipts');
const uploadDir = process.env.UPLOAD_DIR || 'uploads';
const seedPassword = process.env.SEED_PASSWORD;
const rateDate = '2025-11-01';

async function seed() {
  if (!seedPassword) {
    throw new Error('SEED_PASSWORD is required');
  }

  await mkdir(uploadDir, { recursive: true });

  const hotelReceiptName = 'receipt-hotel.png';
  const taxiReceiptName = 'receipt-taxi.pdf';
  const hotelDest = path.join(uploadDir, hotelReceiptName);
  const taxiDest = path.join(uploadDir, taxiReceiptName);

  await copyFile(path.join(fixturesDir, hotelReceiptName), hotelDest);
  await copyFile(path.join(fixturesDir, taxiReceiptName), taxiDest);

  const passwordHash = await argon2.hash(seedPassword);

  const [employee] = await sql`
    INSERT INTO users (email, password_hash, full_name, role)
    VALUES (
      ${'employee@example.com'},
      ${passwordHash},
      ${'Anna Employee'},
      ${ROLES.EMPLOYEE}
    )
    ON CONFLICT (email) DO UPDATE
      SET password_hash = EXCLUDED.password_hash,
          full_name = EXCLUDED.full_name,
          role = EXCLUDED.role
    RETURNING id, email
  `;

  const [accountant] = await sql`
    INSERT INTO users (email, password_hash, full_name, role)
    VALUES (
      ${'accountant@example.com'},
      ${passwordHash},
      ${'Boris Accountant'},
      ${ROLES.ACCOUNTANT}
    )
    ON CONFLICT (email) DO UPDATE
      SET password_hash = EXCLUDED.password_hash,
          full_name = EXCLUDED.full_name,
          role = EXCLUDED.role
    RETURNING id, email
  `;

  const rates = [
    { currency: CURRENCIES.GBP, rate: '1' },
    { currency: CURRENCIES.USD, rate: '0.78' },
    { currency: CURRENCIES.EUR, rate: '0.86' },
    { currency: CURRENCIES.BYN, rate: '0.24' },
  ];

  for (const rate of rates) {
    await sql`
      INSERT INTO exchange_rates (currency, rate_to_gbp, effective_date)
      VALUES (${rate.currency}, ${rate.rate}, ${rateDate})
      ON CONFLICT (currency, effective_date) DO UPDATE
        SET rate_to_gbp = EXCLUDED.rate_to_gbp
    `;
  }

  await sql`
    DELETE FROM trips
    WHERE employee_id = ${employee.id}
      AND title = ${'London client meetings'}
  `;

  const [trip] = await sql`
    INSERT INTO trips (employee_id, title, destination, start_date, end_date)
    VALUES (
      ${employee.id},
      ${'London client meetings'},
      ${'London'},
      ${'2025-11-10'},
      ${'2025-11-14'}
    )
    RETURNING id
  `;

  const [report] = await sql`
    INSERT INTO expense_reports (trip_id, status, submitted_at, updated_at)
    VALUES (
      ${trip.id},
      ${REPORT_STATUSES.SUBMITTED},
      ${'2025-11-15T10:00:00Z'},
      ${'2025-11-15T10:00:00Z'}
    )
    RETURNING id
  `;

  await sql`
    INSERT INTO expenses (
      report_id, description, amount, currency, expense_date,
      exchange_rate, amount_gbp, receipt_path, receipt_mime
    ) VALUES
      (
        ${report.id},
        ${'Hotel stay'},
        ${240},
        ${CURRENCIES.GBP},
        ${'2025-11-11'},
        ${1},
        ${240},
        ${hotelDest},
        ${'image/png'}
      ),
      (
        ${report.id},
        ${'Airport taxi'},
        ${50},
        ${CURRENCIES.EUR},
        ${'2025-11-10'},
        ${0.86},
        ${43},
        ${taxiDest},
        ${'application/pdf'}
      )
  `;

  await sql`
    INSERT INTO report_comments (report_id, author_id, body)
    VALUES (
      ${report.id},
      ${accountant.id},
      ${'Проверьте, пожалуйста, сумму такси — выглядит завышенной.'}
    )
  `;

  console.log('seed complete');
  console.log(`users: ${employee.email}, ${accountant.email}`);
}

try {
  await seed();
} finally {
  await closeDb();
}
