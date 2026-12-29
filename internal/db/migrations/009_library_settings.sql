-- +goose Up
ALTER TABLE libraries ADD COLUMN visibility TEXT NOT NULL DEFAULT 'public';
ALTER TABLE libraries ADD COLUMN metadata_apply_policy TEXT NOT NULL DEFAULT 'overwrite_unlocked';

-- +goose Down
SELECT 1;
