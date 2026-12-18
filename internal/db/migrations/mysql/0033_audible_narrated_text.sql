ALTER TABLE audibles ADD COLUMN narrated_text LONGTEXT NULL;
-- statement-breakpoint
ALTER TABLE virtual_narrations ADD COLUMN narrated_text LONGTEXT NULL, ADD COLUMN installed_audio_key VARCHAR(255) NULL;