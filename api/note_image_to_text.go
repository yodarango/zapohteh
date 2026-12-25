package api

import (
	"io"
	"net/http"

	"zapohteh/internal/lib"
)

// NoteImageToTextHandler transcribes and corrects a photographed note without saving it.
// The client fills the returned text into its own note draft. It shares the
// excerpt image-to-text concurrency guard so vision calls stay bounded across the app.
func NoteImageToTextHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	user := libraryUser(r)
	if _, loaded := libraryImageToTextRunning.LoadOrStore(user, true); loaded {
		sendJobResponse(w, 429, nil, "An image is already being processed")
		return
	}
	defer libraryImageToTextRunning.Delete(user)
	select {
	case libraryImageToTextSlots <- struct{}{}:
		defer func() { <-libraryImageToTextSlots }()
	default:
		sendJobResponse(w, 429, nil, "Note transcription is busy; please try again")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 11<<20)
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		if r.MultipartForm != nil {
			r.MultipartForm.RemoveAll()
		}
		sendJobResponse(w, 400, nil, "Upload one JPEG or PNG image up to 10 MB")
		return
	}
	defer r.MultipartForm.RemoveAll()
	file, _, err := r.FormFile("file")
	if err != nil {
		sendJobResponse(w, 400, nil, "Choose an image of the note")
		return
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, (10<<20)+1))
	if err != nil {
		sendJobResponse(w, 400, nil, "Could not read image")
		return
	}
	data, err = libraryPNG(data)
	if err != nil {
		sendJobResponse(w, 400, nil, err.Error())
		return
	}
	text, err := lib.NewOpenAIService().NotePhotoImageToText(r.Context(), data, "image/png")
	if err != nil {
		sendJobResponse(w, 502, nil, err.Error())
		return
	}
	sendJobResponse(w, 200, map[string]string{"text": text}, "")
}
