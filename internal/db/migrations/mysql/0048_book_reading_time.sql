CREATE TABLE book_reading_sessions (
    user_id BIGINT NOT NULL,
    book_id BIGINT NOT NULL,
    session_id CHAR(36) NOT NULL,
    elapsed_ms BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, book_id, session_id),
    FOREIGN KEY (user_id, book_id) REFERENCES books(user_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;