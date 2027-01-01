package models

import (
	"database/sql"
	"fmt"
	"strings"
	"time"

	"zapohteh/internal/utils"
)

// Collaboration roles returned by ResolveCourseAccess.
const (
	CourseRoleOwner        = "owner"
	CourseRoleCollaborator = "collaborator"
)

// UserSearchResult is a single user match for the invite autocomplete.
type UserSearchResult struct {
	ID        int    `json:"id"`
	Username  string `json:"username"`
	FirstName string `json:"firstName"`
	LastName  string `json:"lastName"`
	Avatar    string `json:"avatar"`
}

/**************************************************************************************
* SearchUsers returns up to 8 active users whose username, first name or last name
* contains the query, excluding the requester. Used by the collaborate modal to find
* people to invite.
**************************************************************************************/
func SearchUsers(requesterId uint, query string) ([]UserSearchResult, error) {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return nil, fmt.Errorf("database is not available")
	}
	query = strings.TrimSpace(query)
	if query == "" {
		return []UserSearchResult{}, nil
	}

	like := "%" + query + "%"
	rows, err := ModelsRepo.DB.Conn.Query(`
		SELECT id, username, first_name, last_name, COALESCE(avatar, '')
		FROM users
		WHERE status = 'active' AND id != ?
			AND (username LIKE ? OR first_name LIKE ? OR last_name LIKE ?)
		ORDER BY username
		LIMIT 8
	`, requesterId, like, like, like)
	if err != nil {
		return nil, fmt.Errorf("failed to search users: %w", err)
	}
	defer rows.Close()

	results := []UserSearchResult{}
	for rows.Next() {
		var u UserSearchResult
		if err := rows.Scan(&u.ID, &u.Username, &u.FirstName, &u.LastName, &u.Avatar); err != nil {
			return nil, fmt.Errorf("failed to scan user: %w", err)
		}
		results = append(results, u)
	}
	return results, nil
}

// Collaborator is a single invited or accepted participant of a course.
type Collaborator struct {
	UserID    uint      `json:"userId"`
	Username  string    `json:"username"`
	FirstName string    `json:"firstName"`
	LastName  string    `json:"lastName"`
	Avatar    string    `json:"avatar"`
	Status    string    `json:"status"`
	CreatedAt time.Time `json:"createdAt"`
}

/**************************************************************************************
* InviteCollaborator sends a collaboration request for one of the owner's courses to
* the user with the given username. Re-inviting a user who declined resets the row
* back to pending.
**************************************************************************************/
func InviteCollaborator(ownerId uint, courseTitle, username string) error {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return fmt.Errorf("database is not available")
	}

	// getCourseID errors when the course does not belong to the owner.
	courseId, err := getCourseID(ownerId, courseTitle)
	if err != nil {
		return fmt.Errorf("course not found")
	}

	username = strings.TrimSpace(username)
	if username == "" {
		return fmt.Errorf("username is required")
	}

	var inviteeId uint
	err = ModelsRepo.DB.Conn.QueryRow(
		"SELECT id FROM users WHERE username = ? AND status = 'active'",
		username,
	).Scan(&inviteeId)
	if err == sql.ErrNoRows {
		return fmt.Errorf("no active user found with this username")
	}
	if err != nil {
		return fmt.Errorf("failed to look up user: %w", err)
	}
	if inviteeId == ownerId {
		return fmt.Errorf("you cannot invite yourself")
	}

	tx, err := ModelsRepo.DB.Conn.Begin()
	if err != nil {
		return fmt.Errorf("failed to send invitation: %w", err)
	}
	defer tx.Rollback()
	// Serialize invitations with requests for this course.
	var lockedID int
	if err := tx.QueryRow(`SELECT id FROM courses WHERE id=? AND user_id=? FOR UPDATE`, courseId, ownerId).Scan(&lockedID); err != nil {
		return fmt.Errorf("course not found")
	}
	var existing string
	err = tx.QueryRow(`SELECT status FROM course_collaborators WHERE course_id=? AND user_id=?`, courseId, inviteeId).Scan(&existing)
	if err != nil && err != sql.ErrNoRows {
		return fmt.Errorf("failed to check invitation: %w", err)
	}
	if existing == "pending" || existing == "accepted" {
		return fmt.Errorf("user is already invited or collaborating")
	}
	_, err = tx.Exec(`
		INSERT INTO course_collaborators (course_id, user_id, invited_by, status)
		VALUES (?, ?, ?, 'pending')
		ON DUPLICATE KEY UPDATE
			status = 'pending',
			invited_by = VALUES(invited_by),
			updated_at = CURRENT_TIMESTAMP
	`, courseId, inviteeId, ownerId)
	if err != nil {
		return fmt.Errorf("failed to send invitation: %w", err)
	}
	result, err := tx.Exec(`UPDATE collaboration_requests SET status='invited' WHERE course_id=? AND user_id=? AND status='pending'`, courseId, inviteeId)
	if err != nil {
		return fmt.Errorf("failed to update request: %w", err)
	}
	if count, err := result.RowsAffected(); err != nil {
		return err
	} else if count > 0 {
		if _, err := tx.Exec(`INSERT INTO collaboration_emails(user_id,kind,actor_username,course_title)
			SELECT ?, 'invitation', username, ? FROM users WHERE id=?`, inviteeId, courseTitle, ownerId); err != nil {
			return fmt.Errorf("failed to queue invitation email: %w", err)
		}
	}
	return tx.Commit()
}

/**************************************************************************************
* ListCollaborators returns the pending and accepted collaborators of one of the
* owner's courses.
**************************************************************************************/
func ListCollaborators(ownerId uint, courseTitle string) ([]Collaborator, error) {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return nil, fmt.Errorf("database is not available")
	}

	courseId, err := getCourseID(ownerId, courseTitle)
	if err != nil {
		return nil, fmt.Errorf("course not found")
	}

	rows, err := ModelsRepo.DB.Conn.Query(`
		SELECT cc.user_id, u.username, u.first_name, u.last_name, COALESCE(u.avatar, ''), cc.status, cc.created_at
		FROM course_collaborators cc
		JOIN users u ON u.id = cc.user_id
		WHERE cc.course_id = ? AND cc.status IN ('pending', 'accepted')
		ORDER BY cc.created_at
	`, courseId)
	if err != nil {
		return nil, fmt.Errorf("failed to list collaborators: %w", err)
	}
	defer rows.Close()

	collaborators := []Collaborator{}
	for rows.Next() {
		var c Collaborator
		if err := rows.Scan(&c.UserID, &c.Username, &c.FirstName, &c.LastName, &c.Avatar, &c.Status, &c.CreatedAt); err != nil {
			return nil, fmt.Errorf("failed to scan collaborator: %w", err)
		}
		collaborators = append(collaborators, c)
	}
	return collaborators, nil
}

/**************************************************************************************
* CountCollaborators returns how many pending and accepted collaborators a course has.
**************************************************************************************/
func CountCollaborators(courseId int) (int, error) {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return 0, fmt.Errorf("database is not available")
	}

	var count int
	err := ModelsRepo.DB.Conn.QueryRow(
		`SELECT COUNT(*) FROM course_collaborators WHERE course_id = ? AND status IN ('pending', 'accepted')`,
		courseId,
	).Scan(&count)
	if err != nil {
		return 0, fmt.Errorf("failed to count collaborators: %w", err)
	}
	return count, nil
}

// Invite is a pending collaboration request shown in the invitee's inbox.
type Invite struct {
	ID              int       `json:"id"`
	CourseID        int       `json:"courseId"`
	CourseTitle     string    `json:"courseTitle"`
	InviterUsername string    `json:"inviterUsername"`
	InviterAvatar   string    `json:"inviterAvatar"`
	CreatedAt       time.Time `json:"createdAt"`
}

/**************************************************************************************
* ListPendingInvites returns the collaboration requests waiting for the user's
* response, newest first.
**************************************************************************************/
func ListPendingInvites(userId uint) ([]Invite, error) {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return nil, fmt.Errorf("database is not available")
	}

	rows, err := ModelsRepo.DB.Conn.Query(`
		SELECT cc.id, cc.course_id, c.title, u.username, COALESCE(u.avatar, ''), cc.created_at
		FROM course_collaborators cc
		JOIN courses c ON c.id = cc.course_id
		JOIN users u ON u.id = cc.invited_by
		WHERE cc.user_id = ? AND cc.status = 'pending'
		ORDER BY cc.created_at DESC
	`, userId)
	if err != nil {
		return nil, fmt.Errorf("failed to list invitations: %w", err)
	}
	defer rows.Close()

	invites := []Invite{}
	for rows.Next() {
		var inv Invite
		if err := rows.Scan(&inv.ID, &inv.CourseID, &inv.CourseTitle, &inv.InviterUsername, &inv.InviterAvatar, &inv.CreatedAt); err != nil {
			return nil, fmt.Errorf("failed to scan invitation: %w", err)
		}
		invites = append(invites, inv)
	}
	return invites, nil
}

/**************************************************************************************
* RespondToInvite marks a pending invitation as accepted or declined. Only the
* invitee can respond, and only while the invitation is still pending.
**************************************************************************************/
func RespondToInvite(userId uint, inviteId int, accept bool) error {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return fmt.Errorf("database is not available")
	}

	status := "declined"
	if accept {
		status = "accepted"
	}

	res, err := ModelsRepo.DB.Conn.Exec(`
		UPDATE course_collaborators
		SET status = ?, updated_at = CURRENT_TIMESTAMP
		WHERE id = ? AND user_id = ? AND status = 'pending'
	`, status, inviteId, userId)
	if err != nil {
		return fmt.Errorf("failed to respond to invitation: %w", err)
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return fmt.Errorf("failed to check invitation response: %w", err)
	}
	if affected == 0 {
		return fmt.Errorf("invitation not found")
	}
	return nil
}

/**************************************************************************************
* RemoveCollaborator removes a collaborator (pending or accepted) from one of the
* owner's courses.
**************************************************************************************/
func RemoveCollaborator(ownerId uint, courseTitle string, collaboratorId uint) error {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return fmt.Errorf("database is not available")
	}

	courseId, err := getCourseID(ownerId, courseTitle)
	if err != nil {
		return fmt.Errorf("course not found")
	}

	res, err := ModelsRepo.DB.Conn.Exec(
		"DELETE FROM course_collaborators WHERE course_id = ? AND user_id = ?",
		courseId, collaboratorId,
	)
	if err != nil {
		return fmt.Errorf("failed to remove collaborator: %w", err)
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return fmt.Errorf("failed to check collaborator removal: %w", err)
	}
	if affected == 0 {
		return fmt.Errorf("collaborator not found")
	}
	return nil
}

/**************************************************************************************
* LeaveCourse removes the user's own collaboration from a course they do not own.
**************************************************************************************/
func LeaveCourse(userId uint, courseTitle string) error {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return fmt.Errorf("database is not available")
	}

	res, err := ModelsRepo.DB.Conn.Exec(`
		DELETE FROM course_collaborators
		WHERE user_id = ?
			AND course_id IN (SELECT id FROM courses WHERE title = ? AND user_id != ?)
	`, userId, courseTitle, userId)
	if err != nil {
		return fmt.Errorf("failed to leave course: %w", err)
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return fmt.Errorf("failed to check leave: %w", err)
	}
	if affected == 0 {
		return fmt.Errorf("you are not a collaborator on this course")
	}
	return nil
}

/**************************************************************************************
* ResolveCourseAccess returns the owner's user id, the course id and the caller's role
* ("owner" or "collaborator") for a course title. The caller's own course wins title
* collisions; otherwise an accepted collaboration grants access to the owner's course.
* It returns an error when the caller has no access to any course with this title.
**************************************************************************************/
func ResolveCourseAccess(userId uint, title string) (ownerId uint, courseId int, role string, err error) {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return 0, 0, "", fmt.Errorf("database is not available")
	}

	// own course first: it wins when a collaborated course shares the same title
	err = ModelsRepo.DB.Conn.QueryRow(
		"SELECT id FROM courses WHERE user_id = ? AND title = ?",
		userId, title,
	).Scan(&courseId)
	if err == nil {
		return userId, courseId, CourseRoleOwner, nil
	}
	if err != sql.ErrNoRows {
		return 0, 0, "", fmt.Errorf("failed to resolve course access: %w", err)
	}

	err = ModelsRepo.DB.Conn.QueryRow(`
		SELECT c.user_id, c.id
		FROM courses c
		JOIN course_collaborators cc ON cc.course_id = c.id
		WHERE cc.user_id = ? AND cc.status = 'accepted' AND c.title = ?
	`, userId, title).Scan(&ownerId, &courseId)
	if err == nil {
		return ownerId, courseId, CourseRoleCollaborator, nil
	}
	if err != sql.ErrNoRows {
		return 0, 0, "", fmt.Errorf("failed to resolve course access: %w", err)
	}

	return 0, 0, "", fmt.Errorf("course not found")
}

// NoteWithAuthor is a course note enriched with its author's identity so shared
// lessons can show who wrote each note.
type NoteWithAuthor struct {
	Note
	AuthorUsername string `json:"authorUsername"`
	AuthorAvatar   string `json:"authorAvatar"`
	AuthorName     string `json:"authorName"`
}

/**************************************************************************************
* GetCourseNotesWithAuthors returns every note attached to a course, from all of its
* participants (owner and collaborators), newest first, enriched with the author's
* username, avatar and display name.
**************************************************************************************/
func GetCourseNotesWithAuthors(courseId int, includePrivate bool) ([]NoteWithAuthor, error) {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return nil, fmt.Errorf("database is not available")
	}

	rows, err := ModelsRepo.DB.Conn.Query(`
		SELECT n.id, n.user_id, n.course_id, n.body, n.color, n.comment_text, n.is_private, n.created_at, n.updated_at,
			u.username, COALESCE(u.avatar, ''), u.first_name, u.last_name
		FROM notes n
		JOIN users u ON u.id = n.user_id
		WHERE n.course_id = ?
		  AND (n.is_private = 0 OR ? = 1)
		ORDER BY n.updated_at DESC
	`, courseId, includePrivate)
	if err != nil {
		return nil, fmt.Errorf("failed to load notes: %w", err)
	}
	defer rows.Close()

	notes := []NoteWithAuthor{}
	for rows.Next() {
		var n NoteWithAuthor
		var firstName, lastName string
		if err := rows.Scan(
			&n.ID, &n.UserID, &n.CourseID, &n.Body, &n.Color, &n.Comment, &n.IsPrivate, &n.CreatedAt, &n.UpdatedAt,
			&n.AuthorUsername, &n.AuthorAvatar, &firstName, &lastName,
		); err != nil {
			return nil, fmt.Errorf("failed to scan note: %w", err)
		}
		n.AuthorName = strings.TrimSpace(firstName + " " + lastName)
		notes = append(notes, n)
	}
	return notes, nil
}

/**************************************************************************************
* ListSharedCourses returns the courses that involve other people: the caller's own
* courses that have at least one accepted collaborator (role "owner") and the courses
* owned by others where the caller is an accepted collaborator (role "collaborator",
* with Owner set to the owner's username). Entries are enriched like ListCourses.
**************************************************************************************/
func ListSharedCourses(userId uint) ([]Course, error) {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return nil, fmt.Errorf("database is not available")
	}

	shared := []Course{}

	// (a) my own courses that have at least one accepted collaborator. Reuse
	// ListCourses so these entries are enriched exactly like the courses page.
	ownedTitles := make(map[string]bool)
	rows, err := ModelsRepo.DB.Conn.Query(`
		SELECT DISTINCT c.title
		FROM courses c
		JOIN course_collaborators cc ON cc.course_id = c.id
		WHERE c.user_id = ? AND cc.status = 'accepted'
	`, userId)
	if err != nil {
		return nil, fmt.Errorf("failed to list shared courses: %w", err)
	}
	for rows.Next() {
		var title string
		if err := rows.Scan(&title); err == nil {
			ownedTitles[utils.SanitizeFilename(title)] = true
		}
	}
	rows.Close()

	if len(ownedTitles) > 0 {
		all, err := ListCourses(userId)
		if err != nil {
			return nil, err
		}
		for _, c := range all {
			if ownedTitles[c.ID] {
				c.Role = CourseRoleOwner
				shared = append(shared, c)
			}
		}
	}

	// (b) courses owned by others where I am an accepted collaborator.
	collabRows, err := ModelsRepo.DB.Conn.Query(`
		SELECT c.id, c.user_id, c.title, c.cover_image_path, c.language, c.source, c.material_type, c.created_at, u.username, c.author,
		       COALESCE(v.revision, ''), COALESCE(v.word_index, 0), COALESCE(v.word_count, 0), vs.started_at,
		       (v.course_id IS NOT NULL OR vs.course_id IS NOT NULL), (SELECT completed_at FROM asset_read_status ars WHERE ars.user_id=cc.user_id AND ars.course_id=c.id),
		       (SELECT MIN(started_at) FROM reading_progress rp WHERE rp.user_id=cc.user_id AND rp.course_title=c.title)
		FROM course_collaborators cc
		JOIN courses c ON c.id = cc.course_id
		JOIN users u ON u.id = c.user_id
		LEFT JOIN virtual_checkpoints v ON v.course_id = c.id AND v.user_id = cc.user_id
		LEFT JOIN virtual_start_dates vs ON vs.course_id=c.id AND vs.user_id=cc.user_id
		WHERE cc.user_id = ? AND cc.status = 'accepted'
		ORDER BY c.title
	`, userId)
	if err != nil {
		return nil, fmt.Errorf("failed to list collaborated courses: %w", err)
	}
	defer collabRows.Close()

	// reading progress of the viewing user, keyed by course title
	readIndices := make(map[string][]int)
	lastReadAts := make(map[string]*time.Time)
	progRows, err := ModelsRepo.DB.Conn.Query(
		"SELECT course_title, chapter_index, updated_at FROM reading_progress WHERE user_id = ? AND is_read = 1",
		userId,
	)
	if err == nil {
		defer progRows.Close()
		for progRows.Next() {
			var title string
			var index int
			var lastRead sql.NullTime
			if err := progRows.Scan(&title, &index, &lastRead); err == nil {
				title = utils.SanitizeFilename(title)
				readIndices[title] = append(readIndices[title], index)
				if lastRead.Valid {
					if t := lastRead.Time.UTC(); !t.IsZero() {
						if lastReadAts[title] == nil || t.After(*lastReadAts[title]) {
							lastReadAts[title] = &t
						}
					}
				}
			}
		}
	}

	for collabRows.Next() {
		var databaseID int64
		var (
			ownerId                                 uint
			title                                   string
			cover                                   sql.NullString
			language                                sql.NullString
			source                                  sql.NullString
			materialType                            sql.NullString
			createdAt                               time.Time
			ownerName                               string
			author                                  string
			checkpoint                              VirtualCheckpoint
			startedAt, finishedAt, chapterStartedAt sql.NullTime
			hasCheckpoint                           bool
		)
		if err := collabRows.Scan(&databaseID, &ownerId, &title, &cover, &language, &source, &materialType, &createdAt, &ownerName, &author, &checkpoint.Revision, &checkpoint.WordIndex, &checkpoint.WordCount, &startedAt, &hasCheckpoint, &finishedAt, &chapterStartedAt); err != nil {
			return nil, fmt.Errorf("failed to scan collaborated course: %w", err)
		}

		folderName := utils.SanitizeFilename(title)
		research := Research{UserID: ownerId, Title: title}
		total := research.countVisibleChapters()
		readCount := countVisibleReadChapters(readIndices[folderName], total)
		var completedAt *time.Time
		if total > 0 && readCount == total {
			completedAt = lastReadAts[folderName]
		}

		src := source.String
		if src == "" {
			src = CourseSourceAI
		}
		checkpointPercent := 0
		narrationURL := ""
		displayName := utils.ToTitleCase(folderName)
		if IsVirtualSource(src) {
			checkpointPercent = research.checkpointPercent(checkpoint)
			narrationURL = research.NarrationURL()
			displayName = utils.ImportedTitleCase(folderName)
		}
		if !IsVirtualSource(src) {
			startedAt = chapterStartedAt
		}
		var started, finished *time.Time
		if startedAt.Valid {
			started = &startedAt.Time
		}
		if finishedAt.Valid {
			finished = &finishedAt.Time
		}
		subjects := []Subject{}
		subjectRows, err := ModelsRepo.DB.Conn.Query(`SELECT s.id,s.name,COALESCE(s.description,''),s.color,s.parent_id FROM course_subjects cs JOIN subjects s ON s.id=cs.subject_id WHERE cs.course_id=?`, databaseID)
		if err != nil {
			return nil, err
		}
		for subjectRows.Next() {
			var subject Subject
			if err := subjectRows.Scan(&subject.ID, &subject.Name, &subject.Description, &subject.Color, &subject.ParentID); err != nil {
				subjectRows.Close()
				return nil, err
			}
			subjects = append(subjects, subject)
		}
		if err := subjectRows.Err(); err != nil {
			subjectRows.Close()
			return nil, err
		}
		subjectRows.Close()

		shared = append(shared, Course{
			DatabaseID:           databaseID,
			ID:                   folderName,
			Name:                 displayName,
			CoverImagePath:       cover.String,
			NarrationURL:         narrationURL,
			Language:             language.String,
			Source:               src,
			MaterialType:         materialType.String,
			Author:               author,
			AuthorReviewRequired: IsVirtualSource(src) && strings.TrimSpace(author) == "",
			TotalChapters:        total,
			ReadChapters:         readCount,
			CheckpointPercent:    checkpointPercent,
			WordCount:            research.readableWordCount(),
			CreatedAt:            createdAt,
			LastReadAt:           lastReadAts[folderName],
			CompletedAt:          completedAt,
			StartedAt:            started,
			FinishedAt:           finished,
			IsRead:               finished != nil,
			ReadingStarted:       hasCheckpoint || readCount > 0,
			Subjects:             subjects,
			Role:                 CourseRoleCollaborator,
			Owner:                ownerName,
		})
	}

	ratings, err := courseRatings(userId)
	if err != nil {
		return nil, fmt.Errorf("failed to load course ratings: %w", err)
	}
	for i := range shared {
		if rating, ok := ratings[shared[i].DatabaseID]; ok {
			r := rating
			shared[i].Rating = &r
		}
	}

	return shared, nil
}
