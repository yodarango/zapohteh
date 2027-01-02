-- Per-user last-read page for the paged Virtual reader so a refresh resumes
-- where the reader left off instead of jumping back to page one.
CREATE TABLE virtual_reading_positions (
    user_id BIGINT NOT NULL,
    course_id BIGINT NOT NULL,
    page_number INT NOT NULL,
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    PRIMARY KEY (user_id, course_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
