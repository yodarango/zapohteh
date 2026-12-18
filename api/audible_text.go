package api

import (
	"database/sql"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"
)

const maxNarratedTextBytes = 25 << 20

func readNarratedText(reader io.Reader) (string, error) {
	data, err := io.ReadAll(io.LimitReader(reader, maxNarratedTextBytes+1))
	if err != nil || len(data) > maxNarratedTextBytes || !utf8.Valid(data) || strings.TrimSpace(string(data)) == "" || strings.ContainsRune(string(data), '\x00') {
		return "", fmt.Errorf("narration text must be nonempty UTF-8 and no larger than 25 MB")
	}
	return string(data), nil
}

func fetchNarratedText(request func(string, string, io.Reader) (*http.Response, error), id string) (string, error) {
	response, err := request(http.MethodGet, "/api/narrations/"+id+"/text", nil)
	if err != nil {
		return "", fmt.Errorf("could not download narration text")
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return "", fmt.Errorf("narration text unavailable from Tanjreen (HTTP %d)", response.StatusCode)
	}
	return readNarratedText(response.Body)
}

func AudibleTextHandler(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		sendJobResponse(w, 404, nil, "Audible not found")
		return
	}
	var text *string
	err = RouterConfig.DB.Conn.QueryRowContext(r.Context(), "SELECT narrated_text FROM audibles WHERE id=? AND user_id=?", id, libraryUser(r)).Scan(&text)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && text == nil) {
		sendJobResponse(w, 404, nil, "Narration text not found")
		return
	}
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load narration text")
		return
	}
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="narration.txt"`)
	w.Header().Set("Cache-Control", "no-store")
	_, _ = io.WriteString(w, *text)
}
