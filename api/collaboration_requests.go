package api

import (
	"database/sql"
	"fmt"
	"net/http"
	"strings"
	"time"

	"zapohteh/constants"
	"zapohteh/internal/lib"
	"zapohteh/internal/models"
)

// RequestCollaboration uses the active share token to identify the lesson; the
// authenticated user is always the requester. A course lock serializes requests
// with invitations and prevents duplicate notifications and mail.
func RequestCollaboration(w http.ResponseWriter, r *http.Request) {
	user := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	tx, err := RouterConfig.DB.Conn.BeginTx(r.Context(), nil)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not send request")
		return
	}
	defer tx.Rollback()
	var courseID, ownerID int64
	var title, username, accountStatus string
	err = tx.QueryRowContext(r.Context(), `SELECT id,user_id,title FROM courses WHERE share_token=? FOR UPDATE`, strings.TrimSpace(r.PathValue("token"))).Scan(&courseID, &ownerID, &title)
	if err == sql.ErrNoRows {
		sendJobResponse(w, 404, nil, "This share link is invalid or has been disabled")
		return
	}
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not send request")
		return
	}
	// Signup and login can issue tokens for unverified users. Check the current
	// database status separately so an account problem is not reported as a bad link.
	err = tx.QueryRowContext(r.Context(), `SELECT username,status FROM users WHERE id=?`, user.Id).Scan(&username, &accountStatus)
	if err == sql.ErrNoRows {
		sendJobResponse(w, 401, nil, "Your account is no longer available. Please sign in again.")
		return
	}
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not send request")
		return
	}
	if accountStatus == string(models.StatusPending) {
		sendJobResponse(w, 403, nil, "Please verify your email before requesting collaboration.")
		return
	}
	if accountStatus != string(models.StatusActive) {
		sendJobResponse(w, 403, nil, "Your account is not active and cannot request collaboration.")
		return
	}
	if ownerID == int64(user.Id) {
		sendJobResponse(w, 400, nil, "You own this lesson")
		return
	}
	var status string
	err = tx.QueryRowContext(r.Context(), `SELECT status FROM course_collaborators WHERE course_id=? AND user_id=?`, courseID, user.Id).Scan(&status)
	if err != nil && err != sql.ErrNoRows {
		sendJobResponse(w, 500, nil, "Could not send request")
		return
	}
	if status == "pending" || status == "accepted" {
		sendJobResponse(w, 409, nil, "You already have an invitation or access to this lesson")
		return
	}
	status = ""
	err = tx.QueryRowContext(r.Context(), `SELECT status FROM collaboration_requests WHERE course_id=? AND user_id=?`, courseID, user.Id).Scan(&status)
	if err != nil && err != sql.ErrNoRows {
		sendJobResponse(w, 500, nil, "Could not send request")
		return
	}
	if status == "pending" {
		sendJobResponse(w, 200, map[string]string{"message": "Request already sent"}, "")
		return
	}
	_, err = tx.ExecContext(r.Context(), `INSERT INTO collaboration_requests(course_id,user_id) VALUES (?,?) ON DUPLICATE KEY UPDATE status='pending',created_at=CURRENT_TIMESTAMP`, courseID, user.Id)
	if err == nil {
		_, err = tx.ExecContext(r.Context(), `INSERT INTO notifications(user_id,type,course_id,course_title,actor_username) VALUES (?,'collaboration_request',?,?,?)`, ownerID, courseID, title, username)
	}
	if err == nil {
		_, err = tx.ExecContext(r.Context(), `INSERT INTO collaboration_emails(user_id,kind,actor_username,course_title) VALUES (?,'request',?,?)`, ownerID, username, title)
	}
	if err != nil || tx.Commit() != nil {
		sendJobResponse(w, 500, nil, "Could not send request")
		return
	}
	sendJobResponse(w, 200, map[string]string{"message": "Request sent"}, "")
}

// Mail is queued transactionally and retried using the same policy as course emails.
func processCollaborationEmail() error {
	db := RouterConfig.DB.Conn
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var id int64
	err = tx.QueryRow(`SELECT id FROM collaboration_emails WHERE status='pending' AND next_attempt_at<=CURRENT_TIMESTAMP ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED`).Scan(&id)
	if err == sql.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}
	if _, err = tx.Exec(`UPDATE collaboration_emails SET status='sending',attempts=attempts+1 WHERE id=?`, id); err != nil {
		return err
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	var email, firstName, kind, actor, title string
	var attempts int
	err = db.QueryRow(`SELECT u.email,u.first_name,e.kind,e.actor_username,e.course_title,e.attempts FROM collaboration_emails e JOIN users u ON u.id=e.user_id WHERE e.id=?`, id).Scan(&email, &firstName, &kind, &actor, &title, &attempts)
	if err == nil {
		err = lib.NewEmailService().SendCollaborationEmail(email, firstName, kind, actor, title)
	}
	if err != nil {
		status := "pending"
		if attempts >= 3 {
			status = "failed"
		}
		if _, updateErr := db.Exec(`UPDATE collaboration_emails SET status=?,last_error=?,next_attempt_at=? WHERE id=?`, status, err.Error(), time.Now().UTC().Add(5*time.Minute), id); updateErr != nil {
			return updateErr
		}
		return fmt.Errorf("collaboration email %d: %w", id, err)
	}
	_, err = db.Exec(`UPDATE collaboration_emails SET status='sent',last_error='' WHERE id=?`, id)
	return err
}
