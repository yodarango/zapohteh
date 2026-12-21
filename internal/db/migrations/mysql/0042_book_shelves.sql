CREATE TABLE book_shelves (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    name VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    icon VARCHAR(64) NOT NULL,
    UNIQUE (user_id, id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
-- statement-breakpoint
CREATE TABLE book_shelf_sections (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    shelf_id BIGINT NOT NULL,
    name VARCHAR(255) NOT NULL,
    position INT NOT NULL DEFAULT 0,
    UNIQUE (user_id, id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id, shelf_id) REFERENCES book_shelves(user_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
-- statement-breakpoint
ALTER TABLE books
    ADD COLUMN shelf_id BIGINT NULL,
    ADD COLUMN shelf_section_id BIGINT NULL,
    ADD KEY books_shelf_idx (shelf_id),
    ADD KEY books_shelf_section_idx (shelf_section_id),
    ADD CONSTRAINT books_shelf_fk FOREIGN KEY (shelf_id) REFERENCES book_shelves(id) ON DELETE SET NULL,
    ADD CONSTRAINT books_shelf_section_fk FOREIGN KEY (shelf_section_id) REFERENCES book_shelf_sections(id) ON DELETE SET NULL;
