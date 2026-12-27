-- SETTINGS
-- Only values that were changed. The code has the list of settings and their first values.
CREATE TABLE settings (
  key text PRIMARY KEY,
  value text NOT NULL
);

-- CUSTOMERS
-- A customer without an account is somebody who came to the office or called. The account is added when they sign up
-- with the same email.
CREATE TABLE customers (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id bigint UNIQUE REFERENCES accounts (id),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  email text UNIQUE CHECK (email = lower(email) AND length(email) <= 150),
  phone text CHECK (length(phone) <= 20),
  address text CHECK (length(address) <= 200),
  note text CHECK (length(note) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (account_id IS NULL OR email IS NOT NULL),
  CHECK (email IS NOT NULL OR phone IS NOT NULL)
);
CREATE INDEX customers_by_name ON customers (lower(name));
