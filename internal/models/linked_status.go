package models

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
)

// LinkedStatusTarget identifies an item without exposing another user's links.
type LinkedStatusTarget struct {
	Kind string `json:"kind"`
	ID   int64  `json:"id"`
}

func statusColumn(kind string) string {
	switch kind {
	case "book":
		return "book_id"
	case "course", "virtual":
		return "course_id"
	case "audible":
		return "audible_id"
	}
	return ""
}

func linkStatusColumn(kind string) string {
	if kind == "virtual" {
		return "virtual_id"
	}
	return statusColumn(kind)
}

// LinkedStatusTargets locks the owner's group for writes. Collaborators have
// their own status and cannot see or change the owner's linked items.
func LinkedStatusTargets(ctx context.Context, tx *sql.Tx, user uint, kind string, id int64) ([]LinkedStatusTarget, error) {
	column := linkStatusColumn(kind)
	if column == "" || id <= 0 {
		return nil, fmt.Errorf("invalid content target")
	}
	var book, course, virtual, audible sql.NullInt64
	err := tx.QueryRowContext(ctx, "SELECT book_id,course_id,virtual_id,audible_id FROM content_links WHERE user_id=? AND "+column+"=? FOR UPDATE", user, id).Scan(&book, &course, &virtual, &audible)
	if errors.Is(err, sql.ErrNoRows) {
		return []LinkedStatusTarget{{Kind: kind, ID: id}}, nil
	}
	if err != nil {
		return nil, err
	}
	targets := make([]LinkedStatusTarget, 0, 4)
	for _, item := range []struct {
		kind string
		id   sql.NullInt64
	}{{"book", book}, {"course", course}, {"virtual", virtual}, {"audible", audible}} {
		if item.id.Valid {
			if item.kind == "book" || item.kind == "course" || item.kind == "virtual" {
				table := "courses"
				if item.kind == "book" {
					table = "books"
				}
				var locked bool
				if err := tx.QueryRowContext(ctx, "SELECT review_required FROM "+table+" WHERE id=? AND user_id=?", item.id.Int64, user).Scan(&locked); err != nil {
					return nil, err
				}
				if locked && (item.kind != kind || item.id.Int64 != id) {
					continue
				}
			}
			targets = append(targets, LinkedStatusTarget{Kind: item.kind, ID: item.id.Int64})
		}
	}
	return targets, nil
}

// ReadLinkedStatusTargets resolves a group for UI refresh notifications.
func ReadLinkedStatusTargets(ctx context.Context, user uint, kind string, id int64) ([]LinkedStatusTarget, error) {
	tx, err := ModelsRepo.DB.Conn.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	targets, err := LinkedStatusTargets(ctx, tx, user, kind, id)
	if err != nil {
		return nil, err
	}
	if err = tx.Commit(); err != nil {
		return nil, err
	}
	return targets, nil
}

// SetLinkedRating applies a rating, or clears it when rating is nil.
func SetLinkedRating(ctx context.Context, tx *sql.Tx, user uint, targets []LinkedStatusTarget, rating *float64) error {
	for _, target := range targets {
		column := statusColumn(target.Kind)
		if column == "" {
			return fmt.Errorf("invalid content target")
		}
		var err error
		if rating == nil {
			_, err = tx.ExecContext(ctx, "DELETE FROM content_reviews WHERE user_id=? AND "+column+"=?", user, target.ID)
		} else {
			_, err = tx.ExecContext(ctx, "INSERT INTO content_reviews (user_id,"+column+",rating) VALUES (?,?,?) ON DUPLICATE KEY UPDATE rating=VALUES(rating), updated_at=CURRENT_TIMESTAMP(6)", user, target.ID, *rating)
		}
		if err != nil {
			return err
		}
	}
	return nil
}

// SetLinkedCompletion updates reversible status while retaining historical
// lesson completions and the existing physical-book progress conventions.
func SetLinkedCompletion(ctx context.Context, tx *sql.Tx, user uint, targets []LinkedStatusTarget, completed bool, initiating LinkedStatusTarget) (bool, error) {
	first := false
	for _, target := range targets {
		column := statusColumn(target.Kind)
		if column == "" {
			return false, fmt.Errorf("invalid content target")
		}
		if completed {
			result, err := tx.ExecContext(ctx, "INSERT IGNORE INTO asset_read_status (user_id,"+column+") VALUES (?,?)", user, target.ID)
			if err != nil {
				return false, err
			}
			if target == initiating {
				count, err := result.RowsAffected()
				if err != nil {
					return false, err
				}
				first = count == 1
			}
			if target.Kind == "course" || target.Kind == "virtual" {
				if _, err := tx.ExecContext(ctx, "INSERT IGNORE INTO lesson_completions (user_id,course_id) VALUES (?,?)", user, target.ID); err != nil {
					return false, err
				}
			}
		} else if _, err := tx.ExecContext(ctx, "DELETE FROM asset_read_status WHERE user_id=? AND "+column+"=?", user, target.ID); err != nil {
			return false, err
		}
		if target.Kind == "book" {
			query := "UPDATE books SET reading_started=0, current_page=0 WHERE id=? AND user_id=?"
			if completed {
				query = "UPDATE books SET started_at=IF(NOT reading_started,COALESCE(started_at,CURRENT_TIMESTAMP(6)),started_at), reading_started=1, current_page=COALESCE(total_pages,current_page) WHERE id=? AND user_id=?"
			}
			if _, err := tx.ExecContext(ctx, query, target.ID, user); err != nil {
				return false, err
			}
		}
	}
	return first, nil
}

// ReconcileLinkedStatus is called when links are created. The most recently
// updated rating wins; completion is preserved if any linked item is complete.
func ReconcileLinkedStatus(ctx context.Context, tx *sql.Tx, user uint, kind string, id int64) error {
	targets, err := LinkedStatusTargets(ctx, tx, user, kind, id)
	if err != nil {
		return err
	}
	var rating float64
	var latest sql.NullTime
	var latestID int64
	completed := false
	for _, target := range targets {
		column := statusColumn(target.Kind)
		var value float64
		var updated sql.NullTime
		var reviewID int64
		err = tx.QueryRowContext(ctx, "SELECT rating,updated_at,id FROM content_reviews WHERE user_id=? AND "+column+"=?", user, target.ID).Scan(&value, &updated, &reviewID)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if err == nil && (!latest.Valid || updated.Time.After(latest.Time) || (updated.Time.Equal(latest.Time) && reviewID > latestID)) {
			rating, latest, latestID = value, updated, reviewID
		}
		var found bool
		if err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM asset_read_status WHERE user_id=? AND "+column+"=?)", user, target.ID).Scan(&found); err != nil {
			return err
		}
		completed = completed || found
	}
	if latest.Valid {
		if err = SetLinkedRating(ctx, tx, user, targets, &rating); err != nil {
			return err
		}
	}
	if completed {
		_, err = SetLinkedCompletion(ctx, tx, user, targets, true, LinkedStatusTarget{})
	}
	return err
}
