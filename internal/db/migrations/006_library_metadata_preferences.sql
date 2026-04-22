-- +goose Up
ALTER TABLE libraries ADD COLUMN metadata_auto_fetch INTEGER NOT NULL DEFAULT 1;
ALTER TABLE libraries ADD COLUMN metadata_provider_order TEXT NOT NULL DEFAULT '';
ALTER TABLE libraries ADD COLUMN image_provider_order TEXT NOT NULL DEFAULT '';

-- +goose Down
SELECT 1;
