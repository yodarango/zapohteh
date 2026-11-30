CREATE TABLE lesson_files (
    id CHAR(32) NOT NULL PRIMARY KEY,
    course_id BIGINT NOT NULL,
    uploaded_by BIGINT NOT NULL,
    name VARCHAR(255) NOT NULL,
    extension VARCHAR(10) NOT NULL,
    size_bytes BIGINT NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    INDEX lesson_files_course (course_id, created_at),
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
    FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;