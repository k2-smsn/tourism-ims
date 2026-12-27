-- NOTIFICATIONS
-- A message is for one person. Somebody without an account gets it only by email.
CREATE TYPE mail_status AS ENUM ('none', 'waiting', 'sent', 'failed');
CREATE TABLE notifications (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id bigint REFERENCES accounts (id),
  email text CHECK (length(email) <= 150),
  title text NOT NULL CHECK (length(title) <= 200),
  text text NOT NULL CHECK (length(text) <= 2000),
  -- The page inside the app that the message is about.
  path text CHECK (path ~ '^/[a-z]'),
  -- Names an occasion, so a person never gets the same reminder twice.
  occasion text,
  read_at timestamptz,
  mail_status mail_status NOT NULL DEFAULT 'none',
  mail_tries integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (account_id IS NOT NULL OR email IS NOT NULL),
  CHECK (mail_status = 'none' OR email IS NOT NULL)
);
CREATE UNIQUE INDEX notifications_once ON notifications (occasion, coalesce(account_id, 0), coalesce(email, '')) WHERE occasion IS NOT NULL;
CREATE INDEX notifications_by_account ON notifications (account_id, id DESC);
CREATE INDEX notifications_unread ON notifications (account_id) WHERE read_at IS NULL;
CREATE INDEX notifications_to_mail ON notifications (id) WHERE mail_status = 'waiting';
