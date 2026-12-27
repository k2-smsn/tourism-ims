-- ROLE PERMISSIONS
-- The code says which permissions belong to a role. This table can only take one away, so a row added here by mistake
-- never opens a door.
CREATE TABLE withheld_permissions (
  role text NOT NULL,
  permission text NOT NULL,
  PRIMARY KEY (role, permission)
);
