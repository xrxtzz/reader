package storage

import (
	"crypto/sha256"
	"encoding/hex"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strconv"
)

func FileHash(path string) (string, error) {
	file, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer file.Close()

	hash := sha256.New()
	if _, err := io.Copy(hash, file); err != nil {
		return "", err
	}
	return hex.EncodeToString(hash.Sum(nil)), nil
}

type DirectoryFingerprintInfo struct {
	Hash      string
	TotalSize int64
	FileCount int
}

func DirectoryFingerprint(path string) (DirectoryFingerprintInfo, error) {
	files := make([]string, 0)
	err := filepath.WalkDir(path, func(current string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if entry.IsDir() {
			return nil
		}
		rel, err := filepath.Rel(path, current)
		if err != nil {
			return err
		}
		files = append(files, filepath.ToSlash(rel))
		return nil
	})
	if err != nil {
		return DirectoryFingerprintInfo{}, err
	}

	sort.Strings(files)

	hash := sha256.New()
	var totalSize int64
	for _, rel := range files {
		fullPath := filepath.Join(path, filepath.FromSlash(rel))
		info, err := os.Stat(fullPath)
		if err != nil {
			return DirectoryFingerprintInfo{}, err
		}
		fileHash, err := FileHash(fullPath)
		if err != nil {
			return DirectoryFingerprintInfo{}, err
		}
		totalSize += info.Size()
		hash.Write([]byte(rel))
		hash.Write([]byte{0})
		hash.Write([]byte(strconv.FormatInt(info.Size(), 10)))
		hash.Write([]byte{0})
		hash.Write([]byte(fileHash))
		hash.Write([]byte{0})
	}

	return DirectoryFingerprintInfo{
		Hash:      hex.EncodeToString(hash.Sum(nil)),
		TotalSize: totalSize,
		FileCount: len(files),
	}, nil
}
