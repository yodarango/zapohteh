CREATE TABLE user_content_filters (
    user_id BIGINT NOT NULL,
    content_type VARCHAR(32) NOT NULL,
    filters JSON NOT NULL,
    PRIMARY KEY (user_id, content_type),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;