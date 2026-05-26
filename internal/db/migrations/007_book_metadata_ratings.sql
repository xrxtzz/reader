-- +goose Up
ALTER TABLE books ADD COLUMN metadata_ref TEXT;
ALTER TABLE books ADD COLUMN rating_average REAL;
ALTER TABLE books ADD COLUMN rating_count INTEGER;

-- +goose Down
SELECT 1;
