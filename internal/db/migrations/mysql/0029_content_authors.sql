ALTER TABLE courses ADD COLUMN author VARCHAR(500) NOT NULL DEFAULT '';
-- statement-breakpoint
ALTER TABLE audibles ADD COLUMN author VARCHAR(500) NOT NULL DEFAULT '';
-- statement-breakpoint
UPDATE courses c JOIN content_links l ON l.virtual_id=c.id AND l.user_id=c.user_id JOIN books b ON b.id=l.book_id AND b.user_id=c.user_id SET c.author=TRIM(b.author) WHERE c.source IN ('doc','web') AND TRIM(c.author)='' AND TRIM(b.author)<>'';
-- statement-breakpoint
UPDATE audibles a JOIN content_links l ON l.audible_id=a.id AND l.user_id=a.user_id JOIN books b ON b.id=l.book_id AND b.user_id=a.user_id SET a.author=TRIM(b.author) WHERE TRIM(a.author)='' AND TRIM(b.author)<>'';
-- statement-breakpoint
UPDATE audibles a JOIN courses c ON c.id=a.source_virtual_id AND c.user_id=a.user_id SET a.author=TRIM(c.author) WHERE TRIM(a.author)='' AND TRIM(c.author)<>'';
-- statement-breakpoint
UPDATE courses c JOIN content_links l ON l.virtual_id=c.id AND l.user_id=c.user_id JOIN audibles a ON a.id=l.audible_id AND a.user_id=c.user_id SET c.author=TRIM(a.author) WHERE c.source IN ('doc','web') AND TRIM(c.author)='' AND TRIM(a.author)<>'';