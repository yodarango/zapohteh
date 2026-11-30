CREATE TABLE library_images (
    id CHAR(32) NOT NULL PRIMARY KEY,
    user_id BIGINT NOT NULL,
    kind VARCHAR(20) NOT NULL,
    image_data MEDIUMBLOB NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    UNIQUE (user_id, id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
-- statement-breakpoint
CREATE TABLE books (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    title VARCHAR(500) NOT NULL,
    author VARCHAR(500) NOT NULL,
    description TEXT NOT NULL,
    isbn VARCHAR(20) NOT NULL DEFAULT '',
    publication_date VARCHAR(10) NOT NULL DEFAULT '',
    location VARCHAR(500) NOT NULL DEFAULT '',
    cover_image_id CHAR(32),
    original_image_id CHAR(32),
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    UNIQUE (user_id, id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id, cover_image_id) REFERENCES library_images(user_id, id),
    FOREIGN KEY (user_id, original_image_id) REFERENCES library_images(user_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
-- statement-breakpoint
CREATE TABLE book_categories (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    name VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    color CHAR(7) NOT NULL,
    parent_id BIGINT,
    UNIQUE (user_id, id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id, parent_id) REFERENCES book_categories(user_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
-- statement-breakpoint
CREATE TABLE book_lists (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    name VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    icon VARCHAR(64) NOT NULL,
    UNIQUE (user_id, id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
-- statement-breakpoint
CREATE TABLE book_category_memberships (
    user_id BIGINT NOT NULL,
    book_id BIGINT NOT NULL,
    category_id BIGINT NOT NULL,
    PRIMARY KEY (book_id, category_id),
    FOREIGN KEY (user_id, book_id) REFERENCES books(user_id, id) ON DELETE CASCADE,
    FOREIGN KEY (user_id, category_id) REFERENCES book_categories(user_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
-- statement-breakpoint
CREATE TABLE book_list_memberships (
    user_id BIGINT NOT NULL,
    book_id BIGINT NOT NULL,
    list_id BIGINT NOT NULL,
    PRIMARY KEY (book_id, list_id),
    FOREIGN KEY (user_id, book_id) REFERENCES books(user_id, id) ON DELETE CASCADE,
    FOREIGN KEY (user_id, list_id) REFERENCES book_lists(user_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;