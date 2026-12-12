ALTER TABLE chat_messages ADD COLUMN conversation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT NULL;
-- statement-breakpoint
CREATE INDEX idx_chat_conversation ON chat_messages (user_id, course_id, conversation_id, id);