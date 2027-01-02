package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"zapohteh/internal/models"
	"zapohteh/internal/utils"
)

type creationStep struct {
	Status string `json:"status"`
	Error  string `json:"error,omitempty"`
	Done   int    `json:"done,omitempty"`
	Total  int    `json:"total,omitempty"`
}

type courseCreationCheckpoint struct {
	Steps              map[string]creationStep     `json:"steps"`
	Title              string                      `json:"title,omitempty"`
	SourceContent      string                      `json:"sourceContent,omitempty"`
	SourceAuthor       string                      `json:"sourceAuthor,omitempty"`
	SourcePages        []string                    `json:"sourcePages,omitempty"`
	SourcePDFPageCount int                         `json:"sourcePDFPageCount,omitempty"`
	CleanContent       string                      `json:"cleanContent,omitempty"`
	CleanPages         []string                    `json:"cleanPages,omitempty"`
	TranslatedContent  string                      `json:"translatedContent,omitempty"`
	WebImages          []models.WebImageCheckpoint `json:"webImages,omitempty"`
	SourceImages       []models.SourceImage        `json:"sourceImages,omitempty"`
	Chapters           []string                    `json:"chapters,omitempty"`
	NeedsReview        bool                        `json:"needsReview,omitempty"`
}

func CourseCreationReviewHandler(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		sendJobResponse(w, 404, nil, "Content not found")
		return
	}
	result, err := RouterConfig.DB.Conn.ExecContext(r.Context(), `UPDATE courses SET review_required=0 WHERE id=? AND user_id=? AND review_required=1 AND NOT EXISTS (SELECT 1 FROM course_jobs j WHERE j.id=courses.creation_job_id AND j.status IN ('queued','running'))`, id, libraryUser(r))
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not mark content reviewed")
		return
	}
	count, err := result.RowsAffected()
	if err != nil || count != 1 {
		sendJobResponse(w, 409, nil, "Content not found, already reviewed, or still being created")
		return
	}
	sendJobResponse(w, 200, map[string]int64{"id": id}, "")
}

// A completed checkpoint is never rerun. Failed steps are retried, and a step
// whose inputs are unavailable remains blocked until its dependencies succeed.
func runCourseJob(id int64, userID uint, input courseJobInput, uploadPath string) error {
	db := RouterConfig.DB.Conn
	var raw string
	if err := db.QueryRow(`SELECT checkpoint_json FROM course_jobs WHERE id=? AND user_id=?`, id, userID).Scan(&raw); err != nil {
		return err
	}
	cp := courseCreationCheckpoint{}
	if err := json.Unmarshal([]byte(raw), &cp); err != nil {
		return err
	}
	if cp.Steps == nil {
		cp.Steps = make(map[string]creationStep)
	}
	var checkpointErr error
	save := func() error {
		encoded, err := json.Marshal(cp)
		if err == nil {
			_, err = db.Exec(`UPDATE course_jobs SET checkpoint_json=?,course_title=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? AND status='running'`, string(encoded), cp.Title, id, userID)
		}
		return err
	}
	progress := func(phase, detail string) {
		_, _ = db.Exec(`UPDATE course_jobs SET phase=?,detail=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?`, phase, detail, id, userID)
	}
	step := func(name, label string, ready bool, action func() error) bool {
		if checkpointErr != nil {
			return false
		}
		if cp.Steps[name].Status == "succeeded" {
			return true
		}
		if !ready {
			if cp.Steps[name].Status != "failed" {
				cp.Steps[name] = creationStep{Status: "blocked"}
			}
			checkpointErr = save()
			return false
		}
		cp.Steps[name] = creationStep{Status: "running"}
		if checkpointErr = save(); checkpointErr != nil {
			return false
		}
		progress(name, label)
		if err := action(); err != nil {
			cp.Steps[name] = creationStep{Status: "failed", Error: err.Error()}
			cp.NeedsReview = true
			checkpointErr = save()
			return false
		}
		cp.Steps[name] = creationStep{Status: "succeeded"}
		checkpointErr = save()
		return checkpointErr == nil
	}
	var selectedStep string
	if err := db.QueryRow(`SELECT detail FROM course_jobs WHERE id=? AND user_id=?`, id, userID).Scan(&selectedStep); err != nil {
		return err
	}
	if selectedStep != "" {
		originalStep := step
		step = func(name, label string, ready bool, action func() error) bool {
			state := cp.Steps[name]
			if state.Status == "failed" && name != selectedStep {
				return false
			}
			return originalStep(name, label, ready, action)
		}
	}
	var importedCover string
	if input.TanjreenAudibleID != 0 {
		if err := db.QueryRow(`SELECT title,material_type,COALESCE(cover_image_path,''),author FROM audibles WHERE id=? AND user_id=?`, input.TanjreenAudibleID, userID).Scan(&input.Title, &input.MaterialType, &importedCover, &input.Author); err != nil {
			return err
		}
		rows, err := db.Query(`SELECT subject_id FROM audible_subject_memberships WHERE user_id=? AND audible_id=? ORDER BY subject_id`, userID, input.TanjreenAudibleID)
		if err != nil {
			return err
		}
		input.SubjectIDs = nil
		for rows.Next() {
			var subject int
			if err = rows.Scan(&subject); err != nil {
				break
			}
			input.SubjectIDs = append(input.SubjectIDs, subject)
		}
		if err == nil {
			err = rows.Err()
		}
		rows.Close()
		if err != nil {
			return err
		}
		input.AutoSubjects = false
	}
	research := models.Research{Title: input.Title, Topic: input.Input, Level: input.Level, Language: input.Language, WritingStyle: input.WritingStyle, SearchWeb: input.SearchWeb, UserID: userID, ReuseCoverDescription: true}
	if cp.Title != "" {
		research.Title = cp.Title
	}
	if input.Source != "ai" {
		research.SourceType = input.Source
	}
	extracted := input.Source == "ai" || step("extract", "Extracting source content", true, func() error {
		var err error
		if input.Source == "doc" {
			var data []byte
			data, err = os.ReadFile(uploadPath)
			if err == nil {
				if input.TanjreenAudibleID != 0 {
					research.SourceContent = string(data)
				} else {
					err = research.ExtractPDFSource(data, progress)
				}
			}
		} else {
			err = research.ExtractWebSource(input.URL, progress)
		}
		if err != nil {
			return err
		}
		if strings.TrimSpace(research.SourceContent) == "" {
			return fmt.Errorf("no content could be extracted from the source")
		}
		if research.Title == "" {
			research.Title = research.SourceTitle
		}
		if research.Title == "" {
			research.Title = titleFromURL(input.URL)
		}
		research.Title = utils.SanitizeFilename(utils.ImportedTitleCase(research.Title))
		if research.Title == "" {
			research.Title = "Imported Lesson"
		}
		cp.Title, cp.SourceContent, cp.SourceAuthor, cp.WebImages = research.Title, research.SourceContent, research.SourceAuthor, research.WebImageCheckpoint()
		cp.SourcePages, cp.SourcePDFPageCount = research.SourcePages, research.SourcePDFPageCount
		return nil
	})
	if input.Source == "ai" && cp.Title == "" {
		cp.Title = research.Title
		checkpointErr = save()
	}
	if input.TranslateTo != "" {
		research.Language = input.TranslateTo
	}
	if cp.Title != "" {
		research.Title = cp.Title
	}
	if input.Source != "ai" {
		research.Topic = research.Title
		research.SourceContent = cp.SourceContent
	}
	reserved := step("reserve", "Reserving content", extracted, func() error {
		var title string
		err := db.QueryRow(`SELECT title FROM courses WHERE creation_job_id=? AND user_id=?`, id, userID).Scan(&title)
		if err == nil {
			if title != cp.Title {
				return fmt.Errorf("reserved content title changed")
			}
			return nil
		}
		if err != sql.ErrNoRows {
			return err
		}
		return models.CreateJobCourse(userID, research.Title, research.Language, input.Source, input.MaterialType, id)
	})
	if reserved && input.Source != "ai" {
		author := strings.TrimSpace(input.Author)
		if author == "" {
			author = strings.TrimSpace(cp.SourceAuthor)
		}
		if len([]rune(author)) <= 500 && author != "" {
			if _, err := db.Exec(`UPDATE courses SET author=? WHERE creation_job_id=? AND user_id=? AND TRIM(author)=''`, author, id, userID); err != nil {
				return err
			}
		}
	}
	if input.Source == "doc" && input.TanjreenAudibleID == 0 {
		step("original", "Saving original PDF", reserved, func() error {
			var count int
			name := input.OriginalFilename
			if name == "" {
				name = research.Title + ".pdf"
			}
			name = sourcePDFFilename(name)
			if err := db.QueryRow(`SELECT COUNT(*) FROM lesson_files f JOIN courses c ON c.id=f.course_id WHERE c.creation_job_id=? AND f.name=? AND f.extension='.pdf'`, id, name).Scan(&count); err != nil {
				return err
			}
			if count > 0 {
				return nil
			}
			file, err := os.Open(uploadPath)
			if err != nil {
				return err
			}
			defer file.Close()
			return saveSourcePDF(context.Background(), userID, research.Title, name, file)
		})
	}
	if input.Source == "web" {
		step("source_images", "Saving source images", reserved && extracted, func() error {
			research.SourceContent = cp.SourceContent
			research.RestoreWebImages(cp.WebImages)
			if err := research.SaveWebSourceImages(progress); err != nil {
				return err
			}
			cp.SourceContent, cp.SourceImages = research.SourceContent, research.SourceImages
			return nil
		})
	}
	research.SourceContent, research.SourceImages = cp.SourceContent, cp.SourceImages
	research.SourcePages, research.SourcePDFPageCount = cp.SourcePages, cp.SourcePDFPageCount
	imagesReady := input.Source != "web" || cp.Steps["source_images"].Status == "succeeded"
	clean := !input.CleanText || step("clean", "Cleaning extracted text", extracted && imagesReady, func() error {
		// PDFs clean page by page so the true page boundaries and per-page text
		// volume are preserved for the e-book reader.
		if input.Source == "doc" && len(cp.SourcePages) > 0 {
			pages := make([]models.VirtualPage, 0, len(cp.SourcePages))
			for i, content := range cp.SourcePages {
				pages = append(pages, models.VirtualPage{PageNumber: i + 1, Content: content})
			}
			cleaned, err := models.CleanVirtualPages(pages, func(done, total int) {
				progress("clean", fmt.Sprintf("Cleaning extracted text (%d of %d pages)", done, total))
				cp.Steps["clean"] = creationStep{Status: "running", Done: done, Total: total}
				_ = save()
			})
			if err != nil {
				return err
			}
			cp.CleanPages = make([]string, len(cleaned))
			for i, page := range cleaned {
				cp.CleanPages[i] = page.Content
			}
			cp.CleanContent = strings.Join(cp.CleanPages, "\n\n")
		} else {
			text, err := models.CleanVirtualText(cp.SourceContent)
			if err != nil {
				return err
			}
			cp.CleanContent = text
		}
		return nil
	})
	if input.CleanText && clean {
		research.SourceContent = cp.CleanContent
		if len(cp.CleanPages) > 0 {
			research.SourcePages = cp.CleanPages
		} else {
			research.SourcePages = nil
		}
	}
	translated := input.TranslateTo == "" || step("translate", "Translating source", extracted && imagesReady && clean, func() error {
		if err := research.TranslateSource(input.TranslateTo, func(i, n int) { progress("translate", fmt.Sprintf("Translating (%d of %d)", i, n)) }); err != nil {
			return err
		}
		cp.TranslatedContent = research.SourceContent
		return nil
	})
	if input.TranslateTo != "" && translated {
		research.SourceContent, research.Language = cp.TranslatedContent, input.TranslateTo
		// Translation reflows the text, so it no longer maps to PDF page
		// boundaries; the e-book reader falls back to section-derived pages.
		research.SourcePages, research.SourcePDFPageCount = nil, 0
		step("language", "Saving translation language", reserved, func() error {
			_, err := db.Exec(`UPDATE courses SET language=? WHERE creation_job_id=?`, input.TranslateTo, id)
			return err
		})
	}
	research.OnChapters = func(items []string) {
		data, _ := json.Marshal(items)
		_, _ = db.Exec(`UPDATE course_jobs SET chapters_json=? WHERE id=?`, string(data), id)
	}
	research.OnChapterDone = func(_ string) {
		rows, err := db.Query(`SELECT ch.title FROM course_chapters ch JOIN courses c ON c.id=ch.course_id WHERE c.creation_job_id=? AND ch.content IS NOT NULL ORDER BY ch.chapter_index`, id)
		if err != nil {
			return
		}
		var done []string
		for rows.Next() {
			var s string
			if rows.Scan(&s) == nil {
				done = append(done, s)
			}
		}
		rows.Close()
		data, _ := json.Marshal(done)
		_, _ = db.Exec(`UPDATE course_jobs SET completed_json=? WHERE id=?`, string(data), id)
	}
	var contentReady bool
	recordCleanup := func() error {
		result, err := db.Exec(`UPDATE courses SET text_cleaned=TRUE WHERE creation_job_id=? AND user_id=?`, id, userID)
		if err != nil {
			return err
		}
		changed, err := result.RowsAffected()
		if err != nil {
			return err
		}
		if changed == 0 {
			var exists bool
			if err := db.QueryRow(`SELECT EXISTS(SELECT 1 FROM courses WHERE creation_job_id=? AND user_id=? AND text_cleaned=TRUE)`, id, userID).Scan(&exists); err != nil {
				return err
			}
			if !exists {
				return fmt.Errorf("could not find the imported Virtual to record cleanup")
			}
		}
		if _, err := db.Exec(`UPDATE virtuals v JOIN courses c ON c.id=v.course_id SET v.text_cleaned=TRUE WHERE c.creation_job_id=? AND c.user_id=?`, id, userID); err != nil {
			return err
		}
		return nil
	}
	if input.Source == "ai" {
		outline := step("outline", "Generating chapter outline", reserved, func() error {
			if err := research.GenerateChapters(); err != nil {
				return err
			}
			cp.Chapters = research.Chapters
			return nil
		})
		research.Chapters = cp.Chapters
		initialized := step("initialize", "Preparing chapter storage", outline, func() error {
			var count int
			if err := db.QueryRow(`SELECT COUNT(*) FROM course_documents d JOIN courses c ON c.id=d.course_id WHERE c.creation_job_id=?`, id).Scan(&count); err != nil {
				return err
			}
			if count > 0 {
				return nil
			}
			return research.WriteChaptersFile()
		})
		if outline && research.OnChapters != nil {
			research.OnChapters(research.Chapters)
		}
		contentReady = step("chapters", "Researching chapters", initialized, research.ElaborateChapters)
		step("bibliography", "Saving bibliography", contentReady, research.WriteBibliography)
	} else {
		research.SkipCoverGeneration = true
		contentReady = step("content", "Saving imported content", reserved && extracted && imagesReady && clean && translated, func() error {
			if err := research.Run(); err != nil {
				return err
			}
			if input.CleanText {
				return recordCleanup()
			}
			return nil
		})
		if len(research.Chapters) == 0 {
			research.Chapters = []string{research.Title}
		}
	}
	if input.CleanText {
		step("clean_status", "Recording cleanup", reserved && clean && contentReady, recordCleanup)
	}
	if input.TanjreenAudibleID != 0 {
		step("cover", "Saving imported cover", reserved, func() error { return models.SetCoverImagePath(userID, research.Title, importedCover) })
	} else {
		coverReady := reserved && extracted && (input.Source != "ai" || cp.Steps["outline"].Status == "succeeded")
		step("cover", "Creating cover", coverReady, research.GenerateCoverImage)
	}
	if len(input.SubjectIDs) > 0 {
		step("manual_subjects", "Saving subjects", reserved, func() error { return models.SetCourseSubjects(userID, research.Title, input.SubjectIDs) })
	}
	if input.AutoSubjects {
		step("subjects", "Selecting subjects with AI", reserved && extracted, func() error {
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
			defer cancel()
			ids, err := classifySubjects(ctx, userID, lessonClassificationDetails(research, input))
			if err != nil {
				return err
			}
			tx, err := db.BeginTx(ctx, nil)
			if err != nil {
				return err
			}
			defer tx.Rollback()
			for _, subjectID := range ids {
				if _, err = tx.ExecContext(ctx, `INSERT IGNORE INTO course_subjects(course_id,subject_id) SELECT c.id,s.id FROM courses c JOIN subjects s ON s.user_id=c.user_id WHERE c.creation_job_id=? AND s.id=?`, id, subjectID); err != nil {
					return err
				}
			}
			return tx.Commit()
		})
	}
	if input.TanjreenAudibleID != 0 {
		step("link", "Linking audible", reserved, func() error {
			tx, err := db.Begin()
			if err != nil {
				return err
			}
			defer tx.Rollback()
			_, err = tx.Exec(`INSERT IGNORE INTO content_links (user_id,virtual_id,audible_id) SELECT ?,c.id,a.id FROM courses c JOIN audibles a ON a.user_id=c.user_id WHERE c.creation_job_id=? AND a.id=?`, userID, id, input.TanjreenAudibleID)
			if err != nil {
				return err
			}
			if err = models.ReconcileLinkedStatus(context.Background(), tx, userID, "audible", input.TanjreenAudibleID); err != nil {
				return err
			}
			return tx.Commit()
		})
	}
	if checkpointErr != nil {
		return checkpointErr
	}
	var failures []string
	for name, state := range cp.Steps {
		if state.Status == "failed" {
			failures = append(failures, name+": "+state.Error)
		}
	}
	if cp.NeedsReview && reserved {
		if _, err := db.Exec(`UPDATE courses SET review_required=1 WHERE creation_job_id=?`, id); err != nil {
			return err
		}
	}
	if len(failures) > 0 {
		return fmt.Errorf("creation steps failed: %s", strings.Join(failures, "; "))
	}
	for name, state := range cp.Steps {
		if state.Status != "succeeded" {
			return fmt.Errorf("creation step %s is %s", name, state.Status)
		}
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.Exec(`UPDATE course_jobs SET status='succeeded',phase='done',detail='',course_title=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`, research.Title, id); err != nil {
		return err
	}
	if !cp.NeedsReview {
		if _, err = tx.Exec(`UPDATE courses SET review_required=0 WHERE creation_job_id=?`, id); err != nil {
			return err
		}
	}
	if input.NotifyEmail {
		if _, err = tx.Exec(`INSERT IGNORE INTO course_job_notifications(job_id) VALUES (?)`, id); err != nil {
			return err
		}
	}
	return tx.Commit()
}
