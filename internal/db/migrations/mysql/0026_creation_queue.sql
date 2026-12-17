ALTER TABLE course_jobs
    ADD COLUMN checkpoint_json LONGTEXT NOT NULL DEFAULT ('{}'),
    ADD COLUMN result_book_id BIGINT NULL,
    ADD COLUMN dismissed BOOLEAN NOT NULL DEFAULT FALSE,
    MODIFY COLUMN active_title VARCHAR(255) COLLATE utf8mb4_0900_bin GENERATED ALWAYS AS
        (CASE WHEN source <> 'book' AND status IN ('queued', 'running') AND title <> '' THEN LOWER(title) ELSE NULL END) STORED;
-- statement-breakpoint
DROP TRIGGER notify_course_job_result;
-- statement-breakpoint
CREATE TRIGGER notify_course_job_result AFTER UPDATE ON course_jobs FOR EACH ROW
BEGIN
    IF COALESCE(@zapohteh_import, 0) = 0 AND NEW.source <> 'book' AND OLD.status <> NEW.status AND NEW.status IN ('succeeded', 'failed', 'interrupted') THEN
        INSERT INTO notifications(user_id, type, job_id, course_id, course_title)
        VALUES (NEW.user_id, CONCAT('course_', NEW.status), NEW.id,
            (SELECT id FROM courses WHERE user_id = NEW.user_id AND title = NEW.course_title),
            COALESCE(NULLIF(NEW.course_title, ''), NULLIF(NEW.title, ''), 'Imported lesson'))
        ON DUPLICATE KEY UPDATE id = id;
    END IF;
END;