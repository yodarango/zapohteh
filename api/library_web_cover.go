package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode"

	"zapohteh/internal/imagecompression"
)

// Open Library stores cover files on Internet Archive storage servers.
var archiveCoverHost = regexp.MustCompile(`^ia[0-9]+\.us\.archive\.org$`)

// Redirects are restricted to the catalog and its known HTTPS storage hosts.
var libraryCatalogClient = &http.Client{
	Timeout: 30 * time.Second,
	CheckRedirect: func(req *http.Request, via []*http.Request) error {
		host := req.URL.Host
		if len(via) >= 4 || req.URL.Scheme != "https" || req.URL.User != nil || (host != "openlibrary.org" && host != "covers.openlibrary.org" && host != "archive.org" && !archiveCoverHost.MatchString(host)) {
			return fmt.Errorf("unsupported catalog redirect")
		}
		return nil
	},
}

func catalogGet(ctx context.Context, address string, limit int64) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Zapohteh book catalog")
	response, err := libraryCatalogClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("catalog returned HTTP %d", response.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	if err != nil || int64(len(data)) > limit {
		return nil, fmt.Errorf("invalid catalog response")
	}
	return data, nil
}

func catalogWords(value string) string {
	return strings.Join(strings.Fields(strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			return unicode.ToLower(r)
		}
		return ' '
	}, value)), " ")
}

func findBookCover(ctx context.Context, title, author, isbn string) ([]byte, error) {
	if isbn != "" && validLibraryISBN(isbn) {
		data, err := catalogGet(ctx, "https://covers.openlibrary.org/b/isbn/"+url.PathEscape(isbn)+"-L.jpg?default=false", 10<<20)
		if err == nil {
			if png, err := libraryPNG(data); err == nil {
				return png, nil
			}
		}
	}
	query := url.Values{"title": {title}, "author": {author}, "fields": {"title,author_name,cover_i"}, "limit": {"20"}}
	data, err := catalogGet(ctx, "https://openlibrary.org/search.json?"+query.Encode(), 2<<20)
	if err != nil {
		return nil, err
	}
	var result struct {
		Docs []struct {
			Title   string   `json:"title"`
			Authors []string `json:"author_name"`
			Cover   int64    `json:"cover_i"`
		} `json:"docs"`
	}
	if err := json.Unmarshal(data, &result); err != nil {
		return nil, err
	}
	for _, doc := range result.Docs {
		if doc.Cover <= 0 || catalogWords(doc.Title) != catalogWords(title) {
			continue
		}
		matched := false
		for _, name := range doc.Authors {
			if n, a := catalogWords(name), catalogWords(author); n != "" && a != "" && (n == a || strings.Contains(a, n) || strings.Contains(n, a)) {
				matched = true
				break
			}
		}
		if !matched {
			continue
		}
		data, err := catalogGet(ctx, "https://covers.openlibrary.org/b/id/"+strconv.FormatInt(doc.Cover, 10)+"-L.jpg?default=false", 10<<20)
		if err == nil {
			if png, err := libraryPNG(data); err == nil {
				return png, nil
			}
		}
	}
	return nil, fmt.Errorf("no matching catalog cover found")
}

func LibraryBookWebCoverHandler(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		sendJobResponse(w, 404, nil, "Book not found")
		return
	}
	user := libraryUser(r)
	var title, author, isbn, original, cover string
	err = RouterConfig.DB.Conn.QueryRowContext(r.Context(), `SELECT title,author,isbn,COALESCE(original_image_id,''),COALESCE(cover_image_id,'') FROM books WHERE id=? AND user_id=? AND review_required=1`, id, user).Scan(&title, &author, &isbn, &original, &cover)
	if err != nil {
		sendJobResponse(w, 404, nil, "Book not found")
		return
	}
	if original != "" && original == cover {
		sendJobResponse(w, 200, map[string]string{"id": original}, "")
		return
	}
	if original != "" || cover != "" {
		sendJobResponse(w, 409, nil, "Book already has a cover")
		return
	}
	data, err := findBookCover(r.Context(), title, author, isbn)
	if err != nil {
		sendJobResponse(w, 502, nil, "No matching web cover was available; add one manually")
		return
	}
	data, _, _, err = imagecompression.Process(r.Context(), data, ".png", "attachment")
	if err != nil {
		sendJobResponse(w, 502, nil, "Could not compress the web cover")
		return
	}
	imageID, err := storeLibraryImage(r, data, "photo")
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not store the web cover")
		return
	}
	result, err := RouterConfig.DB.Conn.ExecContext(r.Context(), `UPDATE books SET original_image_id=?,cover_image_id=? WHERE id=? AND user_id=? AND review_required=1 AND original_image_id IS NULL AND cover_image_id IS NULL AND title=? AND author=? AND isbn=?`, imageID, imageID, id, user, title, author, isbn)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not attach the web cover")
		return
	}
	if count, _ := result.RowsAffected(); count != 1 {
		sendJobResponse(w, 409, nil, "Book or cover changed while looking up the image")
		return
	}
	sendJobResponse(w, 200, map[string]string{"id": imageID}, "")
}

func LibraryBookReconstructedCoverHandler(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		sendJobResponse(w, 404, nil, "Book not found")
		return
	}
	var input struct {
		ImageID         string `json:"imageId"`
		OriginalImageID string `json:"originalImageId"`
	}
	if !libraryJSON(w, r, &input) {
		return
	}
	user := libraryUser(r)
	tx, err := libraryTransaction(r)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save reconstructed cover")
		return
	}
	defer tx.Rollback()
	var kind string
	err = tx.QueryRowContext(r.Context(), `SELECT kind FROM library_images WHERE id=? AND user_id=?`, input.ImageID, user).Scan(&kind)
	if err == sql.ErrNoRows || (err == nil && kind != "reconstructed" && kind != "artistic") {
		sendJobResponse(w, 400, nil, "Generated cover not found")
		return
	}
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save reconstructed cover")
		return
	}
	var currentCover, originalCover string
	err = tx.QueryRowContext(r.Context(), `SELECT COALESCE(cover_image_id,''),COALESCE(original_image_id,'') FROM books WHERE id=? AND user_id=? AND review_required=1 FOR UPDATE`, id, user).Scan(&currentCover, &originalCover)
	if err != nil {
		sendJobResponse(w, 404, nil, "Book not found or already reviewed")
		return
	}
	if originalCover == input.OriginalImageID && currentCover == input.ImageID {
		sendJobResponse(w, 200, map[string]string{"id": input.ImageID}, "")
		return
	}
	result, err := tx.ExecContext(r.Context(), `UPDATE books SET cover_image_id=? WHERE id=? AND user_id=? AND COALESCE(original_image_id,'')=? AND COALESCE(cover_image_id,'')=?`, input.ImageID, id, user, input.OriginalImageID, input.OriginalImageID)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save reconstructed cover")
		return
	}
	if count, _ := result.RowsAffected(); count != 1 {
		sendJobResponse(w, 409, nil, "Book or cover changed during reconstruction")
		return
	}
	if err := tx.Commit(); err != nil {
		sendJobResponse(w, 500, nil, "Could not save reconstructed cover")
		return
	}
	sendJobResponse(w, 200, map[string]string{"id": input.ImageID}, "")
}
