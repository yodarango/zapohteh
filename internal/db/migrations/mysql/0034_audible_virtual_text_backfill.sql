CREATE TABLE audible_virtual_text_backfill (
    id TINYINT NOT NULL PRIMARY KEY,
    completed BOOLEAN NOT NULL DEFAULT FALSE,
    completed_at DATETIME(6) NULL,
    CONSTRAINT audible_virtual_text_backfill_singleton CHECK (id = 1)
) ENGINE=InnoDB;
-- statement-breakpoint
INSERT INTO audible_virtual_text_backfill (id, completed) VALUES (1, FALSE);