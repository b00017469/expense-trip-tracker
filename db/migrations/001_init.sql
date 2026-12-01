CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('employee', 'accountant')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE trips (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  destination TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);

CREATE TABLE expense_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL UNIQUE REFERENCES trips (id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (
    status IN ('draft', 'submitted', 'clarification_requested', 'approved')
  ),
  submitted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE report_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID NOT NULL REFERENCES expense_reports (id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID NOT NULL REFERENCES expense_reports (id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL CHECK (currency IN ('GBP', 'USD', 'EUR', 'BYN')),
  expense_date DATE NOT NULL,
  exchange_rate NUMERIC(18, 8) NOT NULL CHECK (exchange_rate > 0),
  amount_gbp NUMERIC(12, 2) NOT NULL CHECK (amount_gbp > 0),
  receipt_path TEXT,
  receipt_mime TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE exchange_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  currency TEXT NOT NULL CHECK (currency IN ('GBP', 'USD', 'EUR', 'BYN')),
  rate_to_gbp NUMERIC(18, 8) NOT NULL CHECK (rate_to_gbp > 0),
  effective_date DATE NOT NULL,
  UNIQUE (currency, effective_date)
);

CREATE INDEX idx_trips_employee_id ON trips (employee_id);
CREATE INDEX idx_report_comments_report_id ON report_comments (report_id);
CREATE INDEX idx_expenses_report_id ON expenses (report_id);
CREATE INDEX idx_exchange_rates_currency_date ON exchange_rates (currency, effective_date DESC);
