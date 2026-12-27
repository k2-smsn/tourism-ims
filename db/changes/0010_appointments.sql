-- APPOINTMENTS
CREATE TYPE appointment_status AS ENUM ('pending', 'confirmed', 'completed', 'cancelled');
CREATE TABLE appointments (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES customers (id),
  day date NOT NULL,
  hour integer NOT NULL CHECK (hour BETWEEN 0 AND 23),
  topic text NOT NULL CHECK (length(topic) <= 500),
  status appointment_status NOT NULL DEFAULT 'pending',
  -- The member of staff who receives the customer.
  staff_id bigint REFERENCES accounts (id),
  moved boolean NOT NULL DEFAULT false,
  cancel_reason text CHECK (length(cancel_reason) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status NOT IN ('confirmed', 'completed') OR staff_id IS NOT NULL),
  CHECK (cancel_reason IS NULL OR status = 'cancelled')
);
CREATE INDEX appointments_by_customer ON appointments (customer_id);
CREATE INDEX appointments_by_day ON appointments (day);
-- One person receives one customer at a time, and one customer is in one place at a time.
CREATE UNIQUE INDEX appointments_staff_free ON appointments (staff_id, day, hour) WHERE status = 'confirmed';
CREATE UNIQUE INDEX appointments_customer_free ON appointments (customer_id, day, hour) WHERE status IN ('pending', 'confirmed');
