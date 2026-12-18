CREATE TABLE audible_link_jobs (
    id CHAR(32) NOT NULL PRIMARY KEY,
    user_id BIGINT NOT NULL,
    url VARCHAR(4096) NOT NULL,
    title VARCHAR(500) NOT NULL DEFAULT '',
    author VARCHAR(500) NOT NULL DEFAULT '',
    status VARCHAR(32) NOT NULL DEFAULT 'running',
    phase VARCHAR(64) NOT NULL DEFAULT 'queued',
    progress INT NOT NULL DEFAULT 0,
    remaining_seconds BIGINT NULL,
    error TEXT NOT NULL,
    warning TEXT NOT NULL,
    audible_id BIGINT NULL,
    dismissed BOOLEAN NOT NULL DEFAULT FALSE,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    INDEX (user_id, dismissed, created_at),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (audible_id) REFERENCES audibles(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;