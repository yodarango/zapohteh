package api

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"zapohteh/constants"
	"zapohteh/internal/models"
)

type audioContext struct {
	userID    uint
	courseID  int
	audibleID int64
	topic     string
	author    string
	research  models.Research
	key       string
	cover     string
	hasText   bool
}

func (ctx *audioContext) target() (string, string, string, any) {
	if ctx.audibleID != 0 {
		return "audible_bookmarks", "audible_progress", "audible_id", ctx.audibleID
	}
	return "audio_bookmarks", "audio_progress", "course_id", ctx.courseID
}

func resolveAudio(w http.ResponseWriter, r *http.Request) *audioContext {
	user, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		sendJobResponse(w, http.StatusUnauthorized, nil, "Authentication required")
		return nil
	}
	if rawID := r.URL.Query().Get("audibleId"); rawID != "" {
		id, err := strconv.ParseInt(rawID, 10, 64)
		if err != nil || id <= 0 || r.URL.Query().Get("topic") != "" {
			sendJobResponse(w, http.StatusNotFound, nil, "Audible not found")
			return nil
		}
		ctx := &audioContext{userID: user.Id, audibleID: id}
		err = models.ModelsRepo.DB.Conn.QueryRowContext(r.Context(), `SELECT a.title,a.author,a.storage_key,COALESCE(a.cover_image_path,c.cover_image_path,''),a.narrated_text IS NOT NULL FROM audibles a LEFT JOIN courses c ON c.id=a.source_virtual_id WHERE a.id=? AND a.user_id=?`, id, user.Id).Scan(&ctx.topic, &ctx.author, &ctx.key, &ctx.cover, &ctx.hasText)
		if err != nil {
			if err == sql.ErrNoRows {
				sendJobResponse(w, http.StatusNotFound, nil, "Audible not found")
			} else {
				sendJobResponse(w, http.StatusInternalServerError, nil, "Could not load audible")
			}
			return nil
		}
		return ctx
	}
	topic := r.URL.Query().Get("topic")
	owner, courseID, _, err := models.ResolveCourseAccess(user.Id, topic)
	if err != nil {
		sendJobResponse(w, http.StatusNotFound, nil, "Content not found")
		return nil
	}
	source, err := models.CourseSourceByID(courseID)
	if err != nil || !models.IsVirtualSource(source) {
		sendJobResponse(w, http.StatusNotFound, nil, "Narration not found")
		return nil
	}
	var author string
	_ = models.ModelsRepo.DB.Conn.QueryRowContext(r.Context(), `SELECT COALESCE(author,'') FROM courses WHERE id=?`, courseID).Scan(&author)
	research := models.Research{Title: topic, UserID: owner}
	return &audioContext{userID: user.Id, courseID: courseID, topic: topic, author: author, research: research, key: research.NarrationIdentity()}
}

type audioBookmark struct {
	ID        int64   `json:"id"`
	Position  float64 `json:"position"`
	Label     string  `json:"label"`
	CreatedAt string  `json:"createdAt"`
}

func AudioPlayerHandler(w http.ResponseWriter, r *http.Request) {
	ctx := resolveAudio(w, r)
	if ctx == nil {
		return
	}
	if ctx.key == "" {
		sendJobResponse(w, http.StatusOK, map[string]interface{}{"audioUrl": "", "title": ctx.topic}, "")
		return
	}
	conn := models.ModelsRepo.DB.Conn
	bookmarksTable, progressTable, column, targetID := ctx.target()
	rows, err := conn.QueryContext(r.Context(), `SELECT id, position_seconds, label, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') FROM `+bookmarksTable+` WHERE user_id = ? AND `+column+` = ? AND audio_key = ? ORDER BY position_seconds, id`, ctx.userID, targetID, ctx.key)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load bookmarks")
		return
	}
	defer rows.Close()
	bookmarks := []audioBookmark{}
	for rows.Next() {
		var bookmark audioBookmark
		if err := rows.Scan(&bookmark.ID, &bookmark.Position, &bookmark.Label, &bookmark.CreatedAt); err != nil {
			sendJobResponse(w, 500, nil, "Could not load bookmarks")
			return
		}
		bookmarks = append(bookmarks, bookmark)
	}
	if rows.Err() != nil {
		sendJobResponse(w, 500, nil, "Could not load bookmarks")
		return
	}
	var position float64
	err = conn.QueryRowContext(r.Context(), `SELECT position_seconds FROM `+progressTable+` WHERE user_id = ? AND `+column+` = ? AND audio_key = ?`, ctx.userID, targetID, ctx.key).Scan(&position)
	if err != nil && err != sql.ErrNoRows {
		sendJobResponse(w, 500, nil, "Could not load listening progress")
		return
	}
	var audioURL, cover string
	if ctx.audibleID != 0 {
		audioURL, cover = fmt.Sprintf("/audibles/%d/audio", ctx.audibleID), ctx.cover
	} else {
		audioURL, cover = ctx.research.NarrationURL(), models.GetCoverImagePath(ctx.research.UserID, ctx.topic)
	}
	sendJobResponse(w, 200, map[string]interface{}{"title": ctx.topic, "author": ctx.author, "audioUrl": audioURL, "audioKey": ctx.key, "coverImagePath": cover, "position": position, "bookmarks": bookmarks, "hasText": ctx.hasText}, "")
}

type audioPositionInput struct {
	AudioKey string  `json:"audioKey"`
	Position float64 `json:"position"`
	Label    string  `json:"label"`
}

func readAudioPosition(w http.ResponseWriter, r *http.Request, ctx *audioContext) (*audioPositionInput, bool) {
	var input audioPositionInput
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&input); err != nil || math.IsNaN(input.Position) || math.IsInf(input.Position, 0) || input.Position < 0 || input.Position > 432000 || utf8.RuneCountInString(input.Label) > 200 {
		sendJobResponse(w, 400, nil, "Invalid audio position or label")
		return nil, false
	}
	if ctx.key == "" || input.AudioKey != ctx.key {
		sendJobResponse(w, 409, nil, "The recording changed. Reload the player.")
		return nil, false
	}
	input.Label = strings.TrimSpace(input.Label)
	return &input, true
}

func AudioBookmarksHandler(w http.ResponseWriter, r *http.Request) {
	ctx := resolveAudio(w, r)
	if ctx == nil {
		return
	}
	conn := models.ModelsRepo.DB.Conn
	bookmarksTable, _, column, targetID := ctx.target()
	if r.Method == http.MethodDelete {
		id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil || id <= 0 {
			sendJobResponse(w, 400, nil, "Invalid bookmark")
			return
		}
		result, err := conn.ExecContext(r.Context(), `DELETE FROM `+bookmarksTable+` WHERE id = ? AND user_id = ? AND `+column+` = ?`, id, ctx.userID, targetID)
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not delete bookmark")
			return
		}
		count, err := result.RowsAffected()
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not delete bookmark")
			return
		}
		if count == 0 {
			sendJobResponse(w, 404, nil, "Bookmark not found")
			return
		}
		sendJobResponse(w, 200, nil, "")
		return
	}
	input, ok := readAudioPosition(w, r, ctx)
	if !ok {
		return
	}
	result, err := conn.ExecContext(r.Context(), `INSERT INTO `+bookmarksTable+` (user_id, `+column+`, audio_key, position_seconds, label) VALUES (?, ?, ?, ?, ?)`, ctx.userID, targetID, ctx.key, input.Position, input.Label)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save bookmark")
		return
	}
	id, err := result.LastInsertId()
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save bookmark")
		return
	}
	sendJobResponse(w, 200, audioBookmark{ID: id, Position: input.Position, Label: input.Label}, "")
}

func AudioProgressHandler(w http.ResponseWriter, r *http.Request) {
	ctx := resolveAudio(w, r)
	if ctx == nil {
		return
	}
	input, ok := readAudioPosition(w, r, ctx)
	if !ok {
		return
	}
	_, progressTable, column, targetID := ctx.target()
	query := `INSERT INTO ` + progressTable + ` (user_id, ` + column + `, audio_key, position_seconds) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE position_seconds = VALUES(position_seconds), updated_at = CURRENT_TIMESTAMP`
	if ctx.audibleID != 0 {
		query = `INSERT INTO audible_progress (user_id,audible_id,audio_key,position_seconds,started_at) VALUES (?,?,?,?,IF(? > 0,CURRENT_TIMESTAMP(6),NULL)) ON DUPLICATE KEY UPDATE started_at=IF(VALUES(position_seconds)>0 AND position_seconds=0,COALESCE(started_at,CURRENT_TIMESTAMP(6)),started_at), position_seconds=VALUES(position_seconds), updated_at=CURRENT_TIMESTAMP`
	}
	args := []any{ctx.userID, targetID, ctx.key, input.Position}
	if ctx.audibleID != 0 {
		args = append(args, input.Position)
	}
	_, err := models.ModelsRepo.DB.Conn.ExecContext(r.Context(), query, args...)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save listening progress")
		return
	}
	sendJobResponse(w, 200, nil, "")
}
