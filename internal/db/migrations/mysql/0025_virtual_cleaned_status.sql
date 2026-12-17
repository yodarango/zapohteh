ALTER TABLE courses ADD COLUMN text_cleaned BOOLEAN NOT NULL DEFAULT FALSE;
-- statement-breakpoint
UPDATE courses c
SET c.text_cleaned = TRUE
WHERE c.source IN ('doc', 'web') AND (
    EXISTS (SELECT 1 FROM course_documents d WHERE d.course_id = c.id AND d.cleaned_content IS NOT NULL)
    OR EXISTS (SELECT 1 FROM virtual_cleanups v WHERE v.course_id = c.id AND v.status = 'completed')
    OR EXISTS (
        SELECT 1 FROM course_jobs j
        WHERE j.user_id = c.user_id AND j.course_title = c.title AND j.source = 'doc'
          AND j.status = 'succeeded' AND j.updated_at >= c.created_at
          AND IF(JSON_VALID(j.input_json), JSON_EXTRACT(j.input_json, '$.cleanText'), NULL) = CAST('true' AS JSON)
    )
);