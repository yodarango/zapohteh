CREATE TABLE authors (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    name VARCHAR(500) COLLATE utf8mb4_0900_as_ci NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    UNIQUE KEY author_name (user_id, name),
    UNIQUE KEY author_owner_id (user_id, id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
-- statement-breakpoint
ALTER TABLE books ADD COLUMN author_id BIGINT NULL, ADD CONSTRAINT book_author_fk FOREIGN KEY (user_id, author_id) REFERENCES authors(user_id, id);
-- statement-breakpoint
ALTER TABLE audibles ADD COLUMN author_id BIGINT NULL, ADD CONSTRAINT audible_author_fk FOREIGN KEY (user_id, author_id) REFERENCES authors(user_id, id);
-- statement-breakpoint
ALTER TABLE courses ADD COLUMN author_id BIGINT NULL, ADD CONSTRAINT virtual_author_fk FOREIGN KEY (user_id, author_id) REFERENCES authors(user_id, id);
-- statement-breakpoint
INSERT INTO authors(user_id, name)
SELECT user_id, TRIM(author) FROM books WHERE TRIM(author) <> ''
UNION ALL SELECT user_id, TRIM(author) FROM audibles WHERE TRIM(author) <> ''
UNION ALL SELECT user_id, TRIM(author) FROM courses WHERE source IN ('doc','web') AND TRIM(author) <> ''
ON DUPLICATE KEY UPDATE name=authors.name;
-- statement-breakpoint
UPDATE books b JOIN authors a ON a.user_id=b.user_id AND a.name=TRIM(b.author) COLLATE utf8mb4_0900_as_ci SET b.author_id=a.id WHERE TRIM(b.author) <> '';
-- statement-breakpoint
UPDATE audibles b JOIN authors a ON a.user_id=b.user_id AND a.name=TRIM(b.author) COLLATE utf8mb4_0900_as_ci SET b.author_id=a.id WHERE TRIM(b.author) <> '';
-- statement-breakpoint
UPDATE courses b JOIN authors a ON a.user_id=b.user_id AND a.name=TRIM(b.author) COLLATE utf8mb4_0900_as_ci SET b.author_id=a.id WHERE b.source IN ('doc','web') AND TRIM(b.author) <> '';
-- statement-breakpoint
CREATE TRIGGER book_author_insert BEFORE INSERT ON books FOR EACH ROW
BEGIN
    SET NEW.author_id = NULL;
    IF TRIM(NEW.author) <> '' THEN
        INSERT INTO authors(user_id,name) VALUES(NEW.user_id,TRIM(NEW.author)) ON DUPLICATE KEY UPDATE name=authors.name;
        SET NEW.author_id = (SELECT id FROM authors WHERE user_id=NEW.user_id AND name=TRIM(NEW.author) COLLATE utf8mb4_0900_as_ci);
    END IF;
END;
-- statement-breakpoint
CREATE TRIGGER book_author_update BEFORE UPDATE ON books FOR EACH ROW
BEGIN
    IF NOT (NEW.author <=> OLD.author) OR NEW.user_id <> OLD.user_id OR NOT (NEW.author_id <=> OLD.author_id) THEN
        SET NEW.author_id = NULL;
        IF TRIM(NEW.author) <> '' THEN
            INSERT INTO authors(user_id,name) VALUES(NEW.user_id,TRIM(NEW.author)) ON DUPLICATE KEY UPDATE name=authors.name;
            SET NEW.author_id = (SELECT id FROM authors WHERE user_id=NEW.user_id AND name=TRIM(NEW.author) COLLATE utf8mb4_0900_as_ci);
        END IF;
    END IF;
END;
-- statement-breakpoint
CREATE TRIGGER audible_author_insert BEFORE INSERT ON audibles FOR EACH ROW
BEGIN
    SET NEW.author_id = NULL;
    IF TRIM(NEW.author) <> '' THEN
        INSERT INTO authors(user_id,name) VALUES(NEW.user_id,TRIM(NEW.author)) ON DUPLICATE KEY UPDATE name=authors.name;
        SET NEW.author_id = (SELECT id FROM authors WHERE user_id=NEW.user_id AND name=TRIM(NEW.author) COLLATE utf8mb4_0900_as_ci);
    END IF;
END;
-- statement-breakpoint
CREATE TRIGGER audible_author_update BEFORE UPDATE ON audibles FOR EACH ROW
BEGIN
    IF NOT (NEW.author <=> OLD.author) OR NEW.user_id <> OLD.user_id OR NOT (NEW.author_id <=> OLD.author_id) THEN
        SET NEW.author_id = NULL;
        IF TRIM(NEW.author) <> '' THEN
            INSERT INTO authors(user_id,name) VALUES(NEW.user_id,TRIM(NEW.author)) ON DUPLICATE KEY UPDATE name=authors.name;
            SET NEW.author_id = (SELECT id FROM authors WHERE user_id=NEW.user_id AND name=TRIM(NEW.author) COLLATE utf8mb4_0900_as_ci);
        END IF;
    END IF;
END;
-- statement-breakpoint
CREATE TRIGGER virtual_author_insert BEFORE INSERT ON courses FOR EACH ROW
BEGIN
    SET NEW.author_id = NULL;
    IF NEW.source IN ('doc','web') AND TRIM(NEW.author) <> '' THEN
        INSERT INTO authors(user_id,name) VALUES(NEW.user_id,TRIM(NEW.author)) ON DUPLICATE KEY UPDATE name=authors.name;
        SET NEW.author_id = (SELECT id FROM authors WHERE user_id=NEW.user_id AND name=TRIM(NEW.author) COLLATE utf8mb4_0900_as_ci);
    END IF;
END;
-- statement-breakpoint
CREATE TRIGGER virtual_author_update BEFORE UPDATE ON courses FOR EACH ROW
BEGIN
    IF NOT (NEW.author <=> OLD.author) OR NEW.user_id <> OLD.user_id OR NEW.source <> OLD.source OR NOT (NEW.author_id <=> OLD.author_id) THEN
        SET NEW.author_id = NULL;
        IF NEW.source IN ('doc','web') AND TRIM(NEW.author) <> '' THEN
            INSERT INTO authors(user_id,name) VALUES(NEW.user_id,TRIM(NEW.author)) ON DUPLICATE KEY UPDATE name=authors.name;
            SET NEW.author_id = (SELECT id FROM authors WHERE user_id=NEW.user_id AND name=TRIM(NEW.author) COLLATE utf8mb4_0900_as_ci);
        END IF;
    END IF;
END;