ALTER TABLE courses
    ADD COLUMN review_required BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN creation_job_id BIGINT NULL,
    ADD UNIQUE KEY courses_creation_job (creation_job_id);