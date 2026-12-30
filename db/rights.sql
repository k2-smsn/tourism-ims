-- WHAT THE APP MAY DO
-- The app signs in as `islaya_app`, which owns nothing. It reads and writes rows, and cannot change a table. This file
-- runs after the files in `db/changes`, every time, so a new table gets its rights as well.

GRANT USAGE ON SCHEMA public TO islaya_app;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM islaya_app;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO islaya_app;

-- Nobody rewrites the audit trail, also not the app itself.
REVOKE UPDATE ON audit_entries FROM islaya_app;

-- Only what has to disappear can be deleted. Everything else is cancelled, closed or replaced, and stays.
GRANT DELETE ON account_links, attempts, files, service_tasks, sessions, traveler_documents, travelers, withheld_permissions TO islaya_app;

-- The app never changes tables, so it does not need the list of applied files.
REVOKE ALL ON applied_changes FROM islaya_app;
