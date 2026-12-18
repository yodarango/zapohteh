-- Recover cleanup status only when the associated creation checkpoint confirms
-- both cleanup and saving the imported content succeeded.
UPDATE courses c
JOIN course_jobs j ON j.id = c.creation_job_id AND j.user_id = c.user_id
SET c.text_cleaned = TRUE
WHERE c.source = 'doc' AND c.text_cleaned = FALSE
  AND IF(JSON_VALID(j.checkpoint_json), JSON_UNQUOTE(JSON_EXTRACT(j.checkpoint_json, '$.steps.clean.status')), NULL) = 'succeeded'
  AND IF(JSON_VALID(j.checkpoint_json), JSON_UNQUOTE(JSON_EXTRACT(j.checkpoint_json, '$.steps.content.status')), NULL) = 'succeeded';
-- statement-breakpoint
-- Older jobs predate creation_job_id and per-step checkpoints. A successful PDF
-- job with cleanup requested is evidence only for the original matching course.
UPDATE courses c
SET c.text_cleaned = TRUE
WHERE c.source = 'doc' AND c.creation_job_id IS NULL AND c.text_cleaned = FALSE
  AND EXISTS (
    SELECT 1 FROM course_jobs j
    WHERE j.user_id = c.user_id AND j.course_title = c.title AND j.source = 'doc'
      AND j.status = 'succeeded' AND j.created_at <= c.created_at AND j.updated_at >= c.created_at
      AND IF(JSON_VALID(j.input_json), JSON_EXTRACT(j.input_json, '$.cleanText'), NULL) = CAST('true' AS JSON)
  );