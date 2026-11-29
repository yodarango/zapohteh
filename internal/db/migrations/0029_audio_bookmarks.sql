CREATE TABLE audio_bookmarks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    audio_key TEXT NOT NULL,
    position_seconds REAL NOT NULL CHECK (position_seconds >= 0),
    label TEXT NOT NULL DEFAULT '',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX audio_bookmarks_lookup ON audio_bookmarks(user_id, course_id, audio_key, position_seconds);

CREATE TABLE audio_progress (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    audio_key TEXT NOT NULL,
    position_seconds REAL NOT NULL CHECK (position_seconds >= 0),
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, course_id, audio_key)
);