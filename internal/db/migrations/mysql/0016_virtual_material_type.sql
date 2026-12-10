ALTER TABLE courses
  ADD COLUMN material_type VARCHAR(10) NULL,
  ADD CONSTRAINT chk_virtual_material_type CHECK (material_type IS NULL OR (source IN ('doc', 'web') AND material_type IN ('book', 'article', 'essay', 'blog')));