package imagecompression

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

const MaxInputSize = 10 << 20
const maxCompressionOutputSize = 20 << 20

var ErrInvalidImage = errors.New("invalid image")

var compressionPresets = map[string]struct {
	quality int
	size    int
}{
	"cover":      {quality: 80, size: 1600},
	"emoji":      {quality: 85, size: 512},
	"attachment": {quality: 88},
}

// Do not follow redirects: the bearer token and image must not reach another host.
var compressionClient = &http.Client{
	Timeout: 30 * time.Second,
	CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	},
}

func Config() (*url.URL, string, error) {
	rawURL := strings.TrimSpace(os.Getenv("MORAH_URL"))
	key := strings.TrimSpace(os.Getenv("MORAH_API_KEY"))
	u, err := url.Parse(rawURL)
	if err != nil || u == nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || key == "" || strings.ContainsAny(key, " \t\r\n") {
		return nil, "", errors.New("image compression service is not configured")
	}
	u.Path = strings.TrimRight(u.Path, "/") + "/compress"
	u.RawPath = ""
	return u, key, nil
}

// Inspect container chunks without decoding pixels. Morah otherwise only keeps
// the first frame of animated PNG and WebP images.
func AnimationPresent(data []byte, ext string) (bool, error) {
	switch ext {
	case ".gif":
		if len(data) < 6 || (string(data[:6]) != "GIF87a" && string(data[:6]) != "GIF89a") {
			return false, ErrInvalidImage
		}
		return true, nil // Preserve GIFs in their original format.
	case ".png":
		if len(data) < 8 || !bytes.Equal(data[:8], []byte("\x89PNG\r\n\x1a\n")) {
			return false, ErrInvalidImage
		}
		animated := false
		for pos := 8; pos+12 <= len(data); {
			length := uint64(binary.BigEndian.Uint32(data[pos : pos+4]))
			end := uint64(pos) + 12 + length
			if end > uint64(len(data)) {
				return false, ErrInvalidImage
			}
			chunk := string(data[pos+4 : pos+8])
			if chunk == "acTL" || chunk == "fcTL" || chunk == "fdAT" {
				animated = true
			}
			if chunk == "IEND" {
				return animated, nil
			}
			pos = int(end)
		}
		return false, ErrInvalidImage
	case ".webp":
		if len(data) < 12 || string(data[:4]) != "RIFF" || string(data[8:12]) != "WEBP" || uint64(binary.LittleEndian.Uint32(data[4:8]))+8 != uint64(len(data)) {
			return false, ErrInvalidImage
		}
		animated := false
		for pos := 12; pos < len(data); {
			if pos+8 > len(data) {
				return false, ErrInvalidImage
			}
			length := uint64(binary.LittleEndian.Uint32(data[pos+4 : pos+8]))
			end := uint64(pos) + 8 + length + length%2
			if end > uint64(len(data)) {
				return false, ErrInvalidImage
			}
			chunk := string(data[pos : pos+4])
			if chunk == "ANIM" || chunk == "ANMF" || (chunk == "VP8X" && length >= 1 && data[pos+8]&0x02 != 0) {
				animated = true
			}
			pos = int(end)
		}
		return animated, nil
	case ".jpg", ".jpeg":
		if http.DetectContentType(data) != "image/jpeg" {
			return false, ErrInvalidImage
		}
		return false, nil
	case ".svg":
		return true, nil // SVG is not supported by Morah.
	default:
		return false, ErrInvalidImage
	}
}

// Unsupported/animated images are preserved. Supported static images must be
// compressed successfully before saving; there is no silent uncompressed fallback.
func Process(ctx context.Context, data []byte, ext, kind string) ([]byte, string, bool, error) {
	preset, ok := compressionPresets[kind]
	if !ok {
		return nil, "", false, errors.New("unknown image kind")
	}
	if len(data) == 0 || len(data) > MaxInputSize {
		return nil, "", false, ErrInvalidImage
	}
	preserve, err := AnimationPresent(data, ext)
	if err != nil {
		return nil, "", false, err
	}
	if preserve {
		return data, ext, true, nil
	}
	u, key, err := Config()
	if err != nil {
		return nil, "", false, err
	}
	query := u.Query()
	query.Set("format", "webp")
	query.Set("quality", strconv.Itoa(preset.quality))
	if preset.size > 0 {
		query.Set("width", strconv.Itoa(preset.size))
		query.Set("height", strconv.Itoa(preset.size))
	}
	u.RawQuery = query.Encode()

	for attempt := 0; attempt < 2; attempt++ {
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, u.String(), bytes.NewReader(data))
		if err != nil {
			return nil, "", false, errors.New("could not prepare image compression")
		}
		req.Header.Set("Authorization", "Bearer "+key)
		req.Header.Set("Content-Type", "application/octet-stream")
		resp, err := compressionClient.Do(req)
		if err != nil {
			return nil, "", false, errors.New("image compression service is unavailable")
		}
		if resp.StatusCode == http.StatusServiceUnavailable && attempt == 0 {
			resp.Body.Close()
			timer := time.NewTimer(time.Second)
			select {
			case <-ctx.Done():
				timer.Stop()
				return nil, "", false, errors.New("image compression was cancelled")
			case <-timer.C:
			}
			continue
		}
		if resp.StatusCode == http.StatusUnprocessableEntity {
			resp.Body.Close()
			return nil, "", false, ErrInvalidImage
		}
		if resp.StatusCode != http.StatusOK {
			resp.Body.Close()
			return nil, "", false, fmt.Errorf("image compression service returned status %d", resp.StatusCode)
		}
		output, readErr := io.ReadAll(io.LimitReader(resp.Body, maxCompressionOutputSize+1))
		resp.Body.Close()
		if readErr != nil || len(output) > maxCompressionOutputSize || len(output) < 12 || !strings.HasPrefix(resp.Header.Get("Content-Type"), "image/webp") || http.DetectContentType(output) != "image/webp" {
			return nil, "", false, errors.New("image compression service returned an invalid response")
		}
		return output, ".webp", false, nil
	}
	return nil, "", false, errors.New("image compression service is busy")
}
