CREATE TABLE garden_neurons (
    id BIGINT NOT NULL AUTO_INCREMENT,
    user_id BIGINT NOT NULL,
    app VARCHAR(48) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    source_type VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    source_key VARBINARY(512) NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    deleted_at DATETIME(6) NULL,
    PRIMARY KEY (id),
    UNIQUE KEY garden_source (user_id, app, source_type, source_key),
    UNIQUE KEY garden_owner_id (user_id, id),
    CONSTRAINT garden_owner_fk FOREIGN KEY (user_id)
        REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
-- statement-breakpoint
CREATE TABLE garden_synapses (
    user_id BIGINT NOT NULL,
    source_id BIGINT NOT NULL,
    source_field VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    target_id BIGINT NOT NULL,
    target_part VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (user_id, source_id, source_field, target_id, target_part),
    KEY garden_incoming (user_id, target_id, source_id),
    CONSTRAINT garden_from_fk FOREIGN KEY (user_id, source_id)
        REFERENCES garden_neurons(user_id, id) ON DELETE CASCADE,
    CONSTRAINT garden_to_fk FOREIGN KEY (user_id, target_id)
        REFERENCES garden_neurons(user_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;