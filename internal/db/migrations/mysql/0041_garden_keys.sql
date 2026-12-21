CREATE TABLE garden_synapse_keys (
    id BIGINT NOT NULL AUTO_INCREMENT,
    label VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    previous_labels TEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    PRIMARY KEY (id),
    UNIQUE KEY garden_key_label (label)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
-- statement-breakpoint
INSERT INTO garden_synapse_keys (id,label,previous_labels) VALUES
    (1,'whole',''),(2,'body',''),(3,'quote',''),(4,'commentary','');
-- statement-breakpoint
ALTER TABLE garden_synapses ADD COLUMN target_key_id BIGINT NULL;
-- statement-breakpoint
UPDATE garden_synapses SET target_key_id=CASE target_part
    WHEN 'whole' THEN 1 WHEN 'body' THEN 2 WHEN 'quote' THEN 3
    WHEN 'commentary' THEN 4 ELSE NULL END;
-- statement-breakpoint
ALTER TABLE garden_synapses DROP PRIMARY KEY,
    MODIFY target_key_id BIGINT NOT NULL,
    ADD PRIMARY KEY (user_id,source_id,source_field,target_id,target_key_id),
    ADD CONSTRAINT garden_key_fk FOREIGN KEY (target_key_id) REFERENCES garden_synapse_keys(id);
-- statement-breakpoint
ALTER TABLE garden_synapses DROP COLUMN target_part;
-- statement-breakpoint
INSERT INTO garden_neurons(user_id,app,source_type,source_key)
SELECT a.user_id,'zapohteh','author',CAST(a.id AS CHAR) FROM authors a
ON DUPLICATE KEY UPDATE garden_neurons.id=garden_neurons.id;
-- statement-breakpoint
CREATE TRIGGER garden_author_insert AFTER INSERT ON authors FOR EACH ROW
INSERT INTO garden_neurons(user_id,app,source_type,source_key)
VALUES(NEW.user_id,'zapohteh','author',CAST(NEW.id AS CHAR))
ON DUPLICATE KEY UPDATE id=id;
-- statement-breakpoint
CREATE TRIGGER garden_author_delete BEFORE DELETE ON authors FOR EACH ROW
UPDATE garden_neurons SET deleted_at=COALESCE(deleted_at,UTC_TIMESTAMP(6))
WHERE user_id=OLD.user_id AND app='zapohteh' AND source_type='author' AND source_key=CAST(OLD.id AS CHAR);
-- statement-breakpoint
CREATE TABLE garden_verse_texts (
    owner_id BIGINT NOT NULL,
    book VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    chapter INT NOT NULL,
    verse INT NOT NULL,
    language VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    body LONGTEXT NOT NULL,
    PRIMARY KEY (owner_id,book,chapter,verse,language)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;