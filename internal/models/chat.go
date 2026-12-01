package models

import (
	"fmt"
	"sort"
	"strings"
	"time"

	"zapohteh/internal/lib"
)

// GPT-5 has a 400,000-token context window and supports up to 128,000 output
// tokens. Reserve that full output allowance regardless of the configured model.
const chapterChatInputBudget = 400000 - 128000
const chapterChatMessagesPerRole = 5
const chapterChatTokenOverhead = 1024

// ChatMessage represents a single message in a lesson chat thread.
type ChatMessage struct {
	ID        int       `json:"id"`
	UserID    uint      `json:"userId"`
	CourseID  int       `json:"courseId"`
	Chapter   string    `json:"chapter"`
	Role      string    `json:"role"`
	Content   string    `json:"content"`
	CreatedAt time.Time `json:"createdAt"`
}

// Create inserts a new chat message into the database.
func (c *ChatMessage) Create() error {
	query := `
		INSERT INTO chat_messages (user_id, course_id, chapter, role, content)
		VALUES (?, ?, ?, ?, ?)
	`
	result, err := ModelsRepo.DB.Conn.Exec(query, c.UserID, c.CourseID, c.Chapter, c.Role, c.Content)
	if err != nil {
		return fmt.Errorf("could not save chat message: %w", err)
	}
	id, err := result.LastInsertId()
	if err != nil {
		return fmt.Errorf("could not identify saved chat message: %w", err)
	}
	c.ID = int(id)
	return nil
}

// GetChatMessagesByCourse returns every message for a user's course, ordered oldest
// first. Chat threads are private to each participant: on a collaborated course the
// caller reads their own thread stored against the owner's course.
func GetChatMessagesByCourse(userId uint, courseTitle string) ([]ChatMessage, error) {
	_, courseId, _, err := ResolveCourseAccess(userId, courseTitle)
	if err != nil {
		return nil, err
	}
	query := `
		SELECT id, user_id, course_id, chapter, role, content, created_at
		FROM chat_messages
		WHERE user_id = ? AND course_id = ?
		ORDER BY created_at ASC
	`
	rows, err := ModelsRepo.DB.Conn.Query(query, userId, courseId)
	if err != nil {
		return nil, fmt.Errorf("could not load chat messages: %w", err)
	}
	defer rows.Close()

	messages := make([]ChatMessage, 0)
	for rows.Next() {
		var m ChatMessage
		if err := rows.Scan(&m.ID, &m.UserID, &m.CourseID, &m.Chapter, &m.Role, &m.Content, &m.CreatedAt); err != nil {
			return nil, fmt.Errorf("could not scan chat message: %w", err)
		}
		messages = append(messages, m)
	}
	return messages, nil
}

// GetChatMessagesByChapter returns previous messages for a specific chapter and
// role, excluding this request and later concurrent requests by message ID.
func GetChatMessagesByChapter(userId uint, courseId int, chapter, role string, limit, beforeID int) ([]ChatMessage, error) {
	query := `
		SELECT id, user_id, course_id, chapter, role, content, created_at
		FROM chat_messages
		WHERE user_id = ? AND course_id = ? AND chapter = ? AND role = ? AND id < ?
		ORDER BY id DESC
		LIMIT ?
	`
	rows, err := ModelsRepo.DB.Conn.Query(query, userId, courseId, chapter, role, beforeID, limit)
	if err != nil {
		return nil, fmt.Errorf("could not load chapter chat messages: %w", err)
	}
	defer rows.Close()

	messages := make([]ChatMessage, 0, limit)
	for rows.Next() {
		var m ChatMessage
		if err := rows.Scan(&m.ID, &m.UserID, &m.CourseID, &m.Chapter, &m.Role, &m.Content, &m.CreatedAt); err != nil {
			return nil, fmt.Errorf("could not scan chat message: %w", err)
		}
		messages = append(messages, m)
	}
	// reverse so the oldest of the selected set comes first
	for i, j := 0, len(messages)-1; i < j; i, j = i+1, j-1 {
		messages[i], messages[j] = messages[j], messages[i]
	}
	return messages, rows.Err()
}

// IsFirstChapterQuestion checks whether the user has already asked about this chapter.
func IsFirstChapterQuestion(userId uint, courseId int, chapter string) (bool, error) {
	var count int
	query := `
		SELECT COUNT(*)
		FROM chat_messages
		WHERE user_id = ? AND course_id = ? AND chapter = ? AND role = 'user'
	`
	err := ModelsRepo.DB.Conn.QueryRow(query, userId, courseId, chapter).Scan(&count)
	if err != nil {
		return false, fmt.Errorf("could not count chapter questions: %w", err)
	}
	return count <= 1, nil
}

// readCourseContent loads the assembled markdown for a user's course.
func readCourseContent(userId uint, course string) string {
	r := Research{Title: course, UserID: userId}
	content, err := r.ReadContent()
	if err != nil {
		return ""
	}
	return content
}

// parseCourseContent splits the markdown into a title and a map of chapter bodies.
func parseCourseContent(content string) (string, map[string]string) {
	chapters := make(map[string]string)
	parts := strings.Split(content, "\n## ")
	if len(parts) == 0 {
		return content, chapters
	}

	title := content
	firstLines := strings.SplitN(parts[0], "\n", 2)
	if strings.HasPrefix(firstLines[0], "# ") {
		title = strings.TrimPrefix(firstLines[0], "# ")
	}

	for _, part := range parts[1:] {
		lines := strings.SplitN(part, "\n\n", 2)
		if len(lines) != 2 {
			continue
		}
		chapters[strings.TrimSpace(lines[0])] = strings.TrimSpace(lines[1])
	}
	return strings.TrimSpace(title), chapters
}

// truncate shortens text to a maximum number of runes.
func truncate(text string, maxLen int) string {
	runes := []rune(text)
	if len(runes) <= maxLen {
		return text
	}
	return string(runes[:maxLen]) + "..."
}

func buildChapterChatSystemPrompt(title, chapter, chapterBody, recentConversation string, first bool) string {
	base := fmt.Sprintf(
		"You are a helpful tutor for the lesson \"%s\". The user is asking about the chapter \"%s\". Here is the chapter text:\n\n%s\n\n",
		title, chapter, truncate(chapterBody, 4000),
	)
	if first {
		return base + "Answer the user's question using the chapter."
	}

	return base + fmt.Sprintf(
		"Here is the recent conversation (most recent last):\n\n%s\n\nThe user is following up. Answer the next question while staying consistent with the chapter.",
		recentConversation,
	)
}

// buildChatPrompt creates the system prompt and user prompt for the AI tutor. The
// lesson content is read from the owner's folder while the conversation history is
// scoped to the asking user, since each participant keeps their own chat thread.
func buildChatPrompt(ownerId, userId uint, courseId, beforeID int, courseTitle, chapter, question string, counter *lib.OpenAIService) (string, string, error) {
	content := readCourseContent(ownerId, courseTitle)
	title, chapterMap := parseCourseContent(content)

	if chapter != "generic" {
		chapterBody, ok := chapterMap[chapter]
		if !ok {
			chapterBody = ""
		}

		users, err := GetChatMessagesByChapter(userId, courseId, chapter, "user", chapterChatMessagesPerRole, beforeID)
		if err != nil {
			return "", "", err
		}
		assistants, err := GetChatMessagesByChapter(userId, courseId, chapter, "assistant", chapterChatMessagesPerRole, beforeID)
		if err != nil {
			return "", "", err
		}
		messages := append(users, assistants...)
		sort.Slice(messages, func(i, j int) bool { return messages[i].ID < messages[j].ID })
		system, err := fitChapterChatPrompt(title, chapter, chapterBody, question, messages, counter)
		return system, question, err
	}

	chapterTitles := make([]string, 0, len(chapterMap))
	for t := range chapterMap {
		chapterTitles = append(chapterTitles, t)
	}
	system := fmt.Sprintf(
		"You are a helpful tutor for the lesson \"%s\". The lesson covers these chapters: %s. The user's original lesson query was: %s. Answer general questions about the lesson.",
		title, strings.Join(chapterTitles, ", "), title,
	)
	return system, question, nil
}

// fitChapterChatPrompt drops complete messages from oldest to newest. For small
// inputs, UTF-8 byte length plus a framing allowance is a conservative bound;
// larger inputs use the provider's GPT-5 token counter. If counting is unavailable,
// the same conservative byte bound avoids sending an oversized baseline request.
func fitChapterChatPrompt(title, chapter, chapterBody, question string, messages []ChatMessage, counter *lib.OpenAIService) (string, error) {
	for {
		var thread strings.Builder
		for _, m := range messages {
			role := "User"
			if m.Role == "assistant" {
				role = "AI"
			}
			fmt.Fprintf(&thread, "%s: %s\n", role, m.Content)
		}
		system := buildChapterChatSystemPrompt(title, chapter, chapterBody, thread.String(), len(messages) == 0)
		upperBound := len(system) + len(question) + chapterChatTokenOverhead
		if upperBound <= chapterChatInputBudget {
			return system, nil
		}
		if counter != nil {
			count, err := counter.CountInputTokens("gpt-5", system, question)
			if err == nil && count <= chapterChatInputBudget {
				return system, nil
			}
			if err != nil {
				counter = nil
			}
		}
		if len(messages) == 0 {
			return "", fmt.Errorf("the question and chapter context exceed the GPT-5 input budget; shorten your question")
		}
		messages = messages[1:]
	}
}

// AskChat saves the user's question, queries the AI, and returns the assistant's
// response. On a collaborated course the message is stored against the owner's
// course under the caller's user id, keeping each participant's thread private.
func AskChat(userId uint, courseTitle, chapter, question string) (*ChatMessage, error) {
	ownerId, courseId, _, err := ResolveCourseAccess(userId, courseTitle)
	if err != nil {
		return nil, err
	}

	userMsg := ChatMessage{
		UserID:   userId,
		CourseID: courseId,
		Chapter:  chapter,
		Role:     "user",
		Content:  question,
	}
	if err := userMsg.Create(); err != nil {
		return nil, err
	}

	service := lib.NewOpenAIService()
	systemPrompt, userPrompt, err := buildChatPrompt(ownerId, userId, courseId, userMsg.ID, courseTitle, chapter, question, service)
	if err != nil {
		return nil, err
	}

	answer, err := service.Ask(systemPrompt, userPrompt)
	if err != nil {
		return nil, fmt.Errorf("AI request failed: %w", err)
	}

	assistantMsg := ChatMessage{
		UserID:   userId,
		CourseID: courseId,
		Chapter:  chapter,
		Role:     "assistant",
		Content:  answer,
	}
	if err := assistantMsg.Create(); err != nil {
		return nil, err
	}
	return &assistantMsg, nil
}
