package api

import (
	"database/sql"
	"net/http"
	"sort"
	"strconv"
	"time"

	"zapohteh/internal/models"
)

// homeContinueItem is one row of the home screen's "continue" list. It carries
// just enough to render a thumbnail, title, author, and progress, and to link
// back to the owning content page. Progress is computed server-side for books,
// courses and Virtuals; Audibles ship their raw position and probed duration.
type homeContinueItem struct {
	Kind            string     `json:"kind"`
	ID              string     `json:"id"`
	Title           string     `json:"title"`
	Author          string     `json:"author"`
	Source          string     `json:"source,omitempty"`
	CoverImageID    string     `json:"coverImageId,omitempty"`
	CoverImagePath  string     `json:"coverImagePath,omitempty"`
	Progress        int        `json:"progress"`
	PositionSeconds float64    `json:"positionSeconds,omitempty"`
	DurationSeconds *float64   `json:"durationSeconds,omitempty"`
	LastAccessedAt  *time.Time `json:"lastAccessedAt"`

	storageKey string
}

// HomeContinueHandler returns everything the current user has marked as in
// progress across books, courses, Virtuals and Audibles, ordered by the most
// recent activity first.
func HomeContinueHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	user := libraryUser(r)
	items := make([]homeContinueItem, 0, 16)

	// Books: started reading but not marked complete.
	bookRows, err := RouterConfig.DB.Conn.QueryContext(r.Context(),
		`SELECT b.id, b.title, b.author, COALESCE(b.cover_image_id,''),
		        b.current_page, b.total_pages, b.updated_at
		 FROM books b
		 LEFT JOIN asset_read_status ars ON ars.user_id=b.user_id AND ars.book_id=b.id
		 WHERE b.user_id=? AND b.review_required=0 AND b.reading_started=1 AND ars.completed_at IS NULL`,
		user)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load books in progress")
		return
	}
	for bookRows.Next() {
		var it homeContinueItem
		var id int64
		var currentPage int
		var totalPages sql.NullInt64
		var accessed time.Time
		if err := bookRows.Scan(&id, &it.Title, &it.Author, &it.CoverImageID, &currentPage, &totalPages, &accessed); err != nil {
			bookRows.Close()
			sendJobResponse(w, 500, nil, "Could not load books in progress")
			return
		}
		it.Kind = "book"
		it.ID = strconv.FormatInt(id, 10)
		it.Progress = 0
		if totalPages.Valid && totalPages.Int64 > 0 {
			if int64(currentPage) > totalPages.Int64 {
				currentPage = int(totalPages.Int64)
			}
			it.Progress = int((int64(currentPage)*100 + totalPages.Int64/2) / totalPages.Int64)
		}
		at := accessed
		it.LastAccessedAt = &at
		items = append(items, it)
	}
	if err := bookRows.Err(); err != nil {
		bookRows.Close()
		sendJobResponse(w, 500, nil, "Could not load books in progress")
		return
	}
	bookRows.Close()

	// Audibles: started listening but not marked complete.
	audibleRows, err := RouterConfig.DB.Conn.QueryContext(r.Context(),
		`SELECT a.id, a.title, a.author, COALESCE(a.cover_image_path,''),
		        COALESCE((SELECT p.position_seconds FROM audible_progress p
		                  WHERE p.user_id=a.user_id AND p.audible_id=a.id AND p.audio_key=a.storage_key
		                  ORDER BY p.updated_at DESC LIMIT 1), 0),
		        COALESCE((SELECT MAX(p.updated_at) FROM audible_progress p
		                  WHERE p.user_id=a.user_id AND p.audible_id=a.id), a.created_at), a.storage_key
		 FROM audibles a
		 LEFT JOIN asset_read_status ars ON ars.user_id=a.user_id AND ars.audible_id=a.id
		 WHERE a.user_id=? AND ars.completed_at IS NULL
		   AND EXISTS (SELECT 1 FROM audible_progress p
		               WHERE p.user_id=a.user_id AND p.audible_id=a.id
		                 AND (p.position_seconds>0 OR p.started_at IS NOT NULL))`,
		user)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load audibles in progress")
		return
	}
	for audibleRows.Next() {
		var it homeContinueItem
		var id int64
		var accessed time.Time
		if err := audibleRows.Scan(&id, &it.Title, &it.Author, &it.CoverImagePath, &it.PositionSeconds, &accessed, &it.storageKey); err != nil {
			audibleRows.Close()
			sendJobResponse(w, 500, nil, "Could not load audibles in progress")
			return
		}
		it.Kind = "audible"
		it.ID = strconv.FormatInt(id, 10)
		it.Progress = 0
		at := accessed
		it.LastAccessedAt = &at
		items = append(items, it)
	}
	if err := audibleRows.Err(); err != nil {
		audibleRows.Close()
		sendJobResponse(w, 500, nil, "Could not load audibles in progress")
		return
	}
	audibleRows.Close()

	// Courses and Virtuals share the course table; classify by source. The
	// chapter-based last-read timestamp comes from ListCourses, while Virtual
	// checkpoints keep their own updated_at.
	courses, err := models.ListCourses(user)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load reading progress")
		return
	}
	checkpointAts := map[int64]time.Time{}
	cpRows, err := RouterConfig.DB.Conn.QueryContext(r.Context(),
		`SELECT course_id, MAX(updated_at) FROM virtual_checkpoints WHERE user_id=? GROUP BY course_id`, user)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load reading progress")
		return
	}
	for cpRows.Next() {
		var id int64
		var at time.Time
		if err := cpRows.Scan(&id, &at); err != nil {
			cpRows.Close()
			sendJobResponse(w, 500, nil, "Could not load reading progress")
			return
		}
		checkpointAts[id] = at
	}
	if err := cpRows.Err(); err != nil {
		cpRows.Close()
		sendJobResponse(w, 500, nil, "Could not load reading progress")
		return
	}
	cpRows.Close()

	for _, course := range courses {
		if !course.ReadingStarted || course.IsRead {
			continue
		}
		virtual := models.IsVirtualSource(course.Source)
		kind := "course"
		if virtual {
			kind = "virtual"
		}
		progress := course.CheckpointPercent
		var accessed *time.Time
		if virtual {
			if at, ok := checkpointAts[course.DatabaseID]; ok {
				value := at
				accessed = &value
			} else {
				accessed = course.StartedAt
			}
		} else {
			if course.TotalChapters > 0 {
				progress = int((course.ReadChapters*100 + course.TotalChapters/2) / course.TotalChapters)
			}
			accessed = course.LastReadAt
			if accessed == nil {
				accessed = course.StartedAt
			}
		}
		if accessed == nil {
			created := course.CreatedAt
			accessed = &created
		}
		items = append(items, homeContinueItem{
			Kind:           kind,
			ID:             course.ID,
			Title:          course.Name,
			Author:         course.Author,
			Source:         course.Source,
			CoverImagePath: course.CoverImagePath,
			Progress:       progress,
			LastAccessedAt: accessed,
		})
	}

	sort.SliceStable(items, func(i, j int) bool {
		a, b := items[i].LastAccessedAt, items[j].LastAccessedAt
		if a == nil && b == nil {
			return false
		}
		if a == nil {
			return false
		}
		if b == nil {
			return true
		}
		return a.After(*b)
	})

	if dir, dirErr := audibleDir(user); dirErr == nil {
		keys := make([]string, 0, len(items))
		for i := range items {
			if items[i].Kind == "audible" && items[i].storageKey != "" {
				keys = append(keys, items[i].storageKey)
			}
		}
		durations := audibleDurationsForKeys(r.Context(), dir, keys)
		for i := range items {
			if items[i].Kind != "audible" {
				continue
			}
			if seconds, ok := durations[items[i].storageKey]; ok {
				value := seconds
				items[i].DurationSeconds = &value
			}
		}
	}

	sendJobResponse(w, 200, items, "")
}
