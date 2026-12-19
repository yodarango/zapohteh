package api

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
	"sync"
	"time"

	"zapohteh/internal/garden"
	"zapohteh/internal/models"
	"zapohteh/internal/utils"
)

var audibleSyncLocks sync.Map

func lockAudibleSync(courseID int64) func() {
	value, _ := audibleSyncLocks.LoadOrStore(courseID, &sync.Mutex{})
	lock := value.(*sync.Mutex)
	lock.Lock()
	return lock.Unlock
}

// syncNarratedAudibles is restartable: a missing source file or interrupted copy
// is retried on the next pass, and source virtuals are unique in the catalog.
func syncNarratedAudibles() {
	conn := models.ModelsRepo.DB.Conn
	rows, err := conn.Query(`SELECT c.id,c.user_id,c.title,COALESCE(c.material_type,''), (SELECT MIN(cs.subject_id) FROM course_subjects cs JOIN subjects s ON s.id=cs.subject_id AND s.user_id=c.user_id WHERE cs.course_id=c.id) FROM courses c WHERE c.source IN ('doc','web')`)
	if err != nil {
		log.Printf("Audible narration recovery: %v", err)
		return
	}
	type source struct {
		id              int64
		owner           uint
		title, material string
		subject         sql.NullInt64
	}
	var sources []source
	for rows.Next() {
		var s source
		if err = rows.Scan(&s.id, &s.owner, &s.title, &s.material, &s.subject); err != nil {
			break
		}
		sources = append(sources, s)
	}
	if err == nil {
		err = rows.Err()
	}
	rows.Close()
	if err != nil {
		log.Printf("Audible narration recovery: %v", err)
		return
	}
	for _, s := range sources {
		if err := syncNarratedAudible(s.id, s.owner, s.title, s.material, s.subject); err != nil {
			log.Printf("Audible narration recovery for virtual %d: %v", s.id, err)
		}
	}
}

func syncNarratedAudible(courseID int64, owner uint, title, material string, subject sql.NullInt64) error {
	unlock := lockAudibleSync(courseID)
	defer unlock()
	return syncNarratedAudibleLocked(courseID, owner, title, material, subject)
}

func syncNarratedAudibleLocked(courseID int64, owner uint, title, material string, subject sql.NullInt64) error {
	research := models.Research{Title: title, UserID: owner}
	audioKey := research.NarrationIdentity()
	if audioKey == "" {
		return nil
	}
	conn := models.ModelsRepo.DB.Conn
	var excludedKey string
	err := conn.QueryRow(`SELECT audio_key FROM audible_narration_exclusions WHERE virtual_id=?`, courseID).Scan(&excludedKey)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if err == nil && excludedKey == audioKey {
		return nil
	}
	var id int64
	var existingKey, oldStorage string
	err = conn.QueryRow(`SELECT id,COALESCE(source_audio_key,''),storage_key FROM audibles WHERE source_virtual_id=?`, courseID).Scan(&id, &existingKey, &oldStorage)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	var narratedText sql.NullString
	err = conn.QueryRow(`SELECT narrated_text FROM virtual_narrations WHERE course_id=? AND installed_audio_key=? AND status IN ('running','completed') AND narrated_text IS NOT NULL ORDER BY created_at DESC,id DESC LIMIT 1`, courseID, audioKey).Scan(&narratedText)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if id != 0 && existingKey == audioKey {
		if narratedText.Valid {
			_, err = conn.Exec(`UPDATE audibles SET narrated_text=? WHERE id=? AND source_audio_key=? AND narrated_text IS NULL`, narratedText.String, id, audioKey)
			return err
		}
		return nil
	}
	path := filepath.Join(utils.ContentDir(), fmt.Sprintf("user_%d", owner), utils.SanitizeFilename(title), "sounds", "narration.mp3")
	in, err := os.Open(path)
	if err != nil {
		return err
	}
	defer in.Close()
	dir, err := audibleDir(owner)
	if err != nil {
		return err
	}
	if err = os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	random := make([]byte, 16)
	if _, err = rand.Read(random); err != nil {
		return err
	}
	key := hex.EncodeToString(random)
	filePath := filepath.Join(dir, key)
	out, err := os.OpenFile(filePath, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	keep := false
	defer func() {
		if !keep {
			_ = os.Remove(filePath)
		}
	}()
	_, copyErr := io.Copy(out, in)
	closeErr := out.Close()
	if copyErr != nil {
		return copyErr
	}
	if closeErr != nil {
		return closeErr
	}
	if research.NarrationIdentity() != audioKey {
		return fmt.Errorf("narration changed during copy")
	}
	if id != 0 {
		result, err := conn.Exec(`UPDATE audibles SET storage_key=?,source_audio_key=?,narrated_text=? WHERE id=? AND source_audio_key=?`, key, audioKey, narratedText, id, existingKey)
		if err != nil {
			return err
		}
		n, err := result.RowsAffected()
		if err != nil || n != 1 {
			return fmt.Errorf("narration changed concurrently")
		}
		keep = true
		_ = os.Remove(filepath.Join(dir, oldStorage))
		return nil
	}
	var materialValue any
	if material == "book" || material == "article" || material == "blog" {
		materialValue = material
	}
	var subjectValue any
	if subject.Valid {
		subjectValue = subject.Int64
	}
	tx, err := conn.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	result, err := tx.Exec(`INSERT INTO audibles (user_id,title,author,material_type,subject_id,source_virtual_id,source_audio_key,storage_key,media_type,narrated_text) SELECT ?,?,author,?,?,?,?,?,'audio/mpeg',? FROM courses WHERE id=? AND user_id=?`, owner, title, materialValue, subjectValue, courseID, audioKey, key, narratedText, courseID, owner)
	if err != nil {
		return err
	}
	id, err = result.LastInsertId()
	if err != nil {
		return err
	}
	if _, err := garden.EnsureNumeric(context.Background(), tx, int64(owner), "zapohteh", "audible", id); err != nil {
		return err
	}
	if _, err = tx.Exec(`INSERT INTO audible_subject_memberships(user_id,audible_id,subject_id) SELECT ?,?,cs.subject_id FROM course_subjects cs JOIN subjects s ON s.id=cs.subject_id AND s.user_id=? WHERE cs.course_id=?`, owner, id, owner, courseID); err != nil {
		return err
	}
	var groupID int64
	var existing sql.NullInt64
	err = tx.QueryRow(`SELECT id,audible_id FROM content_links WHERE virtual_id=? FOR UPDATE`, courseID).Scan(&groupID, &existing)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if groupID == 0 {
		_, err = tx.Exec(`INSERT INTO content_links (user_id,virtual_id,audible_id) VALUES (?,?,?)`, owner, courseID, id)
	} else if !existing.Valid {
		_, err = tx.Exec(`UPDATE content_links SET audible_id=? WHERE id=? AND user_id=?`, id, groupID, owner)
	} else {
		// Preserve an existing explicit relationship; the new narration remains
		// independently accessible until the owner resolves the conflict.
		log.Printf("Virtual %d already has a linked audible; narration audible %d was not linked", courseID, id)
	}
	if err != nil {
		return err
	}
	if groupID == 0 || !existing.Valid {
		if err = models.ReconcileLinkedStatus(context.Background(), tx, owner, "virtual", courseID); err != nil {
			return err
		}
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	keep = true
	return nil
}

func StartAudibleNarrationRecovery() {
	go func() {
		for {
			syncNarratedAudibles()
			time.Sleep(time.Minute)
		}
	}()
}
