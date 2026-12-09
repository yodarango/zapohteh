CREATE TABLE course_documents (
    course_id BIGINT NOT NULL PRIMARY KEY,
    bibliography LONGTEXT,
    cleaned_content LONGTEXT,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
-- statement-breakpoint
CREATE TABLE course_chapters (
    course_id BIGINT NOT NULL,
    chapter_index INT NOT NULL,
    title LONGTEXT NOT NULL,
    content LONGTEXT,
    sources LONGTEXT,
    imported BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (course_id, chapter_index),
    FOREIGN KEY (course_id) REFERENCES course_documents(course_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;