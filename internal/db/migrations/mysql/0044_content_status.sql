-- Adds a stored status string to books, courses (which also holds Virtuals), and audibles.
-- Values: awaiting review, not started, in progress, complete. Triggers keep the column in
-- sync with review_required, reading/listening progress, and asset_read_status completion.
ALTER TABLE books
    ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'not started',
    ADD CONSTRAINT books_status_check CHECK (status IN ('awaiting review', 'not started', 'in progress', 'complete'));
-- statement-breakpoint
ALTER TABLE courses
    ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'not started',
    ADD CONSTRAINT courses_status_check CHECK (status IN ('awaiting review', 'not started', 'in progress', 'complete'));
-- statement-breakpoint
ALTER TABLE audibles
    ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'not started',
    ADD CONSTRAINT audibles_status_check CHECK (status IN ('awaiting review', 'not started', 'in progress', 'complete'));
-- statement-breakpoint
UPDATE books SET status = CASE
    WHEN review_required = 1 THEN 'awaiting review'
    WHEN EXISTS (SELECT 1 FROM asset_read_status a WHERE a.user_id = books.user_id AND a.book_id = books.id) THEN 'complete'
    WHEN reading_started = 1 THEN 'in progress'
    ELSE 'not started' END;
-- statement-breakpoint
UPDATE courses SET status = CASE
    WHEN review_required = 1 THEN 'awaiting review'
    WHEN EXISTS (SELECT 1 FROM asset_read_status a WHERE a.user_id = courses.user_id AND a.course_id = courses.id) THEN 'complete'
    WHEN (EXISTS (SELECT 1 FROM virtual_checkpoints v WHERE v.user_id = courses.user_id AND v.course_id = courses.id)
        OR EXISTS (SELECT 1 FROM virtual_start_dates s WHERE s.user_id = courses.user_id AND s.course_id = courses.id)
        OR EXISTS (SELECT 1 FROM reading_progress r WHERE r.user_id = courses.user_id AND r.course_title = courses.title AND r.is_read = 1)) THEN 'in progress'
    ELSE 'not started' END;
-- statement-breakpoint
UPDATE audibles SET status = CASE
    WHEN EXISTS (SELECT 1 FROM asset_read_status a WHERE a.user_id = audibles.user_id AND a.audible_id = audibles.id) THEN 'complete'
    WHEN EXISTS (SELECT 1 FROM audible_progress p WHERE p.user_id = audibles.user_id AND p.audible_id = audibles.id AND (p.position_seconds > 0 OR p.started_at IS NOT NULL)) THEN 'in progress'
    ELSE 'not started' END;
-- statement-breakpoint
CREATE TRIGGER books_status_before_insert BEFORE INSERT ON books FOR EACH ROW
SET NEW.status = IF(NEW.review_required = 1, 'awaiting review', 'not started');
-- statement-breakpoint
CREATE TRIGGER books_status_before_update BEFORE UPDATE ON books FOR EACH ROW
SET NEW.status = CASE
    WHEN NEW.review_required = 1 THEN 'awaiting review'
    WHEN EXISTS (SELECT 1 FROM asset_read_status a WHERE a.user_id = NEW.user_id AND a.book_id = NEW.id) THEN 'complete'
    WHEN NEW.reading_started = 1 THEN 'in progress'
    ELSE 'not started' END;
-- statement-breakpoint
CREATE TRIGGER courses_status_before_insert BEFORE INSERT ON courses FOR EACH ROW
SET NEW.status = IF(NEW.review_required = 1, 'awaiting review', 'not started');
-- statement-breakpoint
CREATE TRIGGER courses_status_before_update BEFORE UPDATE ON courses FOR EACH ROW
SET NEW.status = CASE
    WHEN NEW.review_required = 1 THEN 'awaiting review'
    WHEN EXISTS (SELECT 1 FROM asset_read_status a WHERE a.user_id = NEW.user_id AND a.course_id = NEW.id) THEN 'complete'
    WHEN (EXISTS (SELECT 1 FROM virtual_checkpoints v WHERE v.user_id = NEW.user_id AND v.course_id = NEW.id)
        OR EXISTS (SELECT 1 FROM virtual_start_dates s WHERE s.user_id = NEW.user_id AND s.course_id = NEW.id)
        OR EXISTS (SELECT 1 FROM reading_progress r WHERE r.user_id = NEW.user_id AND r.course_title = NEW.title AND r.is_read = 1)) THEN 'in progress'
    ELSE 'not started' END;
-- statement-breakpoint
CREATE TRIGGER audibles_status_before_insert BEFORE INSERT ON audibles FOR EACH ROW
SET NEW.status = 'not started';
-- statement-breakpoint
CREATE TRIGGER audibles_status_before_update BEFORE UPDATE ON audibles FOR EACH ROW
SET NEW.status = CASE
    WHEN EXISTS (SELECT 1 FROM asset_read_status a WHERE a.user_id = NEW.user_id AND a.audible_id = NEW.id) THEN 'complete'
    WHEN EXISTS (SELECT 1 FROM audible_progress p WHERE p.user_id = NEW.user_id AND p.audible_id = NEW.id AND (p.position_seconds > 0 OR p.started_at IS NOT NULL)) THEN 'in progress'
    ELSE 'not started' END;
-- statement-breakpoint
CREATE TRIGGER asset_read_status_status_insert AFTER INSERT ON asset_read_status FOR EACH ROW
BEGIN
    IF NEW.book_id IS NOT NULL THEN
        UPDATE books SET status = status, updated_at = updated_at WHERE id = NEW.book_id AND user_id = NEW.user_id;
    END IF;
    IF NEW.course_id IS NOT NULL THEN
        UPDATE courses SET status = status, updated_at = updated_at WHERE id = NEW.course_id AND user_id = NEW.user_id;
    END IF;
    IF NEW.audible_id IS NOT NULL THEN
        UPDATE audibles SET status = status, updated_at = updated_at WHERE id = NEW.audible_id AND user_id = NEW.user_id;
    END IF;
END;
-- statement-breakpoint
CREATE TRIGGER asset_read_status_status_delete AFTER DELETE ON asset_read_status FOR EACH ROW
BEGIN
    IF OLD.book_id IS NOT NULL THEN
        UPDATE books SET status = status, updated_at = updated_at WHERE id = OLD.book_id AND user_id = OLD.user_id;
    END IF;
    IF OLD.course_id IS NOT NULL THEN
        UPDATE courses SET status = status, updated_at = updated_at WHERE id = OLD.course_id AND user_id = OLD.user_id;
    END IF;
    IF OLD.audible_id IS NOT NULL THEN
        UPDATE audibles SET status = status, updated_at = updated_at WHERE id = OLD.audible_id AND user_id = OLD.user_id;
    END IF;
END;
-- statement-breakpoint
CREATE TRIGGER reading_progress_status_insert AFTER INSERT ON reading_progress FOR EACH ROW
BEGIN
    UPDATE courses SET status = status, updated_at = updated_at WHERE user_id = NEW.user_id AND title = NEW.course_title;
END;
-- statement-breakpoint
CREATE TRIGGER reading_progress_status_update AFTER UPDATE ON reading_progress FOR EACH ROW
BEGIN
    UPDATE courses SET status = status, updated_at = updated_at WHERE user_id = OLD.user_id AND title = OLD.course_title;
    IF NEW.course_title <> OLD.course_title OR NEW.user_id <> OLD.user_id THEN
        UPDATE courses SET status = status, updated_at = updated_at WHERE user_id = NEW.user_id AND title = NEW.course_title;
    END IF;
END;
-- statement-breakpoint
CREATE TRIGGER reading_progress_status_delete AFTER DELETE ON reading_progress FOR EACH ROW
BEGIN
    UPDATE courses SET status = status, updated_at = updated_at WHERE user_id = OLD.user_id AND title = OLD.course_title;
END;
-- statement-breakpoint
CREATE TRIGGER virtual_checkpoints_status_insert AFTER INSERT ON virtual_checkpoints FOR EACH ROW
BEGIN
    UPDATE courses SET status = status, updated_at = updated_at WHERE id = NEW.course_id AND user_id = NEW.user_id;
END;
-- statement-breakpoint
CREATE TRIGGER virtual_checkpoints_status_update AFTER UPDATE ON virtual_checkpoints FOR EACH ROW
BEGIN
    UPDATE courses SET status = status, updated_at = updated_at WHERE id = OLD.course_id AND user_id = OLD.user_id;
    IF NEW.course_id <> OLD.course_id OR NEW.user_id <> OLD.user_id THEN
        UPDATE courses SET status = status, updated_at = updated_at WHERE id = NEW.course_id AND user_id = NEW.user_id;
    END IF;
END;
-- statement-breakpoint
CREATE TRIGGER virtual_checkpoints_status_delete AFTER DELETE ON virtual_checkpoints FOR EACH ROW
BEGIN
    UPDATE courses SET status = status, updated_at = updated_at WHERE id = OLD.course_id AND user_id = OLD.user_id;
END;
-- statement-breakpoint
CREATE TRIGGER virtual_start_dates_status_insert AFTER INSERT ON virtual_start_dates FOR EACH ROW
BEGIN
    UPDATE courses SET status = status, updated_at = updated_at WHERE id = NEW.course_id AND user_id = NEW.user_id;
END;
-- statement-breakpoint
CREATE TRIGGER virtual_start_dates_status_delete AFTER DELETE ON virtual_start_dates FOR EACH ROW
BEGIN
    UPDATE courses SET status = status, updated_at = updated_at WHERE id = OLD.course_id AND user_id = OLD.user_id;
END;
-- statement-breakpoint
CREATE TRIGGER audible_progress_status_insert AFTER INSERT ON audible_progress FOR EACH ROW
BEGIN
    UPDATE audibles SET status = status, updated_at = updated_at WHERE id = NEW.audible_id AND user_id = NEW.user_id;
END;
-- statement-breakpoint
CREATE TRIGGER audible_progress_status_update AFTER UPDATE ON audible_progress FOR EACH ROW
BEGIN
    UPDATE audibles SET status = status, updated_at = updated_at WHERE id = NEW.audible_id AND user_id = NEW.user_id;
END;
-- statement-breakpoint
CREATE TRIGGER audible_progress_status_delete AFTER DELETE ON audible_progress FOR EACH ROW
BEGIN
    UPDATE audibles SET status = status, updated_at = updated_at WHERE id = OLD.audible_id AND user_id = OLD.user_id;
END;
