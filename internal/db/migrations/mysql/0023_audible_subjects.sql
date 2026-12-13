CREATE TABLE audible_subject_memberships (
    user_id BIGINT NOT NULL,
    audible_id BIGINT NOT NULL,
    subject_id BIGINT NOT NULL,
    PRIMARY KEY (audible_id, subject_id),
    FOREIGN KEY (user_id, audible_id) REFERENCES audibles(user_id, id) ON DELETE CASCADE,
    FOREIGN KEY (user_id, subject_id) REFERENCES subjects(user_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
-- statement-breakpoint
INSERT INTO audible_subject_memberships (user_id, audible_id, subject_id)
SELECT user_id, id, subject_id FROM audibles WHERE subject_id IS NOT NULL;