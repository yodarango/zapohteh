package models

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"zapohteh/constants"
)

type AuthUser struct {
	FirstName   string `json:"first_name"`
	LastName    string `json:"last_name"`
	Username    string `json:"username"`
	Email       string `json:"email"`
	Avatar      string `json:"avatar"`
	Status      Status `json:"status"`
	Id          uint   `json:"ID"`
	IsVicarious bool   `json:"-"`
	VicariousBy uint   `json:"-"`
}

// IsVicarious reports whether this request is running in read-only visiting mode.
func IsVicarious(ctx context.Context) bool {
	user, ok := ctx.Value(constants.USER_CONTEXT_AUTH_KEY).(*AuthUser)
	return ok && user != nil && user.IsVicarious
}

// VicariousTokenLifetime is the fixed lifetime of a visiting session token.
const VicariousTokenLifetime = time.Hour

// vicariousReadPatterns is a fail-closed allowlist of content read routes that
// are safe to expose while visiting another account. Account settings,
// notifications, chats, jobs, mutations and Garden remain unavailable.
var vicariousReadPatterns = map[string]struct{}{
	"GET /api/authors":                     {},
	"GET /api/users":                       {},
	"GET /api/content-filters/{kind}":      {},
	"GET /api/audibles":                    {},
	"GET /api/audibles/{id}/audio":         {},
	"GET /api/audibles/{id}/text":          {},
	"GET /api/audibles/{id}/duration":      {},
	"GET /api/content-link-groups":         {},
	"GET /api/content-links/{kind}/{id}":   {},
	"GET /api/global-search":               {},
	"GET /api/reviews/{kind}/{id}":         {},
	"GET /api/completion/{kind}/{id}":      {},
	"GET /api/library":                     {},
	"GET /api/library/books/{id}/excerpts": {},
	"GET /api/library/books/{id}/notes":    {},
	"GET /api/library/images/{id}":         {},
	"/api/topic":                           {},
	"GET /api/topic":                       {},
	"GET /api/lesson-files":                {},
	"GET /api/lesson-files/{id}":           {},
	"GET /api/lesson-generated-files":      {},
	"GET /api/lesson-generated-files/{id}": {},
	"GET /api/virtual-checkpoint":          {},
	"GET /api/virtual-narration":           {},
	"GET /api/audio-player":                {},
	"/api/courses":                         {},
	"GET /api/courses":                     {},
	"GET /api/courses/shared":              {},
	"/api/course-images":                   {},
	"GET /api/course-images":               {},
	"GET /api/course-highlights":           {},
	"GET /api/course-highlights/all":       {},
	"/api/highlights":                      {},
	"GET /api/highlights":                  {},
	"/api/reading-progress":                {},
	"GET /api/reading-progress":            {},
	"/api/subjects":                        {},
	"GET /api/subjects":                    {},
	"/api/course-subjects":                 {},
	"GET /api/course-subjects":             {},
	"/api/notes":                           {},
	"GET /api/notes":                       {},
}

/**************************************************************************************
* generates a JWT token. Used primarily during the login and sign up process
*
* status: ✅
***************************************************************************************/
func (user *AuthUser) baseClaims() jwt.MapClaims {
	return jwt.MapClaims{
		"first_name": user.FirstName,
		"last_name":  user.LastName,
		"avatar":     user.Avatar,
		"email":      user.Email,
		"username":   user.Username,
		"id":         user.Id,
		"status":     user.Status,
	}
}

func (user *AuthUser) signClaims(claims jwt.MapClaims) (string, error) {
	secret := []byte(os.Getenv("JWT_SECRET"))
	tokenString, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(secret)
	if err != nil {
		return "", fmt.Errorf("Error signing JWT: %w", err)
	}
	return "Bearer " + tokenString, nil
}

func (user *AuthUser) GenerateJWT() (string, error) {
	return user.signClaims(user.baseClaims())
}

// GenerateVicariousJWT creates a short-lived, read-only token whose standard
// identity claims belong to this user while preserving the real visitor's id.
func (user *AuthUser) GenerateVicariousJWT(visitorID uint, lifetime time.Duration) (string, error) {
	now := time.Now()
	claims := user.baseClaims()
	claims["vicarious"] = true
	claims["vicarious_by"] = visitorID
	claims["iat"] = now.Unix()
	claims["exp"] = now.Add(lifetime).Unix()
	return user.signClaims(claims)
}

/**************************************************************************************
* verifies that the token in the request is valid
*
* status: ✅
**************************************************************************************/
func VerifyToken(tokenString string) (*AuthUser, error) {
	secret := []byte(os.Getenv("JWT_SECRET"))
	token, err := jwt.Parse(tokenString, func(token *jwt.Token) (interface{}, error) {
		if token.Method != jwt.SigningMethodHS256 {
			return nil, fmt.Errorf("unexpected signing method")
		}
		return secret, nil
	}, jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}))
	if err != nil {
		return nil, err
	}
	if !token.Valid {
		return nil, errors.New("failed to verify the token")
	}
	claims, ok := token.Claims.(jwt.MapClaims)
	if !ok {
		return nil, errors.New("failed to parse claims")
	}
	id, ok := claimUint(claims["id"])
	if !ok || id == 0 {
		return nil, errors.New("invalid user id claim")
	}
	authUser := &AuthUser{
		FirstName: claimString(claims["first_name"]),
		LastName:  claimString(claims["last_name"]),
		Email:     claimString(claims["email"]),
		Avatar:    claimString(claims["avatar"]),
		Status:    Status(claimString(claims["status"])),
		Username:  claimString(claims["username"]),
		Id:        id,
	}
	if raw, exists := claims["vicarious"]; exists {
		vicarious, isBool := raw.(bool)
		if !isBool || !vicarious {
			return nil, errors.New("invalid visiting claim")
		}
		visitorID, ok := claimUint(claims["vicarious_by"])
		if !ok || visitorID == 0 || visitorID == authUser.Id {
			return nil, errors.New("invalid visiting identity")
		}
		if _, hasExpiry := claims["exp"]; !hasExpiry {
			return nil, errors.New("visiting token has no expiration")
		}
		authUser.IsVicarious = true
		authUser.VicariousBy = visitorID
	}
	return authUser, nil
}

func claimString(value any) string {
	text, _ := value.(string)
	return text
}

func claimUint(value any) (uint, bool) {
	switch number := value.(type) {
	case float64:
		if number < 0 || number != float64(uint(number)) {
			return 0, false
		}
		return uint(number), true
	case int:
		if number < 0 {
			return 0, false
		}
		return uint(number), true
	case uint:
		return number, true
	default:
		return 0, false
	}
}

/**************************************************************************************
* I Will either return an error if not authenticated or continue with the request
* if it is. If the authentication is successful it will append the
* decoded user to the request context.
*
* Status: ✅
**************************************************************************************/
func Authenticate(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		tokenString := bearerToken(r.Header.Get("Authorization"))
		if tokenString == "" {
			// The audio player streams through a native <audio> element, which
			// cannot attach an Authorization header. Accept the bearer token as
			// a query parameter for the same endpoints that already allow range
			// streaming (mirrors AuthenticateAPIKey's apiKey query fallback).
			tokenString = strings.TrimSpace(r.URL.Query().Get("token"))
		}
		user, verificationErr := VerifyToken(tokenString)
		if tokenString == "" || verificationErr != nil {
			writeAuthError(w, http.StatusUnauthorized, "You need to authenticate before accessing this resource")
			return
		}

		if user.IsVicarious {
			if r.Method != http.MethodGet && r.Method != http.MethodHead && r.Method != http.MethodOptions {
				writeAuthError(w, http.StatusForbidden, "Visiting another library is read-only")
				return
			}
			if _, ok := vicariousReadPatterns[r.Pattern]; !ok {
				writeAuthError(w, http.StatusForbidden, "This resource is not available while visiting another library")
				return
			}
			allowed, err := ProfileSharingAllows(r.Context(), user.VicariousBy, user.Id)
			if err != nil {
				log.Printf("could not verify visiting access: %v", err)
				writeAuthError(w, http.StatusInternalServerError, "Could not verify visiting access")
				return
			}
			if !allowed {
				writeAuthError(w, http.StatusForbidden, "Visiting access to this library is no longer available")
				return
			}
		}

		ctx := context.WithValue(r.Context(), constants.USER_CONTEXT_AUTH_KEY, user)
		r = r.WithContext(ctx)
		if r.Method != http.MethodGet && r.Method != http.MethodHead && r.Method != http.MethodOptions {
			locked, err := creationReviewLocked(r, user.Id)
			if err != nil {
				http.Error(w, "Could not verify content review status", http.StatusInternalServerError)
				return
			}
			if locked {
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusForbidden)
				_, _ = w.Write([]byte(`{"success":false,"errors":"Mark this content as reviewed before taking actions"}`))
				return
			}
		}
		next(w, r)
	}
}

func bearerToken(header string) string {
	header = strings.TrimSpace(header)
	if len(header) >= len("Bearer ") && strings.EqualFold(header[:len("Bearer ")], "Bearer ") {
		header = header[len("Bearer "):]
	}
	return strings.ReplaceAll(strings.TrimSpace(header), "\"", "")
}

func writeAuthError(w http.ResponseWriter, status int, message string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	response := HttpResponse{Error: message, Data: nil, Success: false}
	response.Send(w)
}

/**************************************************************************************
* AuthenticateAPIKey validates the API key provided either in the X-API-Key header or
* the apiKey query parameter against the API_KEY environment variable. On success it
* stores the key in the request context and calls the next handler.
**************************************************************************************/
func AuthenticateAPIKey(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		expectedKey := os.Getenv("API_KEY")
		if expectedKey == "" {
			http.Error(w, "API key is not configured on the server", http.StatusInternalServerError)
			return
		}

		providedKey := strings.TrimSpace(r.Header.Get("X-API-Key"))
		if providedKey == "" {
			providedKey = strings.TrimSpace(r.URL.Query().Get("apiKey"))
		}

		if providedKey == "" || providedKey != expectedKey {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = w.Write([]byte(`{"success":false,"error":"Invalid or missing API key"}`))
			return
		}

		ctx := context.WithValue(r.Context(), constants.API_KEY_CONTEXT_KEY, providedKey)
		next(w, r.WithContext(ctx))
	}
}
