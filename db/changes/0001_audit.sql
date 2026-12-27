-- AUDIT TRAIL
-- Every entry carries a mark computed from its own content and the mark of the entry before it.
CREATE TABLE audit_entries (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  happened_at timestamptz NOT NULL,
  account_id bigint,
  person text NOT NULL,
  role text NOT NULL,
  address text,
  action text NOT NULL,
  subject text NOT NULL,
  subject_id bigint,
  summary text NOT NULL,
  changes text,
  previous_mark text NOT NULL,
  mark text NOT NULL
);
CREATE INDEX audit_entries_by_subject ON audit_entries (subject, subject_id);
CREATE INDEX audit_entries_by_time ON audit_entries (happened_at);

-- The mark of the newest entry. Without it, deleting the last entries would go unnoticed.
CREATE TABLE audit_tip (
  single boolean PRIMARY KEY DEFAULT true CHECK (single),
  mark text NOT NULL
);
INSERT INTO audit_tip (mark) VALUES ('start');

CREATE FUNCTION refuse_audit_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Audit entries are never changed or deleted.';
END
$$;
CREATE TRIGGER audit_entries_stay BEFORE UPDATE OR DELETE ON audit_entries
  FOR EACH ROW EXECUTE FUNCTION refuse_audit_change();
CREATE TRIGGER audit_entries_stay_whole BEFORE TRUNCATE ON audit_entries
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_audit_change();
