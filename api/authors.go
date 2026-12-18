package api

import (
	"net/http"
	"strings"
	"unicode/utf8"
)

func SearchAuthors(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	query := strings.TrimSpace(r.URL.Query().Get("q"))
	if utf8.RuneCountInString(query) > 500 {
		sendJobResponse(w, http.StatusBadRequest, nil, "Author search is too long")
		return
	}
	names := []string{}
	if query != "" {
		rows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), `SELECT name FROM authors WHERE user_id=? AND LOCATE(? COLLATE utf8mb4_0900_as_ci, name)>0 ORDER BY name LIMIT 20`, libraryUser(r), query)
		if err != nil {
			sendJobResponse(w, http.StatusInternalServerError, nil, "Could not search authors")
			return
		}
		defer rows.Close()
		for rows.Next() {
			var name string
			if err := rows.Scan(&name); err != nil {
				sendJobResponse(w, http.StatusInternalServerError, nil, "Could not search authors")
				return
			}
			names = append(names, name)
		}
		if err := rows.Err(); err != nil {
			sendJobResponse(w, http.StatusInternalServerError, nil, "Could not search authors")
			return
		}
	}
	sendJobResponse(w, http.StatusOK, names, "")
}
