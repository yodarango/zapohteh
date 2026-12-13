CREATE TABLE content_links (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    book_id BIGINT NULL,
    course_id BIGINT NULL,
    virtual_id BIGINT NULL,
    audible_id BIGINT NULL,
    UNIQUE KEY link_book (book_id),
    UNIQUE KEY link_course (course_id),
    UNIQUE KEY link_virtual (virtual_id),
    UNIQUE KEY link_audible (audible_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE SET NULL,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL,
    FOREIGN KEY (virtual_id) REFERENCES courses(id) ON DELETE SET NULL,
    FOREIGN KEY (audible_id) REFERENCES audibles(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;