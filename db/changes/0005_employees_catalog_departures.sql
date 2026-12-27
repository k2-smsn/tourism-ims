-- LEAVE
CREATE TYPE leave_status AS ENUM ('pending', 'approved', 'rejected', 'cancelled');
CREATE TABLE leaves (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id bigint NOT NULL REFERENCES accounts (id),
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  reason text NOT NULL CHECK (length(reason) <= 300),
  status leave_status NOT NULL DEFAULT 'pending',
  answered_by bigint REFERENCES accounts (id),
  answer text CHECK (length(answer) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on >= starts_on),
  CHECK (answered_by IS DISTINCT FROM account_id)
);
CREATE INDEX leaves_by_account ON leaves (account_id, starts_on);

-- SERVICES
CREATE TYPE service_kind AS ENUM ('scheduled', 'any_date', 'on_request');
CREATE TABLE services (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL UNIQUE CHECK (length(name) BETWEEN 1 AND 100),
  kind service_kind NOT NULL,
  place text NOT NULL CHECK (length(place) <= 80),
  scene text NOT NULL,
  summary text NOT NULL CHECK (length(summary) <= 200),
  description text NOT NULL CHECK (length(description) <= 4000),
  days integer NOT NULL CHECK (days BETWEEN 1 AND 60),
  -- The price of one person in centavos. A service on request has none, because every quotation has its own.
  price bigint CHECK (price > 0),
  down_payment_percent integer NOT NULL CHECK (down_payment_percent BETWEEN 10 AND 100),
  documents text[] NOT NULL DEFAULT '{}',
  published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'on_request') = (price IS NULL))
);

-- The work that every trip of a service needs. It is copied into the order of a trip when the trip is confirmed.
CREATE TYPE task_kind AS ENUM ('reservation', 'preparation');
CREATE TABLE service_tasks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  service_id bigint NOT NULL REFERENCES services (id),
  kind task_kind NOT NULL,
  title text NOT NULL CHECK (length(title) <= 120),
  days_before integer NOT NULL CHECK (days_before BETWEEN 0 AND 180)
);
CREATE INDEX service_tasks_by_service ON service_tasks (service_id);

-- DEPARTURES
CREATE TYPE departure_status AS ENUM ('open', 'closed', 'completed', 'cancelled');
CREATE TABLE departures (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  service_id bigint NOT NULL REFERENCES services (id),
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  seats integer NOT NULL CHECK (seats BETWEEN 1 AND 200),
  seats_taken integer NOT NULL DEFAULT 0,
  guide_id bigint REFERENCES accounts (id),
  status departure_status NOT NULL DEFAULT 'open',
  cancel_reason text CHECK (length(cancel_reason) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on >= starts_on),
  CHECK (seats_taken BETWEEN 0 AND seats),
  CHECK ((status = 'cancelled') = (cancel_reason IS NOT NULL))
);
-- A service leaves once a day. A cancelled departure does not count.
CREATE UNIQUE INDEX departures_once_a_day ON departures (service_id, starts_on) WHERE status <> 'cancelled';
CREATE INDEX departures_by_day ON departures (starts_on);
CREATE INDEX departures_by_guide ON departures (guide_id, starts_on);

-- What the guide wrote to everybody on a departure.
CREATE TABLE departure_messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  departure_id bigint NOT NULL REFERENCES departures (id),
  author text NOT NULL,
  text text NOT NULL CHECK (length(text) <= 1000),
  sent_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX departure_messages_by_departure ON departure_messages (departure_id);
