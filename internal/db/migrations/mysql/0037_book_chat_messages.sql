CREATE TABLE book_chat_messages (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    book_id BIGINT NOT NULL,
    conversation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT NULL,
    role VARCHAR(20) NOT NULL,
    content LONGTEXT NOT NULL,
    total_tokens BIGINT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    INDEX idx_book_chat_conversation (user_id, book_id, conversation_id, id),
    FOREIGN KEY (user_id, book_id) REFERENCES books(user_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;