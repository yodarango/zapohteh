CREATE TABLE audible_bookmarks (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    audible_id BIGINT NOT NULL,
    audio_key VARCHAR(255) NOT NULL,
    position_seconds DOUBLE NOT NULL CHECK (position_seconds >= 0),
    label LONGTEXT NOT NULL DEFAULT (''),
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    INDEX audible_bookmarks_lookup (user_id, audible_id, audio_key, position_seconds),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (audible_id) REFERENCES audibles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
-- statement-breakpoint
CREATE TABLE audible_progress (
    user_id BIGINT NOT NULL,
    audible_id BIGINT NOT NULL,
    audio_key VARCHAR(255) NOT NULL,
    position_seconds DOUBLE NOT NULL CHECK (position_seconds >= 0),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (user_id, audible_id, audio_key),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (audible_id) REFERENCES audibles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;