ALTER TABLE books ADD COLUMN started_at DATETIME(6) NULL;
-- statement-breakpoint
ALTER TABLE reading_progress ADD COLUMN started_at DATETIME(6) NULL;
-- statement-breakpoint
ALTER TABLE audible_progress ADD COLUMN started_at DATETIME(6) NULL;
-- statement-breakpoint
CREATE TABLE virtual_start_dates (
    user_id BIGINT NOT NULL,
    course_id BIGINT NOT NULL,
    started_at DATETIME(6) NULL,
    PRIMARY KEY (user_id, course_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
-- statement-breakpoint
INSERT INTO virtual_start_dates (user_id, course_id, started_at)
SELECT user_id, course_id, NULL FROM virtual_checkpoints;