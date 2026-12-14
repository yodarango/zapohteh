-- Zapohteh presence is separate from other applications sharing the users table.
CREATE TABLE user_presence (
    user_id BIGINT NOT NULL PRIMARY KEY,
    last_seen DATETIME NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;