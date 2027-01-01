-- Dedicated Virtual storage. Virtuals keep their parent identity row in `courses`
-- (which notes, highlights, chat, subjects, reviews, progress, sharing and the
-- Garden graph already reference), while their content is modelled here as pages
-- and chapters. One page maps 1:1 to a PDF page for PDF imports; web imports use
-- synthetic pages derived from their section boundaries.
CREATE TABLE virtuals (
    course_id BIGINT NOT NULL PRIMARY KEY,
    source VARCHAR(10) NOT NULL,
    material_type VARCHAR(10) NULL,
    author VARCHAR(500) NOT NULL DEFAULT '',
    text_cleaned BOOLEAN NOT NULL DEFAULT FALSE,
    pdf_page_count INT NULL,
    page_count INT NOT NULL DEFAULT 0,
    revision VARCHAR(128) NOT NULL DEFAULT '',
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
-- statement-breakpoint
CREATE TABLE virtual_pages (
    course_id BIGINT NOT NULL,
    page_number INT NOT NULL,
    content LONGTEXT NOT NULL,
    word_count INT NOT NULL DEFAULT 0,
    char_count INT NOT NULL DEFAULT 0,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    PRIMARY KEY (course_id, page_number),
    FOREIGN KEY (course_id) REFERENCES virtuals(course_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
-- statement-breakpoint
CREATE TABLE virtual_chapters (
    course_id BIGINT NOT NULL,
    chapter_index INT NOT NULL,
    title LONGTEXT NOT NULL,
    start_page INT NOT NULL,
    end_page INT NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    PRIMARY KEY (course_id, chapter_index),
    FOREIGN KEY (course_id) REFERENCES virtuals(course_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
-- statement-breakpoint
INSERT INTO virtuals (course_id, source, material_type, author, text_cleaned)
SELECT id, source, material_type, author, text_cleaned
FROM courses
WHERE source IN ('doc', 'web');
