ALTER TABLE subjects DROP INDEX user_id, ADD COLUMN parent_id BIGINT NULL, ADD COLUMN legacy_book_category_id BIGINT NULL, ADD UNIQUE KEY subjects_legacy_category (legacy_book_category_id), ADD UNIQUE KEY subjects_owner_id (user_id, id);
-- statement-breakpoint
ALTER TABLE subjects ADD CONSTRAINT subjects_parent_owner FOREIGN KEY (user_id, parent_id) REFERENCES subjects(user_id, id);
-- statement-breakpoint
UPDATE subjects s JOIN book_categories b ON b.user_id=s.user_id AND b.name=s.name AND b.parent_id IS NULL
SET s.legacy_book_category_id=b.id
WHERE NOT EXISTS (SELECT 1 FROM book_categories other WHERE other.user_id=b.user_id AND other.name=b.name AND other.parent_id IS NULL AND other.id<>b.id);
-- statement-breakpoint
INSERT INTO subjects (user_id, name, description, color, legacy_book_category_id)
SELECT b.user_id, b.name, b.description, b.color, b.id
FROM book_categories b WHERE NOT EXISTS (SELECT 1 FROM subjects s WHERE s.legacy_book_category_id=b.id);
-- statement-breakpoint
UPDATE subjects s JOIN book_categories b ON b.id=s.legacy_book_category_id JOIN subjects p ON p.legacy_book_category_id=b.parent_id SET s.parent_id=p.id WHERE b.parent_id IS NOT NULL;
-- statement-breakpoint
CREATE TABLE book_subject_memberships (
    user_id BIGINT NOT NULL,
    book_id BIGINT NOT NULL,
    subject_id BIGINT NOT NULL,
    PRIMARY KEY (book_id, subject_id),
    FOREIGN KEY (user_id, book_id) REFERENCES books(user_id, id) ON DELETE CASCADE,
    FOREIGN KEY (user_id, subject_id) REFERENCES subjects(user_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
-- statement-breakpoint
INSERT INTO book_subject_memberships (user_id, book_id, subject_id)
SELECT m.user_id, m.book_id, s.id FROM book_category_memberships m JOIN subjects s ON s.legacy_book_category_id=m.category_id AND s.user_id=m.user_id;
-- statement-breakpoint
CREATE TABLE asset_read_status (
    user_id BIGINT NOT NULL,
    book_id BIGINT NULL,
    course_id BIGINT NULL,
    completed_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    UNIQUE KEY read_book (user_id, book_id),
    UNIQUE KEY read_course (user_id, course_id),
    CONSTRAINT read_single_asset CHECK ((book_id IS NULL) <> (course_id IS NULL)),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
-- statement-breakpoint
INSERT INTO asset_read_status (user_id, course_id, completed_at) SELECT user_id, course_id, completed_at FROM lesson_completions;