package api

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	"zapohteh/internal/garden"
	"zapohteh/internal/utils"
)

const maxTanjreenZip = 150 << 20
const maxTanjreenText = 25 << 20
const maxTanjreenCover = 10 << 20

// readTanjreenEntry verifies the actual decompressed size, not just the ZIP header.
func readTanjreenEntry(entry *zip.File, limit int64) ([]byte, error) {
	if entry == nil || entry.UncompressedSize64 == 0 || entry.UncompressedSize64 > uint64(limit) {
		return nil, fmt.Errorf("missing, empty, or oversized archive file")
	}
	f, err := entry.Open()
	if err != nil {
		return nil, err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, limit+1))
	if err != nil || int64(len(data)) > limit || uint64(len(data)) != entry.UncompressedSize64 {
		return nil, fmt.Errorf("invalid or oversized archive file")
	}
	return data, nil
}

func TanjreenImportHandler(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, maxTanjreenZip+(1<<20))
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		sendJobResponse(w, 400, nil, "Invalid ZIP upload or file exceeds 150 MB")
		return
	}
	defer r.MultipartForm.RemoveAll()
	author := strings.TrimSpace(r.FormValue("author"))
	if utf8.RuneCountInString(author) > 500 {
		sendJobResponse(w, 400, nil, "Author must be at most 500 characters")
		return
	}
	upload, header, err := r.FormFile("file")
	if err != nil {
		sendJobResponse(w, 400, nil, "Choose a Tanjreen ZIP file")
		return
	}
	defer upload.Close()
	if header.Size <= 0 || header.Size > maxTanjreenZip {
		sendJobResponse(w, 400, nil, "ZIP must be no larger than 150 MB")
		return
	}
	z, err := zip.NewReader(upload, header.Size)
	if err != nil || len(z.File) > 100 {
		sendJobResponse(w, 400, nil, "Invalid Tanjreen ZIP")
		return
	}
	entries := map[string]*zip.File{}
	var audio *zip.File
	for _, entry := range z.File {
		name := entry.Name
		if entry.FileInfo().IsDir() {
			continue
		}
		if !entry.Mode().IsRegular() || strings.ContainsAny(name, "\\\x00") || path.Base(name) != name || name == "." || name == ".." {
			sendJobResponse(w, 400, nil, "ZIP must contain regular files in the exported folder")
			return
		}
		key := strings.ToLower(name)
		if entries[key] != nil {
			sendJobResponse(w, 400, nil, "ZIP contains duplicate filenames")
			return
		}
		entries[key] = entry
		switch strings.ToLower(path.Ext(name)) {
		case ".mp3", ".m4a", ".wav", ".ogg", ".flac":
			if audio != nil {
				sendJobResponse(w, 400, nil, "ZIP must contain exactly one audio file")
				return
			}
			audio = entry
		}
	}
	if audio == nil {
		sendJobResponse(w, 400, nil, "ZIP is missing its audio file")
		return
	}
	stem := strings.TrimSuffix(audio.Name, path.Ext(audio.Name))
	find := func(suffix string) *zip.File { return entries[strings.ToLower(stem+suffix)] }
	cover := find(".jpg")
	if cover == nil {
		cover = find(".jpeg")
	}
	if cover == nil {
		cover = find(".png")
	}
	description, err := readTanjreenEntry(find(".description.txt"), 1<<20)
	if err != nil || !utf8.Valid(description) || strings.TrimSpace(string(description)) == "" {
		sendJobResponse(w, 400, nil, "ZIP is missing a valid description; finish Tanjreen enrichment before downloading")
		return
	}
	coverBytes, err := readTanjreenEntry(cover, maxTanjreenCover)
	if err != nil {
		sendJobResponse(w, 400, nil, "ZIP is missing its cover image (maximum 10 MB); finish Tanjreen enrichment first")
		return
	}
	config, format, err := image.DecodeConfig(bytes.NewReader(coverBytes))
	if err != nil || (format != "jpeg" && format != "png") || config.Width <= 0 || config.Height <= 0 || int64(config.Width)*int64(config.Height) > 40000000 {
		sendJobResponse(w, 400, nil, "Cover must be a valid JPEG or PNG image")
		return
	}
	if _, _, err := image.Decode(bytes.NewReader(coverBytes)); err != nil {
		sendJobResponse(w, 400, nil, "Cover must be a valid JPEG or PNG image")
		return
	}
	createVirtual := r.FormValue("createVirtual") == "true"
	original, err := readTanjreenEntry(find(".txt"), maxTanjreenText)
	if err != nil || !utf8.Valid(original) || strings.TrimSpace(string(original)) == "" || bytes.IndexByte(original, 0) >= 0 {
		sendJobResponse(w, 400, nil, "ZIP is missing valid narration text (maximum 25 MB)")
		return
	}
	title := utils.SanitizeFilename(utils.ImportedTitleCase(stem))
	if title == "" || strings.EqualFold(title, "images") {
		sendJobResponse(w, 400, nil, "The audio filename cannot be used as a title")
		return
	}
	user := libraryUser(r)
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Minute)
	defer cancel()
	details := []rune(string(description))
	if len(details) > 6000 {
		details = details[:6000]
	}
	ids, err := classifySubjects(ctx, user, fmt.Sprintf("Book title: %s\nDescription: %s", title, string(details)))
	if err != nil || len(ids) == 0 {
		sendJobResponse(w, 502, nil, "Could not select a subject with AI. Ensure subjects exist and try again.")
		return
	}
	if audio.UncompressedSize64 == 0 || audio.UncompressedSize64 > maxAudibleBytes {
		sendJobResponse(w, 400, nil, "Audio must be no larger than 100 MB")
		return
	}
	audioFile, err := audio.Open()
	if err != nil {
		sendJobResponse(w, 400, nil, "Could not read audio")
		return
	}
	defer audioFile.Close()
	var random [16]byte
	if _, err = rand.Read(random[:]); err != nil {
		sendJobResponse(w, 500, nil, "Storage unavailable")
		return
	}
	key := hex.EncodeToString(random[:])
	dir, err := audibleDir(user)
	if err != nil {
		sendJobResponse(w, 500, nil, "Storage unavailable")
		return
	}
	if err = os.MkdirAll(dir, 0700); err != nil {
		sendJobResponse(w, 500, nil, "Storage unavailable")
		return
	}
	audioPath := filepath.Join(dir, key)
	out, err := os.OpenFile(audioPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not store audio")
		return
	}
	keep := false
	defer func() {
		if !keep {
			_ = os.Remove(audioPath)
		}
	}()
	first := make([]byte, 512)
	n, readErr := io.ReadFull(audioFile, first)
	media := audibleMediaType(first[:n])
	if (readErr != nil && readErr != io.ErrUnexpectedEOF) || media == "" {
		out.Close()
		sendJobResponse(w, 400, nil, "Unsupported audio file")
		return
	}
	_, err = out.Write(first[:n])
	var copied int64
	if err == nil {
		copied, err = io.Copy(out, io.LimitReader(audioFile, maxAudibleBytes-int64(n)+1))
	}
	closeErr := out.Close()
	if err != nil || closeErr != nil || uint64(copied+int64(n)) != audio.UncompressedSize64 {
		sendJobResponse(w, 400, nil, "Invalid or oversized audio")
		return
	}
	ext := ".jpg"
	if format == "png" {
		ext = ".png"
	}
	coverDir := filepath.Join(utils.UserImageDir(user), "audibles")
	if err = os.MkdirAll(coverDir, 0755); err != nil {
		sendJobResponse(w, 500, nil, "Could not store cover")
		return
	}
	coverPath := filepath.Join(coverDir, key+ext)
	if err = os.WriteFile(coverPath, coverBytes, 0644); err != nil {
		sendJobResponse(w, 500, nil, "Could not store cover")
		return
	}
	defer func() {
		if !keep {
			_ = os.Remove(coverPath)
		}
	}()
	coverURL := fmt.Sprintf("/data/user_%d/images/audibles/%s%s", user, key, ext)
	tx, err := libraryTransaction(r)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not create audible")
		return
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(r.Context(), `INSERT INTO audibles (user_id,title,author,material_type,subject_id,storage_key,media_type,cover_image_path,narrated_text) VALUES (?,?,?,'book',?,?,?,?,?)`, user, title, author, ids[0], key, media, coverURL, string(original))
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not create audible")
		return
	}
	id, err := res.LastInsertId()
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not create audible")
		return
	}
	if _, err := garden.EnsureNumeric(r.Context(), tx, int64(user), "zapohteh", "audible", id); err != nil {
		sendJobResponse(w, 500, nil, "Could not create audible")
		return
	}
	if _, err = tx.ExecContext(r.Context(), `INSERT INTO audible_subject_memberships(user_id,audible_id,subject_id) VALUES (?,?,?)`, user, id, ids[0]); err != nil {
		sendJobResponse(w, 500, nil, "Could not save audible subject")
		return
	}
	if err = tx.Commit(); err != nil {
		sendJobResponse(w, 500, nil, "Could not create audible")
		return
	}
	keep = true
	result := map[string]any{"id": id}
	if createVirtual {
		if err := queueTanjreenVirtual(user, id, title, original); err != nil {
			result["warning"] = "Audible saved, but the Virtual could not be queued. Check the Virtual import page and import it separately."
		}
	}
	sendJobResponse(w, 201, result, "")
}

func queueTanjreenVirtual(user uint, audibleID int64, title string, original []byte) error {
	jobUploadMutex.Lock()
	defer jobUploadMutex.Unlock()
	dir, err := jobUploadDir()
	if err != nil {
		return err
	}
	if err = os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	resolved, err := filepath.EvalSymlinks(dir)
	if err != nil {
		return err
	}
	content, err := filepath.Abs(utils.ContentDir())
	if err != nil {
		return err
	}
	if actual, resolveErr := filepath.EvalSymlinks(content); resolveErr == nil {
		content = actual
	}
	rel, err := filepath.Rel(content, resolved)
	if err != nil || rel == "." || (rel != ".." && !strings.HasPrefix(rel, ".."+string(os.PathSeparator))) {
		return fmt.Errorf("upload storage is not configured safely")
	}
	dir = resolved
	file, err := os.CreateTemp(dir, "upload-*.txt")
	if err != nil {
		return err
	}
	uploadPath := file.Name()
	keep := false
	defer func() {
		if !keep {
			_ = os.Remove(uploadPath)
		}
	}()
	_, err = file.Write(original)
	closeErr := file.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	var key [16]byte
	if _, err = rand.Read(key[:]); err != nil {
		return err
	}
	input := courseJobInput{Source: "doc", Title: title, MaterialType: "book", RequestKey: hex.EncodeToString(key[:]), TanjreenAudibleID: audibleID}
	payload, err := json.Marshal(input)
	if err != nil {
		return err
	}
	_, err = RouterConfig.DB.Conn.Exec(`INSERT INTO course_jobs (user_id,request_key,source,title,input_json,upload_path,notify_email) VALUES (?,?,?,?,?,?,?)`, user, input.RequestKey, input.Source, title, string(payload), uploadPath, false)
	if err != nil {
		return err
	}
	keep = true
	return nil
}
