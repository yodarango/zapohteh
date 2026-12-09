ALTER TABLE book_excerpts
    ADD COLUMN highlight_id BIGINT NULL,
    ADD COLUMN comment_text LONGTEXT NOT NULL DEFAULT (''),
    ADD CONSTRAINT fk_book_excerpt_highlight FOREIGN KEY (highlight_id) REFERENCES highlights(id) ON DELETE SET NULL;