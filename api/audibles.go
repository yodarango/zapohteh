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
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"zapohteh/internal/garden"
	"zapohteh/internal/models"
	"zapohteh/internal/utils"
)

const maxAudibleBytes = 100 << 20

type audible struct {
	ID                   int64               `json:"id"`
	Title                string              `json:"title"`
	Author               string              `json:"author"`
	AuthorReviewRequired bool                `json:"authorReviewRequired"`
	MaterialType         string              `json:"materialType"`
	SubjectID            int64               `json:"subjectId"`
	SubjectIDs           []int64             `json:"subjectIds"`
	CoverImagePath       string              `json:"coverImagePath"`
	CreatedAt            *time.Time          `json:"createdAt"`
	StartedAt            *time.Time          `json:"startedAt"`
	FinishedAt           *time.Time          `json:"finishedAt"`
	IsRead               bool                `json:"isRead"`
	ListeningStarted     bool                `json:"listeningStarted"`
	PositionSeconds      float64             `json:"positionSeconds"`
	Rating               *float64            `json:"rating"`
	Links                []contentLinkOption `json:"links"`
	DurationSeconds      *float64            `json:"durationSeconds,omitempty"`

	storageKey string
}

var errAudibleSubjects = errors.New("invalid or unavailable subjects")

func audibleDir(user uint) (string, error) {
	root, err := utils.AttachmentDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(root, fmt.Sprintf("user_%d", user), "audibles"), nil
}

func validAudibleMetadata(a audible) bool {
	return a.Title != "" && utf8.RuneCountInString(a.Title) <= 500 && utf8.RuneCountInString(a.Author) <= 500 && (a.MaterialType == "book" || a.MaterialType == "article" || a.MaterialType == "blog")
}

func saveAudibleSubjects(ctx context.Context, tx *sql.Tx, user uint, id int64, ids []int64) error {
	if len(ids) > 500 {
		return errAudibleSubjects
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM audible_subject_memberships WHERE user_id=? AND audible_id=?`, user, id); err != nil {
		return err
	}
	seen := make(map[int64]bool)
	for _, subject := range ids {
		if subject <= 0 {
			return errAudibleSubjects
		}
		if seen[subject] {
			continue
		}
		seen[subject] = true
		result, err := tx.ExecContext(ctx, `INSERT INTO audible_subject_memberships(user_id,audible_id,subject_id) SELECT ?,?,id FROM subjects WHERE id=? AND user_id=?`, user, id, subject, user)
		if err != nil {
			return err
		}
		count, err := result.RowsAffected()
		if err != nil {
			return err
		}
		if count != 1 {
			return errAudibleSubjects
		}
	}
	return nil
}

func audibleMediaType(header []byte) string {
	if len(header) >= 3 && (string(header[:3]) == "ID3" || (header[0] == 0xff && header[1]&0xe0 == 0xe0)) {
		return "audio/mpeg"
	}
	if len(header) >= 12 && string(header[:4]) == "RIFF" && string(header[8:12]) == "WAVE" {
		return "audio/wav"
	}
	if len(header) >= 4 && string(header[:4]) == "OggS" {
		return "audio/ogg"
	}
	if len(header) >= 4 && string(header[:4]) == "fLaC" {
		return "audio/flac"
	}
	if len(header) >= 12 && string(header[4:8]) == "ftyp" && (string(header[8:12]) == "M4A " || string(header[8:12]) == "isom" || string(header[8:12]) == "mp42") {
		return "audio/mp4"
	}
	return ""
}

func AudiblesHandler(w http.ResponseWriter, r *http.Request) {
	user := libraryUser(r)
	w.Header().Set("Cache-Control", "no-store")
	if r.Method == http.MethodGet {
		rows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), `SELECT a.id,a.title,a.author,COALESCE(a.material_type,''),COALESCE(a.subject_id,0),COALESCE(a.cover_image_path,c.cover_image_path,''),a.created_at,(SELECT MIN(p.started_at) FROM audible_progress p WHERE p.user_id=a.user_id AND p.audible_id=a.id),(SELECT s.completed_at FROM asset_read_status s WHERE s.user_id=a.user_id AND s.audible_id=a.id),EXISTS(SELECT 1 FROM asset_read_status s WHERE s.user_id=a.user_id AND s.audible_id=a.id),EXISTS(SELECT 1 FROM audible_progress p WHERE p.user_id=a.user_id AND p.audible_id=a.id AND (p.position_seconds>0 OR p.started_at IS NOT NULL)),COALESCE((SELECT p.position_seconds FROM audible_progress p WHERE p.user_id=a.user_id AND p.audible_id=a.id AND p.audio_key=a.storage_key ORDER BY p.updated_at DESC LIMIT 1),0),(SELECT cr.rating FROM content_reviews cr WHERE cr.user_id=a.user_id AND cr.audible_id=a.id),a.storage_key FROM audibles a LEFT JOIN courses c ON c.id=a.source_virtual_id WHERE a.user_id=? ORDER BY a.created_at DESC,a.id DESC`, user)
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not load audibles")
			return
		}
		items := []audible{}
		for rows.Next() {
			var a audible
			var rating sql.NullFloat64
			if err = rows.Scan(&a.ID, &a.Title, &a.Author, &a.MaterialType, &a.SubjectID, &a.CoverImagePath, &a.CreatedAt, &a.StartedAt, &a.FinishedAt, &a.IsRead, &a.ListeningStarted, &a.PositionSeconds, &rating, &a.storageKey); err != nil {
				break
			}
			if rating.Valid {
				a.Rating = &rating.Float64
			}
			a.AuthorReviewRequired = strings.TrimSpace(a.Author) == ""
			items = append(items, a)
		}
		if err == nil {
			err = rows.Err()
		}
		rows.Close()
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not load audibles")
			return
		}
		membershipRows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), `SELECT audible_id,subject_id FROM audible_subject_memberships WHERE user_id=? ORDER BY subject_id`, user)
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not load audible subjects")
			return
		}
		byID := make(map[int64]int, len(items))
		for i := range items {
			byID[items[i].ID] = i
			items[i].SubjectIDs = []int64{}
		}
		for membershipRows.Next() {
			var id, subject int64
			if err = membershipRows.Scan(&id, &subject); err != nil {
				break
			}
			if index, ok := byID[id]; ok {
				items[index].SubjectIDs = append(items[index].SubjectIDs, subject)
			}
		}
		if err == nil {
			err = membershipRows.Err()
		}
		membershipRows.Close()
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not load audible subjects")
			return
		}
		audibleIDs := make([]int64, 0, len(items))
		for _, item := range items {
			audibleIDs = append(audibleIDs, item.ID)
		}
		links, err := audibleLinkedFormats(r, audibleIDs)
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not load linked content")
			return
		}
		for i := range items {
			if group, ok := links[items[i].ID]; ok {
				items[i].Links = group
			} else {
				items[i].Links = []contentLinkOption{}
			}
		}
		if dir, dirErr := audibleDir(user); dirErr == nil {
			keys := make([]string, 0, len(items))
			for i := range items {
				keys = append(keys, items[i].storageKey)
			}
			durations := audibleDurationsForKeys(r.Context(), dir, keys)
			for i := range items {
				if seconds, ok := durations[items[i].storageKey]; ok {
					value := seconds
					items[i].DurationSeconds = &value
				}
			}
		}
		sendJobResponse(w, 200, items, "")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxAudibleBytes+maxNarratedTextBytes+(1<<20))
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		sendJobResponse(w, 400, nil, "Invalid upload or file exceeds 100 MB")
		return
	}
	defer r.MultipartForm.RemoveAll()
	file, info, err := r.FormFile("file")
	if err != nil {
		sendJobResponse(w, 400, nil, "Choose an audio file")
		return
	}
	defer file.Close()
	if info.Size <= 0 || info.Size > maxAudibleBytes {
		sendJobResponse(w, 413, nil, "Audio must be no larger than 100 MB")
		return
	}
	textFile, _, err := r.FormFile("text")
	if err != nil {
		sendJobResponse(w, 400, nil, "Choose a UTF-8 narration text file")
		return
	}
	defer textFile.Close()
	narratedText, err := readNarratedText(textFile)
	if err != nil {
		sendJobResponse(w, 400, nil, err.Error())
		return
	}
	title := strings.TrimSpace(r.FormValue("title"))
	if title == "" {
		name := filepath.Base(strings.ReplaceAll(info.Filename, "\\", "/"))
		title = strings.TrimSuffix(name, filepath.Ext(name))
	}
	title = utils.ImportedTitleCase(title)
	var subjectIDs []int64
	for _, raw := range r.MultipartForm.Value["subjectIds"] {
		subject, err := strconv.ParseInt(raw, 10, 64)
		if err != nil {
			sendJobResponse(w, 400, nil, "Invalid subject")
			return
		}
		subjectIDs = append(subjectIDs, subject)
	}
	if len(subjectIDs) == 0 && r.FormValue("subjectId") != "" {
		subject, err := strconv.ParseInt(r.FormValue("subjectId"), 10, 64)
		if err != nil {
			sendJobResponse(w, 400, nil, "Invalid subject")
			return
		}
		subjectIDs = append(subjectIDs, subject)
	}
	a := audible{Title: title, Author: strings.TrimSpace(r.FormValue("author")), MaterialType: r.FormValue("materialType"), SubjectIDs: subjectIDs}
	if !validAudibleMetadata(a) {
		sendJobResponse(w, 400, nil, "Choose a title and valid material type; author must be at most 500 characters")
		return
	}
	header := make([]byte, 512)
	n, err := io.ReadFull(file, header)
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) {
		sendJobResponse(w, 400, nil, "Could not read audio")
		return
	}
	media := audibleMediaType(header[:n])
	if media == "" {
		sendJobResponse(w, 400, nil, "Unsupported audio. Choose MP3, WAV, Ogg, FLAC or M4A")
		return
	}
	if _, err = file.Seek(0, io.SeekStart); err != nil {
		sendJobResponse(w, 500, nil, "Could not read audio")
		return
	}
	dir, err := audibleDir(user)
	if err != nil {
		sendJobResponse(w, 500, nil, "Audio storage unavailable")
		return
	}
	if err = os.MkdirAll(dir, 0700); err != nil {
		sendJobResponse(w, 500, nil, "Audio storage unavailable")
		return
	}
	random := make([]byte, 16)
	if _, err = rand.Read(random); err != nil {
		sendJobResponse(w, 500, nil, "Audio storage unavailable")
		return
	}
	key := hex.EncodeToString(random)
	path := filepath.Join(dir, key)
	out, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save audio")
		return
	}
	size, copyErr := io.Copy(out, io.LimitReader(file, maxAudibleBytes+1))
	closeErr := out.Close()
	if copyErr != nil || closeErr != nil || size != info.Size || size > maxAudibleBytes {
		os.Remove(path)
		sendJobResponse(w, 500, nil, "Could not save audio")
		return
	}
	tx, err := libraryTransaction(r)
	if err != nil {
		os.Remove(path)
		sendJobResponse(w, 500, nil, "Could not create audible")
		return
	}
	defer tx.Rollback()
	result, err := tx.ExecContext(r.Context(), `INSERT INTO audibles (user_id,title,author,material_type,storage_key,media_type,narrated_text) VALUES (?,?,?,?,?,?,?)`, user, a.Title, a.Author, a.MaterialType, key, media, narratedText)
	if err != nil {
		os.Remove(path)
		sendJobResponse(w, 500, nil, "Could not create audible")
		return
	}
	a.ID, err = result.LastInsertId()
	if err != nil {
		os.Remove(path)
		sendJobResponse(w, 500, nil, "Could not create audible")
		return
	}
	if _, err = garden.EnsureSource(r.Context(), tx, garden.Identity{UserID: int64(user), App: "zapohteh", SourceType: "audible", SourceKey: strconv.FormatInt(a.ID, 10)}); err != nil {
		os.Remove(path)
		sendJobResponse(w, 500, nil, "Could not create audible")
		return
	}
	if err = saveAudibleSubjects(r.Context(), tx, user, a.ID, subjectIDs); err != nil {
		os.Remove(path)
		if errors.Is(err, errAudibleSubjects) {
			sendJobResponse(w, 400, nil, "Choose up to 500 available subjects")
		} else {
			sendJobResponse(w, 500, nil, "Could not save audible subjects")
		}
		return
	}
	if len(subjectIDs) > 0 {
		a.SubjectID = subjectIDs[0]
		if _, err = tx.ExecContext(r.Context(), `UPDATE audibles SET subject_id=? WHERE id=? AND user_id=?`, a.SubjectID, a.ID, user); err != nil {
			os.Remove(path)
			sendJobResponse(w, 500, nil, "Could not save audible subjects")
			return
		}
	}
	if err = tx.Commit(); err != nil {
		os.Remove(path)
		sendJobResponse(w, 500, nil, "Could not create audible")
		return
	}
	a.AuthorReviewRequired = a.Author == ""
	sendJobResponse(w, 201, a, "")
}

func AudibleHandler(w http.ResponseWriter, r *http.Request) {
	user := libraryUser(r)
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if id <= 0 {
		sendJobResponse(w, 404, nil, "Audible not found")
		return
	}
	if r.Method == http.MethodDelete {
		var key string
		var sourceID sql.NullInt64
		var sourceKey sql.NullString
		tx, err := RouterConfig.DB.Conn.BeginTx(r.Context(), nil)
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not delete audible")
			return
		}
		defer tx.Rollback()
		if err := tx.QueryRowContext(r.Context(), "SELECT storage_key,source_virtual_id,source_audio_key FROM audibles WHERE id=? AND user_id=? FOR UPDATE", id, user).Scan(&key, &sourceID, &sourceKey); err != nil {
			sendJobResponse(w, 404, nil, "Audible not found")
			return
		}
		if sourceID.Valid && sourceKey.Valid {
			if _, err := tx.ExecContext(r.Context(), "INSERT INTO audible_narration_exclusions (virtual_id,audio_key) VALUES (?,?) ON DUPLICATE KEY UPDATE audio_key=VALUES(audio_key)", sourceID.Int64, sourceKey.String); err != nil {
				sendJobResponse(w, 500, nil, "Could not delete audible")
				return
			}
		}
		if err := garden.RetireSource(r.Context(), tx, garden.Identity{UserID: int64(user), App: "zapohteh", SourceType: "audible", SourceKey: strconv.FormatInt(id, 10)}); err != nil {
			sendJobResponse(w, 500, nil, "Could not delete audible")
			return
		}
		if _, err := tx.ExecContext(r.Context(), "DELETE FROM audibles WHERE id=? AND user_id=?", id, user); err != nil {
			sendJobResponse(w, 500, nil, "Could not delete audible")
			return
		}
		if err := tx.Commit(); err != nil {
			sendJobResponse(w, 500, nil, "Could not delete audible")
			return
		}
		if dir, err := audibleDir(user); err == nil {
			_ = os.Remove(filepath.Join(dir, key))
		}
		sendJobResponse(w, 200, nil, "")
		return
	}
	var a audible
	if !libraryJSON(w, r, &a) {
		return
	}
	a.Title = strings.TrimSpace(a.Title)
	a.Author = strings.TrimSpace(a.Author)
	if !validAudibleMetadata(a) {
		sendJobResponse(w, 400, nil, "Choose a title and valid material type; author must be at most 500 characters")
		return
	}
	ids := a.SubjectIDs
	if ids == nil && a.SubjectID > 0 {
		ids = []int64{a.SubjectID}
	}
	tx, err := libraryTransaction(r)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not update audible")
		return
	}
	defer tx.Rollback()
	fileUndo := &models.FileUndo{}
	committed := false
	defer func() {
		if !committed {
			if err := fileUndo.Rollback(); err != nil {
				log.Printf("could not restore linked lesson files: %v", err)
			}
		}
	}()
	var oldTitle, oldAuthor string
	if err = tx.QueryRowContext(r.Context(), `SELECT title,author FROM audibles WHERE id=? AND user_id=? FOR UPDATE`, id, user).Scan(&oldTitle, &oldAuthor); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			sendJobResponse(w, 404, nil, "Audible not found")
		} else {
			sendJobResponse(w, 500, nil, "Could not update audible")
		}
		return
	}
	oldSubjects, err := models.MetadataSubjects(r.Context(), tx, user, "audible", id)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load audible subjects")
		return
	}
	if err = saveAudibleSubjects(r.Context(), tx, user, id, ids); err != nil {
		if errors.Is(err, errAudibleSubjects) {
			sendJobResponse(w, 400, nil, "Choose up to 500 available subjects")
		} else {
			sendJobResponse(w, 500, nil, "Could not save audible subjects")
		}
		return
	}
	var primary any
	a.SubjectID = 0
	if len(ids) > 0 {
		primary = ids[0]
		a.SubjectID = ids[0]
	}
	_, err = tx.ExecContext(r.Context(), `UPDATE audibles SET title=?,author=?,material_type=?,subject_id=? WHERE id=? AND user_id=?`, a.Title, a.Author, a.MaterialType, primary, id, user)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not update audible")
		return
	}
	changes := models.MetadataChanges{}
	if oldTitle != a.Title {
		changes.Title = &a.Title
	}
	if oldAuthor != a.Author {
		changes.Author = &a.Author
	}
	if !models.SameMetadataSubjects(oldSubjects, ids) {
		changes.Subjects = &ids
	}
	if err = models.SyncLinkedMetadata(r.Context(), tx, fileUndo, user, "audible", id, changes); err != nil {
		sendJobResponse(w, 409, nil, "Could not synchronize linked content: "+err.Error())
		return
	}
	if err = tx.Commit(); err != nil {
		sendJobResponse(w, 500, nil, "Could not update audible")
		return
	}
	committed = true
	a.ID = id
	a.AuthorReviewRequired = a.Author == ""
	sendJobResponse(w, 200, a, "")
}

func AudibleAudioHandler(w http.ResponseWriter, r *http.Request) {
	user := libraryUser(r)
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	var key, media string
	if err := RouterConfig.DB.Conn.QueryRowContext(r.Context(), "SELECT storage_key,media_type FROM audibles WHERE id=? AND user_id=?", id, user).Scan(&key, &media); err != nil {
		http.NotFound(w, r)
		return
	}
	if version := r.URL.Query().Get("v"); version != "" && version != key {
		http.Error(w, "The recording changed. Reload the player.", http.StatusConflict)
		return
	}
	dir, err := audibleDir(user)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	f, err := os.Open(filepath.Join(dir, key))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", media)
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	http.ServeContent(w, r, "audio", info.ModTime(), f)
}
