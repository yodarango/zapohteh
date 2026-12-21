ALTER TABLE book_lists
    ADD COLUMN color CHAR(7) NOT NULL DEFAULT '#2f6bff';
-- statement-breakpoint
ALTER TABLE book_shelves
    ADD COLUMN color CHAR(7) NOT NULL DEFAULT '#2f6bff';
