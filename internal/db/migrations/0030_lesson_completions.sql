CREATE TABLE lesson_completions (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    completed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, course_id)
);

-- Preserve completion history already recorded for course owners and Virtual readers.
INSERT OR IGNORE INTO lesson_completions (user_id, course_id, completed_at)
SELECT c.user_id, c.id, c.completed_at FROM courses c
JOIN users u ON u.id = c.user_id WHERE c.completed_at IS NOT NULL;

INSERT OR IGNORE INTO lesson_completions (user_id, course_id, completed_at)
SELECT v.user_id, v.course_id, v.updated_at FROM virtual_checkpoints v
JOIN users u ON u.id = v.user_id JOIN courses c ON c.id = v.course_id
WHERE v.word_index + 1 = v.word_count;