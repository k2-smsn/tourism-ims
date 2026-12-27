-- INVOICES
-- Every amount is in centavos.
CREATE TYPE invoice_status AS ENUM ('open', 'cancelled');
CREATE TABLE invoices (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES customers (id),
  title text NOT NULL CHECK (length(title) <= 200),
  status invoice_status NOT NULL DEFAULT 'open',
  down_payment bigint NOT NULL CHECK (down_payment >= 0),
  first_due_on date NOT NULL,
  balance_due_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invoices_by_customer ON invoices (customer_id);

-- What the total is made of. A discount or a cancelled part is a negative amount, so nothing is ever overwritten.
CREATE TABLE invoice_lines (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  invoice_id bigint NOT NULL REFERENCES invoices (id),
  label text NOT NULL CHECK (length(label) <= 200),
  amount bigint NOT NULL CHECK (amount <> 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invoice_lines_by_invoice ON invoice_lines (invoice_id);

-- Money from any source. The source and its reference name one payment, so the same payment never counts twice.
CREATE TYPE payment_status AS ENUM ('waiting', 'settled', 'dropped');
CREATE TABLE payments (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  invoice_id bigint NOT NULL REFERENCES invoices (id),
  amount bigint NOT NULL CHECK (amount > 0),
  source text NOT NULL,
  reference text NOT NULL,
  status payment_status NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz,
  UNIQUE (source, reference),
  CHECK ((status = 'settled') = (settled_at IS NOT NULL))
);
CREATE INDEX payments_by_invoice ON payments (invoice_id);

CREATE TYPE refund_status AS ENUM ('pending', 'released', 'replaced');
CREATE TABLE refunds (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  invoice_id bigint NOT NULL REFERENCES invoices (id),
  amount bigint NOT NULL CHECK (amount > 0),
  reason text NOT NULL,
  status refund_status NOT NULL DEFAULT 'pending',
  reference text CHECK (length(reference) <= 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  released_at timestamptz,
  CHECK ((status = 'released') = (reference IS NOT NULL AND released_at IS NOT NULL))
);
CREATE UNIQUE INDEX refunds_one_pending ON refunds (invoice_id) WHERE status = 'pending';
CREATE INDEX refunds_by_invoice ON refunds (invoice_id);

-- PAYMENT PROOFS
CREATE TYPE proof_status AS ENUM ('pending', 'verified', 'rejected');
CREATE TABLE payment_proofs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  invoice_id bigint NOT NULL REFERENCES invoices (id),
  customer_id bigint NOT NULL REFERENCES customers (id),
  amount bigint NOT NULL CHECK (amount >= 100),
  reference text NOT NULL CHECK (length(reference) <= 60),
  file_key text NOT NULL,
  status proof_status NOT NULL DEFAULT 'pending',
  sent_by text NOT NULL,
  checked_by text,
  reason text CHECK (length(reason) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'rejected') = (reason IS NOT NULL))
);
CREATE INDEX payment_proofs_by_invoice ON payment_proofs (invoice_id);
CREATE UNIQUE INDEX payment_proofs_once ON payment_proofs (customer_id, lower(reference)) WHERE status <> 'rejected';

-- BOOKINGS
CREATE TYPE booking_status AS ENUM ('pending', 'confirmed', 'completed', 'cancelled');
CREATE TABLE bookings (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES customers (id),
  service_id bigint NOT NULL REFERENCES services (id),
  departure_id bigint REFERENCES departures (id),
  invoice_id bigint NOT NULL UNIQUE REFERENCES invoices (id),
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  people integer NOT NULL CHECK (people BETWEEN 1 AND 100),
  status booking_status NOT NULL DEFAULT 'pending',
  -- Until when the seats are kept without a payment.
  held_until timestamptz NOT NULL,
  -- The first day before the trip was moved.
  moved_from date,
  note text CHECK (length(note) <= 1000),
  cancel_reason text CHECK (length(cancel_reason) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on >= starts_on),
  CHECK ((status = 'cancelled') = (cancel_reason IS NOT NULL))
);
CREATE INDEX bookings_by_customer ON bookings (customer_id);
CREATE INDEX bookings_by_day ON bookings (starts_on);
CREATE INDEX bookings_by_departure ON bookings (departure_id);

CREATE TYPE request_kind AS ENUM ('move', 'cancel');
CREATE TYPE request_status AS ENUM ('pending', 'approved', 'rejected');
CREATE TABLE change_requests (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id bigint NOT NULL REFERENCES bookings (id),
  kind request_kind NOT NULL,
  starts_on date,
  departure_id bigint REFERENCES departures (id),
  reason text NOT NULL CHECK (length(reason) <= 300),
  status request_status NOT NULL DEFAULT 'pending',
  answer text CHECK (length(answer) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'move') = (starts_on IS NOT NULL))
);
CREATE UNIQUE INDEX change_requests_one_pending ON change_requests (booking_id) WHERE status = 'pending';
