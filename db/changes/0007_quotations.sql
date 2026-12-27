-- QUOTATIONS
-- An offer that ran out is recognised by its last moment, so no job has to change it.
CREATE TYPE quotation_status AS ENUM ('requested', 'sent', 'accepted', 'declined');
CREATE TABLE quotations (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES customers (id),
  service_id bigint NOT NULL REFERENCES services (id),
  starts_on date NOT NULL,
  ends_on date NOT NULL CHECK (ends_on >= starts_on),
  people integer NOT NULL CHECK (people BETWEEN 1 AND 100),
  wishes text NOT NULL CHECK (length(wishes) <= 2000),
  status quotation_status NOT NULL DEFAULT 'requested',
  plan text CHECK (length(plan) <= 4000),
  amount bigint CHECK (amount > 0),
  valid_until timestamptz,
  booking_id bigint UNIQUE REFERENCES bookings (id),
  decline_reason text CHECK (length(decline_reason) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status NOT IN ('sent', 'accepted') OR (plan IS NOT NULL AND amount IS NOT NULL AND valid_until IS NOT NULL)),
  CHECK ((status = 'accepted') = (booking_id IS NOT NULL))
);
CREATE INDEX quotations_by_customer ON quotations (customer_id);
