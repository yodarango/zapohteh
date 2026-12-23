package models

import (
	"context"
	"database/sql"
	"fmt"
)

const (
	ProfileVisibilityPrivate  = "private"
	ProfileVisibilitySelected = "selected"
	ProfileVisibilityAll      = "all"
)

type ProfileSharing struct {
	Visibility string `json:"visibility"`
	ViewerIDs  []uint `json:"viewer_ids"`
}

func validProfileVisibility(value string) bool {
	return value == ProfileVisibilityPrivate || value == ProfileVisibilitySelected || value == ProfileVisibilityAll
}

func profileDB() (*sql.DB, error) {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return nil, fmt.Errorf("database is not available")
	}
	return ModelsRepo.DB.Conn, nil
}

// GetProfileSharing returns the owner's sharing mode and selected viewers.
func GetProfileSharing(ownerID uint) (ProfileSharing, error) {
	conn, err := profileDB()
	if err != nil {
		return ProfileSharing{}, err
	}
	sharing := ProfileSharing{Visibility: ProfileVisibilityPrivate, ViewerIDs: []uint{}}
	err = conn.QueryRow(`SELECT visibility FROM profile_sharing WHERE user_id=?`, ownerID).Scan(&sharing.Visibility)
	if err != nil && err != sql.ErrNoRows {
		return ProfileSharing{}, fmt.Errorf("failed to load profile sharing: %w", err)
	}
	if err != nil {
		sharing.Visibility = ProfileVisibilityPrivate
	}
	rows, err := conn.Query(`SELECT viewer_id FROM profile_sharing_grants WHERE user_id=? ORDER BY created_at, viewer_id`, ownerID)
	if err != nil {
		return ProfileSharing{}, fmt.Errorf("failed to load profile sharing viewers: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var viewerID uint
		if err := rows.Scan(&viewerID); err != nil {
			return ProfileSharing{}, fmt.Errorf("failed to read profile sharing viewers: %w", err)
		}
		sharing.ViewerIDs = append(sharing.ViewerIDs, viewerID)
	}
	if err := rows.Err(); err != nil {
		return ProfileSharing{}, fmt.Errorf("failed to read profile sharing viewers: %w", err)
	}
	return sharing, nil
}

// SaveProfileSharing replaces sharing settings atomically. Only active accounts
// can be selected as viewers; a user can never add themselves.
func SaveProfileSharing(ownerID uint, visibility string, viewerIDs []uint) error {
	if !validProfileVisibility(visibility) {
		return fmt.Errorf("invalid profile visibility")
	}
	if len(viewerIDs) > 1000 {
		return fmt.Errorf("too many selected viewers")
	}
	conn, err := profileDB()
	if err != nil {
		return err
	}
	tx, err := conn.Begin()
	if err != nil {
		return fmt.Errorf("failed to save profile sharing: %w", err)
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`
		INSERT INTO profile_sharing (user_id, visibility) VALUES (?, ?)
		ON DUPLICATE KEY UPDATE visibility = VALUES(visibility)
	`, ownerID, visibility); err != nil {
		return fmt.Errorf("failed to save profile sharing: %w", err)
	}
	if _, err := tx.Exec(`DELETE FROM profile_sharing_grants WHERE user_id=?`, ownerID); err != nil {
		return fmt.Errorf("failed to update profile sharing viewers: %w", err)
	}
	if visibility == ProfileVisibilitySelected {
		seen := make(map[uint]struct{}, len(viewerIDs))
		for _, viewerID := range viewerIDs {
			if viewerID == 0 || viewerID == ownerID {
				continue
			}
			if _, exists := seen[viewerID]; exists {
				continue
			}
			seen[viewerID] = struct{}{}
			if _, err := tx.Exec(`
				INSERT IGNORE INTO profile_sharing_grants (user_id, viewer_id)
				SELECT ?, id FROM users WHERE id=? AND status='active'
			`, ownerID, viewerID); err != nil {
				return fmt.Errorf("failed to save profile sharing viewers: %w", err)
			}
		}
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("failed to save profile sharing: %w", err)
	}
	return nil
}

// ProfileSharingAllows checks whether visitorID may enter ownerID's content.
// It is called on every visiting request so revocation takes effect at once.
func ProfileSharingAllows(ctx context.Context, visitorID, ownerID uint) (bool, error) {
	if visitorID == 0 || ownerID == 0 || visitorID == ownerID {
		return false, nil
	}
	conn, err := profileDB()
	if err != nil {
		return false, err
	}
	var visibility, ownerStatus string
	err = conn.QueryRowContext(ctx, `
		SELECT ps.visibility, u.status
		FROM profile_sharing ps
		JOIN users u ON u.id = ps.user_id
		WHERE ps.user_id = ?
	`, ownerID).Scan(&visibility, &ownerStatus)
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("failed to check profile sharing: %w", err)
	}
	if ownerStatus != string(StatusActive) {
		return false, nil
	}
	switch visibility {
	case ProfileVisibilityAll:
		return true, nil
	case ProfileVisibilitySelected:
		var found int
		err = conn.QueryRowContext(ctx, `
			SELECT 1 FROM profile_sharing_grants g
			JOIN users v ON v.id = g.viewer_id
			WHERE g.user_id = ? AND g.viewer_id = ? AND v.status = 'active'
		`, ownerID, visitorID).Scan(&found)
		if err == sql.ErrNoRows {
			return false, nil
		}
		if err != nil {
			return false, fmt.Errorf("failed to check profile sharing viewer: %w", err)
		}
		return true, nil
	default:
		return false, nil
	}
}

// VisitAllowedOwners returns the active owners whose content viewerID may visit.
func VisitAllowedOwners(ctx context.Context, viewerID uint) (map[uint]bool, error) {
	allowed := map[uint]bool{}
	if viewerID == 0 {
		return allowed, nil
	}
	conn, err := profileDB()
	if err != nil {
		return allowed, err
	}
	rows, err := conn.QueryContext(ctx, `
		SELECT ps.user_id
		FROM profile_sharing ps
		JOIN users u ON u.id = ps.user_id AND u.status = 'active'
		WHERE ps.user_id <> ?
		  AND (
			ps.visibility = 'all'
			OR (
				ps.visibility = 'selected'
				AND EXISTS (
					SELECT 1 FROM profile_sharing_grants g
					JOIN users v ON v.id = g.viewer_id AND v.status = 'active'
					WHERE g.user_id = ps.user_id AND g.viewer_id = ?
				)
			)
		  )
	`, viewerID, viewerID)
	if err != nil {
		return allowed, fmt.Errorf("failed to list visitable profiles: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var ownerID uint
		if err := rows.Scan(&ownerID); err != nil {
			return allowed, fmt.Errorf("failed to read visitable profiles: %w", err)
		}
		allowed[ownerID] = true
	}
	if err := rows.Err(); err != nil {
		return allowed, fmt.Errorf("failed to read visitable profiles: %w", err)
	}
	return allowed, nil
}
