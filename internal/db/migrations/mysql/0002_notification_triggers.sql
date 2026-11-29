-- The importer sets @zapohteh_import only on its dedicated connection.
CREATE TRIGGER notify_course_job_result AFTER UPDATE ON course_jobs FOR EACH ROW
BEGIN
    IF COALESCE(@zapohteh_import, 0) = 0 AND OLD.status <> NEW.status AND NEW.status IN ('succeeded', 'failed', 'interrupted') THEN
        INSERT INTO notifications(user_id, type, job_id, course_id, course_title)
        VALUES (NEW.user_id, CONCAT('course_', NEW.status), NEW.id,
            (SELECT id FROM courses WHERE user_id = NEW.user_id AND title = NEW.course_title),
            COALESCE(NULLIF(NEW.course_title, ''), NULLIF(NEW.title, ''), 'Imported lesson'))
        ON DUPLICATE KEY UPDATE id = id;
    END IF;
END;
-- statement-breakpoint
CREATE TRIGGER notify_invitation_insert AFTER INSERT ON course_collaborators FOR EACH ROW
BEGIN
    IF COALESCE(@zapohteh_import, 0) = 0 AND NEW.status = 'pending' THEN
        INSERT INTO notifications(user_id, type, invitation_id, course_id, course_title, actor_username, invitation_status)
        SELECT NEW.user_id, 'invitation', NEW.id, NEW.course_id, c.title, u.username, 'pending'
        FROM courses c JOIN users u ON u.id = NEW.invited_by WHERE c.id = NEW.course_id;
    END IF;
END;
-- statement-breakpoint
CREATE TRIGGER notify_invitation_reinvite AFTER UPDATE ON course_collaborators FOR EACH ROW
BEGIN
    IF COALESCE(@zapohteh_import, 0) = 0 AND NEW.status = 'pending' AND OLD.status <> 'pending' THEN
        INSERT INTO notifications(user_id, type, invitation_id, course_id, course_title, actor_username, invitation_status)
        SELECT NEW.user_id, 'invitation', NEW.id, NEW.course_id, c.title, u.username, 'pending'
        FROM courses c JOIN users u ON u.id = NEW.invited_by WHERE c.id = NEW.course_id;
    END IF;
END;
-- statement-breakpoint
CREATE TRIGGER notify_invitation_response AFTER UPDATE ON course_collaborators FOR EACH ROW
BEGIN
    IF COALESCE(@zapohteh_import, 0) = 0 AND OLD.status = 'pending' AND NEW.status <> 'pending' THEN
        UPDATE notifications SET invitation_status = NEW.status, read_at = COALESCE(read_at, CURRENT_TIMESTAMP)
        WHERE invitation_id = NEW.id AND type = 'invitation' AND invitation_status = 'pending';
    END IF;
END;
-- statement-breakpoint
CREATE TRIGGER notify_invitation_withdrawn BEFORE DELETE ON course_collaborators FOR EACH ROW
BEGIN
    UPDATE notifications SET invitation_status = 'withdrawn'
    WHERE invitation_id = OLD.id AND type = 'invitation' AND invitation_status = 'pending';
END;
-- statement-breakpoint
CREATE TRIGGER notify_course_deleted BEFORE DELETE ON courses FOR EACH ROW
BEGIN
    UPDATE notifications SET invitation_status = 'withdrawn'
    WHERE type = 'invitation' AND invitation_status = 'pending'
        AND invitation_id IN (SELECT id FROM course_collaborators WHERE course_id = OLD.id);
    UPDATE notifications SET course_title = OLD.title, course_id = NULL WHERE course_id = OLD.id;
END;