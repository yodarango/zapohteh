package models

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
	"unicode/utf8"
)

// BackfillAudibleVirtualText snapshots the current linked Virtual into Audibles
// that do not already have text. The deployment migrator runs this after schema
// migrations, with the same content directory as the application.
func BackfillAudibleVirtualText(conn *sql.DB) (int, error) {
	ctx := context.Background()
	lockConn, err := conn.Conn(ctx)
	if err != nil {
		return 0, err
	}
	defer lockConn.Close()
	var locked int
	if err := lockConn.QueryRowContext(ctx, "SELECT GET_LOCK(CONCAT(DATABASE(), ':audible-text-backfill'), 30)").Scan(&locked); err != nil {
		return 0, err
	}
	if locked != 1 {
		return 0, fmt.Errorf("could not acquire audible text backfill lock")
	}
	defer lockConn.ExecContext(ctx, "SELECT RELEASE_LOCK(CONCAT(DATABASE(), ':audible-text-backfill'))")
	var completed bool
	if err := lockConn.QueryRowContext(ctx, "SELECT completed FROM audible_virtual_text_backfill WHERE id=1").Scan(&completed); err != nil {
		return 0, err
	}
	if completed {
		return 0, nil
	}
	rows, err := conn.QueryContext(ctx, `SELECT a.id,a.user_id,c.id,c.title
		FROM audibles a
		LEFT JOIN content_links l ON l.audible_id=a.id AND l.user_id=a.user_id
		JOIN courses c ON c.id=COALESCE(l.virtual_id,a.source_virtual_id)
			AND c.user_id=a.user_id AND c.source IN ('doc','web')
		WHERE a.narrated_text IS NULL ORDER BY a.id`)
	if err != nil {
		return 0, err
	}
	type target struct {
		audibleID, virtualID int64
		userID               uint
		title                string
	}
	var targets []target
	for rows.Next() {
		var item target
		if err := rows.Scan(&item.audibleID, &item.userID, &item.virtualID, &item.title); err != nil {
			rows.Close()
			return 0, err
		}
		targets = append(targets, item)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return 0, err
	}
	count := 0
	for _, item := range targets {
		research := Research{UserID: item.userID, Title: item.title}
		text, err := research.ReadContent()
		if err != nil {
			return count, fmt.Errorf("audible %d, Virtual %d: read content: %w", item.audibleID, item.virtualID, err)
		}
		if !utf8.ValidString(text) || strings.TrimSpace(text) == "" || strings.ContainsRune(text, '\x00') {
			return count, fmt.Errorf("audible %d, Virtual %d: content is empty or invalid UTF-8", item.audibleID, item.virtualID)
		}
		result, err := conn.ExecContext(ctx, `UPDATE audibles a SET a.narrated_text=?
			WHERE a.id=? AND a.user_id=? AND a.narrated_text IS NULL AND EXISTS (
				SELECT 1 FROM courses c LEFT JOIN content_links l ON l.audible_id=a.id AND l.user_id=a.user_id
				WHERE c.id=? AND c.id=COALESCE(l.virtual_id,a.source_virtual_id)
				AND c.user_id=a.user_id AND c.source IN ('doc','web'))`, text, item.audibleID, item.userID, item.virtualID)
		if err != nil {
			return count, fmt.Errorf("audible %d, Virtual %d: save content: %w", item.audibleID, item.virtualID, err)
		}
		affected, err := result.RowsAffected()
		if err != nil {
			return count, err
		}
		count += int(affected)
	}
	_, err = lockConn.ExecContext(ctx, "UPDATE audible_virtual_text_backfill SET completed=TRUE, completed_at=CURRENT_TIMESTAMP(6) WHERE id=1")
	return count, err
}
