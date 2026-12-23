-- Users can let other signed-in accounts visit their content in read-only mode.
CREATE TABLE profile_sharing (
    user_id BIGINT NOT NULL PRIMARY KEY,
    visibility VARCHAR(16) NOT NULL DEFAULT 'private',
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
-- statement-breakpoint
CREATE TABLE profile_sharing_grants (
    user_id BIGINT NOT NULL,
    viewer_id BIGINT NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (user_id, viewer_id),
    INDEX idx_profile_sharing_viewer (viewer_id, user_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (viewer_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
