-- SUPPLIERS
CREATE TYPE supplier_kind AS ENUM ('transport', 'rooms', 'activity', 'food', 'other');
CREATE TABLE suppliers (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL CHECK (length(name) <= 120),
  kind supplier_kind NOT NULL,
  contact text CHECK (length(contact) <= 80),
  phone text CHECK (length(phone) <= 20),
  email text CHECK (length(email) <= 150),
  note text CHECK (length(note) <= 1000),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX suppliers_one_name ON suppliers (lower(name));

-- SERVICE ORDERS
-- Whether an open order waits for somebody or is in progress follows from its person and its tasks.
CREATE TYPE order_status AS ENUM ('open', 'on_hold', 'completed', 'cancelled');
CREATE TABLE service_orders (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id bigint NOT NULL UNIQUE REFERENCES bookings (id),
  assigned_to bigint REFERENCES accounts (id),
  status order_status NOT NULL DEFAULT 'open',
  hold_reason text CHECK (length(hold_reason) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'on_hold') = (hold_reason IS NOT NULL))
);
CREATE INDEX service_orders_by_person ON service_orders (assigned_to);

CREATE TYPE task_status AS ENUM ('to_do', 'done', 'skipped');
CREATE TABLE order_tasks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id bigint NOT NULL REFERENCES service_orders (id),
  kind task_kind NOT NULL,
  title text NOT NULL CHECK (length(title) <= 120),
  due_on date NOT NULL,
  status task_status NOT NULL DEFAULT 'to_do',
  supplier_id bigint REFERENCES suppliers (id),
  reference text CHECK (length(reference) <= 100),
  skip_reason text CHECK (length(skip_reason) <= 300),
  CHECK ((status = 'done' AND kind = 'reservation') = (supplier_id IS NOT NULL)),
  CHECK ((supplier_id IS NULL) = (reference IS NULL)),
  CHECK ((status = 'skipped') = (skip_reason IS NOT NULL))
);
CREATE INDEX order_tasks_by_order ON order_tasks (order_id);
