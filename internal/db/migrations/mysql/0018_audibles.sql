CREATE TABLE audibles (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    title VARCHAR(500) NOT NULL,
    material_type VARCHAR(10) NULL,
    subject_id BIGINT NULL,
    source_virtual_id BIGINT NULL,
    source_audio_key VARCHAR(255) NULL,
    storage_key CHAR(32) NOT NULL,
    media_type VARCHAR(100) NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    CONSTRAINT audible_type CHECK (material_type IN ('book','article','blog')),
    UNIQUE KEY audible_storage (storage_key),
    UNIQUE KEY audible_source_virtual (source_virtual_id),
    UNIQUE KEY audible_owner_id (user_id,id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id, subject_id) REFERENCES subjects(user_id, id),
    FOREIGN KEY (source_virtual_id) REFERENCES courses(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
-- statement-breakpoint
CREATE TABLE audible_narration_exclusions (
    virtual_id BIGINT NOT NULL PRIMARY KEY,
    audio_key VARCHAR(255) NOT NULL,
    FOREIGN KEY (virtual_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
-- statement-breakpoint
ALTER TABLE content_reviews DROP CHECK review_single_target, ADD COLUMN audible_id BIGINT NULL, ADD CONSTRAINT review_single_target CHECK ((book_id IS NOT NULL) + (course_id IS NOT NULL) + (audible_id IS NOT NULL) = 1), ADD UNIQUE KEY review_audible (user_id,audible_id), ADD CONSTRAINT review_audible_fk FOREIGN KEY (audible_id) REFERENCES audibles(id) ON DELETE CASCADE;
-- statement-breakpoint
ALTER TABLE asset_read_status DROP CHECK read_single_asset, ADD COLUMN audible_id BIGINT NULL, ADD CONSTRAINT read_single_asset CHECK ((book_id IS NOT NULL) + (course_id IS NOT NULL) + (audible_id IS NOT NULL) = 1), ADD UNIQUE KEY read_audible (user_id,audible_id), ADD CONSTRAINT read_audible_fk FOREIGN KEY (audible_id) REFERENCES audibles(id) ON DELETE CASCADE;