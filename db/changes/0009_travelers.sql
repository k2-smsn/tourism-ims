-- TRAVELERS
CREATE TABLE travelers (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id bigint NOT NULL REFERENCES bookings (id),
  name text NOT NULL CHECK (length(name) <= 80),
  birthdate date NOT NULL,
  passport_number text CHECK (length(passport_number) <= 12),
  passport_expires_on date,
  needs text CHECK (length(needs) <= 500),
  emergency_contact text NOT NULL CHECK (length(emergency_contact) <= 150),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((passport_number IS NULL) = (passport_expires_on IS NULL))
);
CREATE INDEX travelers_by_booking ON travelers (booking_id);

-- Only the newest file of each kind is kept.
CREATE TYPE document_status AS ENUM ('pending', 'verified', 'rejected');
CREATE TABLE traveler_documents (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  traveler_id bigint NOT NULL REFERENCES travelers (id),
  kind text NOT NULL CHECK (kind IN ('id', 'passport', 'visa')),
  file_key text NOT NULL UNIQUE,
  status document_status NOT NULL DEFAULT 'pending',
  reason text CHECK (length(reason) <= 300),
  sent_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (traveler_id, kind),
  CHECK ((status = 'rejected') = (reason IS NOT NULL))
);
