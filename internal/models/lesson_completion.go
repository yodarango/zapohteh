package models

import (
	"context"

	"zapohteh/internal/db"
)

// RecordLessonCompletion records a user's first verified completion of a lesson.
// The unique key makes simultaneous requests and multiple devices celebrate only once.
func RecordLessonCompletion(userID uint, ownerID uint, courseID int, title string) (bool, error) {
	source, err := CourseSourceByID(courseID)
	if err != nil {
		return false, err
	}
	research := Research{UserID: ownerID, Title: title}
	if IsVirtualSource(source) {
		checkpoint, err := GetVirtualCheckpoint(userID, courseID)
		if err != nil || checkpoint == nil {
			return false, err
		}
		if checkpoint.WordIndex+1 != checkpoint.WordCount || research.checkpointPercent(*checkpoint) != 100 {
			return false, nil
		}
	} else {
		total := research.countVisibleChapters()
		if total == 0 {
			return false, nil
		}
		var count int
		err := ModelsRepo.DB.Conn.QueryRow(`SELECT COUNT(*) FROM reading_progress WHERE user_id = ? AND course_title = ? AND is_read = 1 AND chapter_index >= 0 AND chapter_index < ?`, userID, title, total).Scan(&count)
		if err != nil || count != total {
			return false, err
		}
	}
	tx, err := ModelsRepo.DB.Conn.Begin()
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	kind := "course"
	if IsVirtualSource(source) {
		kind = "virtual"
	}
	targets, err := LinkedStatusTargets(context.Background(), tx, userID, kind, int64(courseID))
	if err != nil {
		return false, err
	}
	result, err := tx.Exec(`INSERT INTO lesson_completions (user_id, course_id) VALUES (?, ?)`, userID, courseID)
	if db.IsDuplicateKey(err) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	count, err := result.RowsAffected()
	if err == nil && count == 1 {
		_, err = SetLinkedCompletion(context.Background(), tx, userID, targets, true, LinkedStatusTarget{Kind: kind, ID: int64(courseID)})
	}
	if err != nil {
		return false, err
	}
	if err = tx.Commit(); err != nil {
		return false, err
	}
	return count == 1, nil
}
