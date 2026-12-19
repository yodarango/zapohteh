-- The existing unique index rejects case-insensitive duplicates during this change.
-- Resolve any conflicting usernames before running this migration.
ALTER TABLE users MODIFY COLUMN username VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_ci NOT NULL;