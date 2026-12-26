// Package db knows which migrations this version of the API was built with. It does
// not apply them, that is a step of its own: make migrate.
package db

import (
	"embed"
	"path"
	"strconv"
	"strings"
)

//go:embed migrations/*.sql
var files embed.FS

// LatestMigration is the number of the newest file in migrations.
func LatestMigration() int64 {
	entries, err := files.ReadDir("migrations")
	if err != nil {
		panic(err) // the directory is part of the binary
	}
	var latest int64
	for _, entry := range entries {
		number, _, _ := strings.Cut(path.Base(entry.Name()), "_")
		if n, err := strconv.ParseInt(number, 10, 64); err == nil {
			latest = max(latest, n)
		}
	}
	return latest
}
