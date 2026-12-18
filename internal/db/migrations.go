package db

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"embed"
	"fmt"
	"sort"
	"strings"
)

//go:embed migrations/mysql/*.sql
var migrationsFS embed.FS

/**************************************************************************************
* RunMigrations executes every SQL migration file in the migrations directory that has
* not yet been recorded in the schema_migrations table. Files are applied in lexical
* order, so new migrations should be named with an increasing numeric prefix.
**************************************************************************************/
func RunMigrations(conn *sql.DB) error {
	ctx := context.Background()
	c, err := conn.Conn(ctx)
	if err != nil {
		return err
	}
	defer c.Close()
	var locked int
	if err := c.QueryRowContext(ctx, "SELECT GET_LOCK(CONCAT(DATABASE(), ':migrate'), 30)").Scan(&locked); err != nil {
		return err
	}
	if locked != 1 {
		return fmt.Errorf("could not acquire migration lock")
	}
	defer c.ExecContext(ctx, "SELECT RELEASE_LOCK(CONCAT(DATABASE(), ':migrate'))")
	if _, err := c.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS schema_migrations (
		name VARCHAR(255) PRIMARY KEY, checksum CHAR(64) NOT NULL,
		dirty BOOLEAN NOT NULL DEFAULT TRUE, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	) ENGINE=InnoDB`); err != nil {
		return err
	}
	files, err := migrationNames()
	if err != nil {
		return err
	}
	for _, name := range files {
		body, err := migrationsFS.ReadFile("migrations/mysql/" + name)
		if err != nil {
			return err
		}
		checksum := fmt.Sprintf("%x", sha256.Sum256(body))
		var previous string
		var dirty bool
		err = c.QueryRowContext(ctx, "SELECT checksum, dirty FROM schema_migrations WHERE name = ?", name).Scan(&previous, &dirty)
		if err == nil {
			if dirty || previous != checksum {
				return fmt.Errorf("migration %s is dirty or changed; inspect the database before continuing", name)
			}
			continue
		}
		if err != sql.ErrNoRows {
			return err
		}
		if _, err := c.ExecContext(ctx, "INSERT INTO schema_migrations (name, checksum, dirty) VALUES (?, ?, TRUE)", name, checksum); err != nil {
			return err
		}
		// MySQL DDL implicitly commits. Record dirty state before executing any DDL.
		for i, statement := range strings.Split(string(body), "-- statement-breakpoint") {
			if strings.TrimSpace(statement) == "" {
				continue
			}
			if _, err := c.ExecContext(ctx, statement); err != nil {
				return fmt.Errorf("migration %s statement %d failed (marked dirty): %w", name, i+1, err)
			}
		}
		if _, err := c.ExecContext(ctx, "UPDATE schema_migrations SET dirty = FALSE WHERE name = ?", name); err != nil {
			return err
		}
	}
	return nil
}

func migrationNames() ([]string, error) {
	entries, err := migrationsFS.ReadDir("migrations/mysql")
	if err != nil {
		return nil, err
	}
	var names []string
	for _, entry := range entries {
		if !entry.IsDir() && strings.HasSuffix(entry.Name(), ".sql") {
			names = append(names, entry.Name())
		}
	}
	sort.Strings(names)
	return names, nil
}

// CheckSchema prevents starting workers against a missing or partially applied schema.
func CheckSchema(conn *sql.DB) error {
	names, err := migrationNames()
	if err != nil {
		return err
	}
	for _, name := range names {
		body, err := migrationsFS.ReadFile("migrations/mysql/" + name)
		if err != nil {
			return err
		}
		var checksum string
		var dirty bool
		if err := conn.QueryRow("SELECT checksum, dirty FROM schema_migrations WHERE name = ?", name).Scan(&checksum, &dirty); err != nil {
			return fmt.Errorf("schema not ready; run cmd/migrate: %w", err)
		}
		if dirty || checksum != fmt.Sprintf("%x", sha256.Sum256(body)) {
			return fmt.Errorf("migration %s is dirty or changed", name)
		}
	}
	var completed bool
	if err := conn.QueryRow("SELECT completed FROM audible_virtual_text_backfill WHERE id=1").Scan(&completed); err != nil {
		return fmt.Errorf("audible text backfill not ready; run cmd/migrate: %w", err)
	}
	if !completed {
		return fmt.Errorf("audible text backfill not complete; run cmd/migrate")
	}
	return nil
}
