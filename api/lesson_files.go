package api

import (
	"bytes"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"golang.org/x/net/html"
	"zapohteh/constants"
	"zapohteh/internal/imagecompression"
	"zapohteh/internal/models"
	"zapohteh/internal/utils"
)

const maxLessonFile = 50 << 20
const maxHTMLPreview = 5 << 20
const previewCSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; child-src 'none'; object-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'"

var lessonFileID = regexp.MustCompile(`^[a-f0-9]{32}$`)
var lessonFileTypes = map[string]string{
	".pdf": "application/pdf", ".txt": "text/plain", ".md": "text/markdown", ".png": "image/png", ".webp": "image/webp", ".jpeg": "image/jpeg", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".mp3": "audio/mpeg", ".mp4": "video/mp4", ".mov": "video/quicktime", ".html": "text/html", ".htm": "text/html",
}

type lessonFile struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Extension string    `json:"extension"`
	Size      int64     `json:"size"`
	CreatedAt time.Time `json:"createdAt"`
}

func lessonFileAccess(w http.ResponseWriter, r *http.Request) (uint, int, string, bool) {
	user := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	owner, course, role, err := models.ResolveCourseAccess(user.Id, r.URL.Query().Get("topic"))
	if err != nil {
		sendJobResponse(w, 404, nil, "Lesson not found")
		return 0, 0, "", false
	}
	return owner, course, role, true
}

func LessonFilesHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	owner, course, role, ok := lessonFileAccess(w, r)
	if !ok {
		return
	}
	conn := RouterConfig.DB.Conn
	if r.Method == http.MethodGet {
		rows, err := conn.QueryContext(r.Context(), `SELECT id, name, extension, size_bytes, created_at FROM lesson_files WHERE course_id = ? ORDER BY created_at DESC, id`, course)
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not load lesson files")
			return
		}
		defer rows.Close()
		files := []lessonFile{}
		for rows.Next() {
			var f lessonFile
			if err := rows.Scan(&f.ID, &f.Name, &f.Extension, &f.Size, &f.CreatedAt); err != nil {
				sendJobResponse(w, 500, nil, "Could not load lesson files")
				return
			}
			files = append(files, f)
		}
		if rows.Err() != nil {
			sendJobResponse(w, 500, nil, "Could not load lesson files")
			return
		}
		sendJobResponse(w, 200, files, "")
		return
	}
	if role != models.CourseRoleOwner {
		sendJobResponse(w, 403, nil, "Only the lesson owner can upload files")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxLessonFile+(1<<20))
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		if r.MultipartForm != nil {
			r.MultipartForm.RemoveAll()
		}
		sendJobResponse(w, 413, nil, "Upload one file at a time, up to 50 MB")
		return
	}
	defer r.MultipartForm.RemoveAll()
	if len(r.MultipartForm.File) != 1 || len(r.MultipartForm.File["file"]) != 1 {
		sendJobResponse(w, 400, nil, "Choose exactly one file")
		return
	}
	source, header, err := r.FormFile("file")
	if err != nil {
		sendJobResponse(w, 400, nil, "Choose a file")
		return
	}
	defer source.Close()
	name := strings.TrimSpace(header.Filename)
	if name == "" || utf8.RuneCountInString(name) > 255 || strings.ContainsAny(name, "/\\") || strings.IndexFunc(name, unicode.IsControl) >= 0 {
		sendJobResponse(w, 400, nil, "Invalid filename")
		return
	}
	ext := strings.ToLower(filepath.Ext(name))
	if _, supported := lessonFileTypes[ext]; !supported {
		sendJobResponse(w, 400, nil, "This file type is not supported")
		return
	}
	if header.Size <= 0 || header.Size > maxLessonFile {
		sendJobResponse(w, 413, nil, "Files must be nonempty and no larger than 50 MB")
		return
	}
	dir, err := utils.LessonAttachmentDir(owner, course)
	if utils.IsImageExtension(ext) {
		dir, err = utils.LessonImageDir(owner, course), nil
	}
	if err != nil {
		sendJobResponse(w, 500, nil, "Private file storage is not configured correctly")
		return
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		sendJobResponse(w, 500, nil, "Could not prepare file storage")
		return
	}
	var random [16]byte
	if _, err := rand.Read(random[:]); err != nil {
		sendJobResponse(w, 500, nil, "Could not prepare upload")
		return
	}
	id := hex.EncodeToString(random[:])
	path := filepath.Join(dir, id)
	dest, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not store file")
		return
	}
	installed := false
	defer func() {
		if !installed {
			os.Remove(path)
		}
	}()
	size, copyErr := io.Copy(dest, io.LimitReader(source, maxLessonFile+1))
	closeErr := dest.Close()
	if copyErr != nil || closeErr != nil || size != header.Size {
		sendJobResponse(w, 400, nil, "Upload was interrupted")
		return
	}
	if size > maxLessonFile {
		sendJobResponse(w, 413, nil, "File exceeds 50 MB")
		return
	}
	if err := validateLessonFile(path, ext); err != nil {
		sendJobResponse(w, 400, nil, err.Error())
		return
	}
	if ext == ".png" || ext == ".jpg" || ext == ".jpeg" || ext == ".webp" {
		if size > imagecompression.MaxInputSize {
			sendJobResponse(w, 413, nil, "Images must be 10 MiB or smaller")
			return
		}
		data, err := os.ReadFile(path)
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not read uploaded image")
			return
		}
		processed, newExt, preserved, err := imagecompression.Process(r.Context(), data, ext, "attachment")
		if err != nil {
			if errors.Is(err, imagecompression.ErrInvalidImage) {
				sendJobResponse(w, 400, nil, "Invalid image or image exceeds the pixel limit")
			} else {
				sendJobResponse(w, 502, nil, "Could not compress image: "+err.Error())
			}
			return
		}
		if !preserved {
			if err := os.WriteFile(path, processed, 0600); err != nil {
				sendJobResponse(w, 500, nil, "Could not store compressed image")
				return
			}
			base := []rune(strings.TrimSuffix(name, filepath.Ext(name)))
			if maxBase := 255 - utf8.RuneCountInString(newExt); len(base) > maxBase {
				base = base[:maxBase]
			}
			name = string(base) + newExt
			ext, size = newExt, int64(len(processed))
		}
	}
	if utils.IsImageExtension(ext) {
		finalPath := filepath.Join(dir, id+ext)
		if err := os.Rename(path, finalPath); err != nil {
			sendJobResponse(w, 500, nil, "Could not store image")
			return
		}
		path = finalPath
	}
	// Serialize quota checks for this lesson; avoid simultaneous uploads exceeding it.
	tx, err := conn.BeginTx(r.Context(), nil)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save file")
		return
	}
	defer tx.Rollback()
	var locked int
	if err := tx.QueryRowContext(r.Context(), `SELECT id FROM courses WHERE id = ? AND user_id = ? FOR UPDATE`, course, owner).Scan(&locked); err != nil {
		sendJobResponse(w, 404, nil, "Lesson no longer exists")
		return
	}
	var count int
	var used int64
	if err := tx.QueryRowContext(r.Context(), `SELECT COUNT(*), COALESCE(SUM(size_bytes), 0) FROM lesson_files WHERE course_id = ?`, course).Scan(&count, &used); err != nil {
		sendJobResponse(w, 500, nil, "Could not check storage limit")
		return
	}
	if count >= 100 || used+size > 500<<20 {
		sendJobResponse(w, 409, nil, "This lesson has reached its limit of 100 files or 500 MB")
		return
	}
	user := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if _, err := tx.ExecContext(r.Context(), `INSERT INTO lesson_files (id, course_id, uploaded_by, name, extension, size_bytes) VALUES (?, ?, ?, ?, ?, ?)`, id, course, user.Id, name, ext, size); err != nil {
		sendJobResponse(w, 500, nil, "Could not save file metadata")
		return
	}
	if err := tx.Commit(); err != nil {
		sendJobResponse(w, 500, nil, "Could not save file metadata")
		return
	}
	installed = true
	sendJobResponse(w, 201, lessonFile{ID: id, Name: name, Extension: ext, Size: size, CreatedAt: time.Now().UTC()}, "")
}

func validateLessonFile(path, ext string) error {
	f, err := os.Open(path)
	if err != nil {
		return fmt.Errorf("Could not verify upload")
	}
	defer f.Close()
	header := make([]byte, 512)
	n, _ := f.Read(header)
	header = header[:n]
	kind := http.DetectContentType(header)
	valid := true
	switch ext {
	case ".png", ".jpg", ".jpeg", ".webp":
		valid = kind == lessonFileTypes[ext]
	case ".pdf":
		valid = bytes.HasPrefix(header, []byte("%PDF-"))
	case ".mp3":
		valid = n >= 3 && (string(header[:3]) == "ID3" || header[0] == 0xff && header[1]&0xe0 == 0xe0)
	case ".mp4", ".mov":
		valid = n >= 12 && (string(header[4:8]) == "ftyp" || ext == ".mov" && (string(header[4:8]) == "moov" || string(header[4:8]) == "mdat" || string(header[4:8]) == "wide"))
	case ".txt", ".md", ".svg", ".html", ".htm":
		f.Seek(0, io.SeekStart)
		data, e := io.ReadAll(io.LimitReader(f, maxLessonFile+1))
		valid = e == nil && utf8.Valid(data) && !bytes.ContainsRune(data, 0)
	}
	if !valid {
		return fmt.Errorf("File contents do not match the selected type (text files must use UTF-8)")
	}
	return nil
}

func LessonFileHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	owner, course, role, ok := lessonFileAccess(w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if !lessonFileID.MatchString(id) {
		sendJobResponse(w, 404, nil, "File not found")
		return
	}
	var item lessonFile
	err := RouterConfig.DB.Conn.QueryRowContext(r.Context(), `SELECT id, name, extension, size_bytes, created_at FROM lesson_files WHERE id = ? AND course_id = ?`, id, course).Scan(&item.ID, &item.Name, &item.Extension, &item.Size, &item.CreatedAt)
	if err == sql.ErrNoRows {
		sendJobResponse(w, 404, nil, "File not found")
		return
	}
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load file")
		return
	}
	dir, err := utils.LessonAttachmentDir(owner, course)
	if utils.IsImageExtension(item.Extension) {
		dir, err = utils.LessonImageDir(owner, course), nil
		if _, statErr := os.Stat(filepath.Join(dir, id+item.Extension)); os.IsNotExist(statErr) {
			legacyDir, legacyErr := utils.LessonAttachmentDir(owner, course)
			if legacyErr == nil {
				if _, legacyStat := os.Stat(filepath.Join(legacyDir, id)); legacyStat == nil {
					dir = legacyDir
				}
			}
		}
	}
	fileName := id
	if utils.IsImageExtension(item.Extension) && dir == utils.LessonImageDir(owner, course) {
		fileName += item.Extension
	}
	if err != nil {
		sendJobResponse(w, 500, nil, "Private file storage is not configured correctly")
		return
	}
	if r.Method == http.MethodDelete {
		if role != models.CourseRoleOwner {
			sendJobResponse(w, 403, nil, "Only the lesson owner can delete files")
			return
		}
		if err := os.Remove(filepath.Join(dir, fileName)); err != nil && !os.IsNotExist(err) {
			sendJobResponse(w, 500, nil, "Could not delete file")
			return
		}
		if _, err := RouterConfig.DB.Conn.ExecContext(r.Context(), `DELETE FROM lesson_files WHERE id = ? AND course_id = ?`, id, course); err != nil {
			sendJobResponse(w, 500, nil, "Could not delete file metadata")
			return
		}
		sendJobResponse(w, 200, nil, "")
		return
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		sendJobResponse(w, 404, nil, "File is unavailable")
		return
	}
	defer root.Close()
	info, err := root.Lstat(fileName)
	if err != nil || !info.Mode().IsRegular() {
		sendJobResponse(w, 404, nil, "File is unavailable")
		return
	}
	f, err := root.Open(fileName)
	if err != nil {
		sendJobResponse(w, 404, nil, "File is unavailable")
		return
	}
	defer f.Close()
	if r.URL.Query().Get("preview") == "1" {
		if item.Extension != ".html" && item.Extension != ".htm" {
			sendJobResponse(w, 400, nil, "Preview is only available for HTML")
			return
		}
		if info.Size() > maxHTMLPreview {
			sendJobResponse(w, 413, nil, "HTML previews are limited to 5 MB. Download this file instead.")
			return
		}
		doc, err := html.Parse(io.LimitReader(f, maxHTMLPreview+1))
		if err != nil {
			sendJobResponse(w, 400, nil, "Could not read HTML")
			return
		}
		prepareHTMLPreview(doc)
		w.Header().Set("Content-Security-Policy", "sandbox allow-scripts; "+previewCSP)
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		html.Render(w, doc)
		return
	}
	w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'")
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": item.Name}))
	http.ServeContent(w, r, item.Name, info.ModTime(), f)
}

// Put the CSP before any uploaded content when consumed as iframe srcDoc.
// Do not permit declarative navigation or loading a different base URL.
func prepareHTMLPreview(node *html.Node) {
	for child := node.FirstChild; child != nil; {
		next := child.NextSibling
		remove := child.Type == html.ElementNode && child.Data == "base"
		if child.Type == html.ElementNode && child.Data == "meta" {
			for _, a := range child.Attr {
				if strings.EqualFold(a.Key, "http-equiv") {
					remove = true
				}
			}
		}
		if remove {
			node.RemoveChild(child)
		} else {
			if child.Type == html.ElementNode && (child.Data == "a" || child.Data == "area") {
				attrs := child.Attr[:0]
				for _, a := range child.Attr {
					if a.Key != "ping" && a.Key != "target" && (a.Key != "href" || strings.HasPrefix(a.Val, "#")) {
						attrs = append(attrs, a)
					}
				}
				child.Attr = attrs
			}
			prepareHTMLPreview(child)
		}
		child = next
	}
	if node.Type == html.ElementNode && node.Data == "head" {
		meta := &html.Node{Type: html.ElementNode, Data: "meta", Attr: []html.Attribute{{Key: "http-equiv", Val: "Content-Security-Policy"}, {Key: "content", Val: previewCSP}}}
		node.InsertBefore(meta, node.FirstChild)
	}
}
