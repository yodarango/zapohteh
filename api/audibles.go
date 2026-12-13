package api

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"unicode/utf8"

	"zapohteh/internal/utils"
)

const maxAudibleBytes = 100 << 20

type audible struct {
	ID             int64  `json:"id"`
	Title          string `json:"title"`
	MaterialType   string `json:"materialType"`
	SubjectID      int64  `json:"subjectId"`
	CoverImagePath string `json:"coverImagePath"`
}

func audibleDir(user uint) (string, error) {
	root, err := utils.AttachmentDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(root, fmt.Sprintf("user_%d", user), "audibles"), nil
}

func validAudibleMetadata(a audible) bool {
	return a.Title != "" && utf8.RuneCountInString(a.Title) <= 500 && a.SubjectID > 0 && (a.MaterialType == "book" || a.MaterialType == "article" || a.MaterialType == "blog")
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
		rows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), `SELECT a.id,a.title,COALESCE(a.material_type,''),COALESCE(a.subject_id,0),COALESCE(a.cover_image_path,c.cover_image_path,'') FROM audibles a LEFT JOIN courses c ON c.id=a.source_virtual_id WHERE a.user_id=? ORDER BY a.created_at DESC,a.id DESC`, user)
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not load audibles")
			return
		}
		defer rows.Close()
		items := []audible{}
		for rows.Next() {
			var a audible
			if err = rows.Scan(&a.ID, &a.Title, &a.MaterialType, &a.SubjectID, &a.CoverImagePath); err != nil {
				break
			}
			items = append(items, a)
		}
		if err != nil || rows.Err() != nil {
			sendJobResponse(w, 500, nil, "Could not load audibles")
			return
		}
		sendJobResponse(w, 200, items, "")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxAudibleBytes+(1<<20))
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
	title := strings.TrimSpace(r.FormValue("title"))
	if title == "" {
		name := filepath.Base(strings.ReplaceAll(info.Filename, "\\", "/"))
		title = strings.TrimSpace(strings.Join(strings.Fields(strings.NewReplacer("_", " ", "-", " ").Replace(strings.TrimSuffix(name, filepath.Ext(name)))), " "))
	}
	subject, _ := strconv.ParseInt(r.FormValue("subjectId"), 10, 64)
	a := audible{Title: title, MaterialType: r.FormValue("materialType"), SubjectID: subject}
	if !validAudibleMetadata(a) {
		sendJobResponse(w, 400, nil, "Choose a title, subject, and valid material type")
		return
	}
	var found int
	if err := RouterConfig.DB.Conn.QueryRowContext(r.Context(), "SELECT 1 FROM subjects WHERE id=? AND user_id=?", subject, user).Scan(&found); err != nil {
		sendJobResponse(w, 400, nil, "Subject not found")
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
	result, err := RouterConfig.DB.Conn.ExecContext(r.Context(), `INSERT INTO audibles (user_id,title,material_type,subject_id,storage_key,media_type) VALUES (?,?,?,?,?,?)`, user, a.Title, a.MaterialType, a.SubjectID, key, media)
	if err != nil {
		os.Remove(path)
		sendJobResponse(w, 500, nil, "Could not create audible")
		return
	}
	a.ID, err = result.LastInsertId()
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not create audible")
		return
	}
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
	if !validAudibleMetadata(a) {
		sendJobResponse(w, 400, nil, "Choose a title, subject, and valid material type")
		return
	}
	result, err := RouterConfig.DB.Conn.ExecContext(r.Context(), `UPDATE audibles SET title=?,material_type=?,subject_id=? WHERE id=? AND user_id=? AND EXISTS (SELECT 1 FROM subjects WHERE id=? AND user_id=?)`, a.Title, a.MaterialType, a.SubjectID, id, user, a.SubjectID, user)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not update audible")
		return
	}
	count, err := result.RowsAffected()
	if err != nil || count == 0 {
		sendJobResponse(w, 404, nil, "Audible or subject not found")
		return
	}
	a.ID = id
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
