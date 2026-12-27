CREATE TYPE account_status AS ENUM ('invited', 'active', 'inactive');
CREATE TYPE link_purpose AS ENUM ('sign_up', 'choose_password');

-- An invited account has no password yet. An active one always has one.
CREATE TABLE accounts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL UNIQUE CHECK (email = lower(email) AND length(email) <= 150),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  role text NOT NULL CHECK (role IN ('administrator', 'manager', 'travel_staff', 'accounting', 'tour_guide', 'customer')),
  status account_status NOT NULL,
  password_hash text,
  last_sign_in_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'active' OR password_hash IS NOT NULL),
  CHECK (status <> 'invited' OR password_hash IS NULL)
);

-- Only the hash of a session code is stored, so a copy of this table cannot be used to sign in.
CREATE TABLE sessions (
  code_hash text PRIMARY KEY,
  account_id bigint NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_by_account ON sessions (account_id);

-- Links sent by email. Each works once. A link for signing up belongs to no account, because the account is made only
-- after the email address is proven.
CREATE TABLE account_links (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code_hash text NOT NULL UNIQUE,
  purpose link_purpose NOT NULL,
  email text NOT NULL,
  account_id bigint REFERENCES accounts (id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((purpose = 'sign_up') = (account_id IS NULL))
);
CREATE INDEX account_links_by_email ON account_links (email, purpose);

-- Recent attempts, for the limits on guessing and on sending emails. The email address is stored as a hash, because
-- people sometimes type a password into the wrong field.
CREATE TABLE attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('password', 'link')),
  email_hash text NOT NULL,
  address text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX attempts_by_email ON attempts (kind, email_hash, created_at);
CREATE INDEX attempts_by_address ON attempts (kind, address, created_at);
