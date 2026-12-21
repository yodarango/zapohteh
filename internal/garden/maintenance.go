package garden

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"sort"
	"strconv"
)

type scanSpec struct {
	kind, query string
	fields      []string
}

var maintenanceSpecs = map[string][]scanSpec{
	"zapohteh": {
		{"book", `SELECT id,user_id FROM books WHERE id>? ORDER BY id LIMIT 500`, nil},
		{"lesson", `SELECT id,user_id FROM courses WHERE id>? ORDER BY id LIMIT 500`, nil},
		{"audible", `SELECT id,user_id FROM audibles WHERE id>? ORDER BY id LIMIT 500`, nil},
		{"author", `SELECT id,user_id FROM authors WHERE id>? ORDER BY id LIMIT 500`, nil},
		{"lesson_note", `SELECT id,user_id,body,comment_text FROM notes WHERE id>? ORDER BY id LIMIT 500`, []string{"body", "comment_text"}},
		{"book_note", `SELECT id,user_id,body,comment_text FROM book_notes WHERE id>? ORDER BY id LIMIT 500`, []string{"body", "comment_text"}},
		{"lesson_highlight", `SELECT id,user_id,COALESCE(note,'') FROM course_highlights WHERE id>? ORDER BY id LIMIT 500`, []string{"note"}},
		{"book_excerpt", `SELECT id,user_id,comment_text FROM book_excerpts WHERE id>? ORDER BY id LIMIT 500`, []string{"comment_text"}},
	},
	"bennana":   {{"annotation", `SELECT id,user_id,COALESCE(note,'') FROM bennana_notes WHERE id>? ORDER BY id LIMIT 500`, []string{"note"}}},
	"pineapple": {{"note", `SELECT id,user_id,body FROM pineapple_notes WHERE id>? ORDER BY id LIMIT 500`, []string{"body"}}},
}

type maintenanceRow struct {
	id, owner int64
	fields    []string
}

// PreflightSources scans original fields before the Garden migration. It never
// reads or writes graph tables and reports only aggregate marker collisions.
func PreflightSources(ctx context.Context, db *sql.DB, app string, output io.Writer) error {
	specs, ok := maintenanceSpecs[app]
	if !ok || db == nil || output == nil {
		return ErrUnavailable
	}
	var conflicts int64
	for _, spec := range specs {
		var last, count, markers int64
		for {
			rows, err := db.QueryContext(ctx, spec.query, last)
			if err != nil {
				return err
			}
			n := 0
			for rows.Next() {
				row := maintenanceRow{fields: make([]string, len(spec.fields))}
				dest := []any{&row.id, &row.owner}
				for i := range row.fields {
					dest = append(dest, &row.fields[i])
				}
				if err := rows.Scan(dest...); err != nil {
					rows.Close()
					return err
				}
				if !(Identity{UserID: row.owner, App: app, SourceType: spec.kind, SourceKey: strconv.FormatInt(row.id, 10)}).valid() {
					rows.Close()
					return errors.New("invalid native source identity")
				}
				last = row.id
				n++
				for _, text := range row.fields {
					markers += int64(len(ParseMentions(text).Occurrences))
				}
			}
			if err := rows.Err(); err != nil {
				rows.Close()
				return err
			}
			if err := rows.Close(); err != nil {
				return err
			}
			count += int64(n)
			if n < 500 {
				break
			}
		}
		fmt.Fprintf(output, "%s: rows=%d markers=%d\n", spec.kind, count, markers)
		conflicts += markers
	}
	if conflicts != 0 {
		return errors.New("Garden marker collisions require a different encoding")
	}
	return nil
}

// ResetLegacyLinks performs the explicitly authorized pre-migration reset. It
// must run with all graph writers frozen and only after a verified backup. The
// fixed field allowlist comes from the registry; native rows are never deleted.
// A preview performs the same scans without committing changes.
func ResetLegacyLinks(ctx context.Context, db *sql.DB, apply bool, output io.Writer) error {
	if db == nil || output == nil {
		return ErrUnavailable
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var edgeCount int64
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM garden_synapses`).Scan(&edgeCount); err != nil {
		return err
	}
	type origin struct {
		table  string
		fields []string
	}
	origins := []origin{{"notes", []string{"body", "comment_text"}}, {"book_notes", []string{"body", "comment_text"}}, {"course_highlights", []string{"note"}}, {"book_excerpts", []string{"comment_text"}}, {"bennana_notes", []string{"note"}}, {"pineapple_notes", []string{"body"}}}
	var removed, escaped, changed int64
	for _, origin := range origins {
		var present int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?`, origin.table).Scan(&present); err != nil {
			return err
		}
		if present == 0 {
			if origin.table == "pineapple_notes" {
				continue
			}
			return fmt.Errorf("missing source table %s", origin.table)
		}
		for _, field := range origin.fields {
			query := fmt.Sprintf("SELECT id,user_id,COALESCE(`%s`,'') FROM `%s` ORDER BY id", field, origin.table)
			rows, err := tx.QueryContext(ctx, query)
			if err != nil {
				return err
			}
			type update struct {
				id, owner int64
				text      string
			}
			var updates []update
			var count, legacy, numeric int64
			for rows.Next() {
				var id, owner int64
				var text string
				if err := rows.Scan(&id, &owner, &text); err != nil {
					rows.Close()
					return err
				}
				count++
				reset := PrepareNumericMarkerReset(text)
				legacy += int64(reset.RemovedLegacy)
				numeric += int64(reset.EscapedNumeric)
				if reset.Text != text {
					updates = append(updates, update{id, owner, reset.Text})
				}
			}
			if err := rows.Err(); err != nil {
				rows.Close()
				return err
			}
			if err := rows.Close(); err != nil {
				return err
			}
			fmt.Fprintf(output, "%s.%s: rows=%d legacy_removed=%d numeric_escaped=%d changed=%d\n", origin.table, field, count, legacy, numeric, len(updates))
			removed += legacy
			escaped += numeric
			changed += int64(len(updates))
			if apply {
				statement := fmt.Sprintf("UPDATE `%s` SET `%s`=? WHERE id=? AND user_id=?", origin.table, field)
				if origin.table == "pineapple_notes" {
					statement = "UPDATE `pineapple_notes` SET `body`=?,revision=revision+1,updated_at=UTC_TIMESTAMP(6) WHERE id=? AND user_id=?"
				}
				for _, update := range updates {
					result, err := tx.ExecContext(ctx, statement, update.text, update.id, update.owner)
					if err != nil {
						return err
					}
					n, err := result.RowsAffected()
					if err != nil || n != 1 {
						return errors.New("source changed during Garden reset")
					}
				}
			}
		}
	}
	fmt.Fprintf(output, "total: edges=%d legacy_removed=%d numeric_escaped=%d changed_fields=%d apply=%t\n", edgeCount, removed, escaped, changed, apply)
	if !apply {
		return nil
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM garden_synapses`); err != nil {
		return err
	}
	return tx.Commit()
}

// Maintenance performs an explicit operator check, registration or audit. The
// apply path obtains a pinned-connection advisory lock and commits short batches.
// The caller must freeze all ordinary writers before registration.
func Maintenance(ctx context.Context, db *sql.DB, app, mode string, output io.Writer, passage func(context.Context, *sql.Tx, int64, int64, string) (resolved, inserted bool, err error)) error {
	return maintenance(ctx, db, app, mode, output, passage, 0)
}

func maintenance(ctx context.Context, db *sql.DB, app, mode string, output io.Writer, passage func(context.Context, *sql.Tx, int64, int64, string) (resolved, inserted bool, err error), stopAfter int) error {
	specs, ok := maintenanceSpecs[app]
	if !ok || db == nil || output == nil || (mode != "check" && mode != "register" && mode != "verify") {
		return ErrUnavailable
	}
	conn, err := db.Conn(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()
	if mode == "register" {
		var locked sql.NullInt64
		if err := conn.QueryRowContext(ctx, `SELECT GET_LOCK('garden:register:v1',30)`).Scan(&locked); err != nil {
			return err
		}
		if !locked.Valid || locked.Int64 != 1 {
			return errors.New("could not acquire Garden maintenance lock")
		}
		defer conn.ExecContext(context.Background(), `SELECT RELEASE_LOCK('garden:register:v1')`)
		// Re-run the full read-only audit on this pinned connection before the
		// first insert. This prevents an error discovered late in the scan from
		// turning a failing safety check into a partially applied registration.
		if err := maintenancePreflight(ctx, conn, app, specs); err != nil {
			return err
		}
	}
	if mode == "verify" {
		if err := maintenancePreflight(ctx, conn, app, specs); err != nil {
			return err
		}
	}
	committedBatches := 0
	for _, spec := range specs {
		var last, count, inserted, collisions, violations, unresolved, passagesInserted, retiredCount int64
		owners := map[int64][2]int64{}
		for {
			tx, err := conn.BeginTx(ctx, &sql.TxOptions{ReadOnly: mode != "register"})
			if err != nil {
				return err
			}
			rows, err := tx.QueryContext(ctx, spec.query, last)
			if err != nil {
				tx.Rollback()
				return err
			}
			var batch []maintenanceRow
			for rows.Next() {
				row := maintenanceRow{fields: make([]string, len(spec.fields))}
				dest := []any{&row.id, &row.owner}
				for i := range row.fields {
					dest = append(dest, &row.fields[i])
				}
				if err := rows.Scan(dest...); err != nil {
					rows.Close()
					tx.Rollback()
					return err
				}
				batch = append(batch, row)
			}
			if err := rows.Err(); err != nil {
				rows.Close()
				tx.Rollback()
				return err
			}
			if err := rows.Close(); err != nil {
				tx.Rollback()
				return err
			}
			for _, row := range batch {
				last = row.id
				identity := Identity{UserID: row.owner, App: app, SourceType: spec.kind, SourceKey: strconv.FormatInt(row.id, 10)}
				if !identity.valid() {
					tx.Rollback()
					return errors.New("invalid native source identity")
				}
				var graphID int64
				var retired sql.NullString
				err := tx.QueryRowContext(ctx, `SELECT id,deleted_at FROM garden_neurons WHERE user_id=? AND app=? AND source_type=? AND source_key=?`, row.owner, app, spec.kind, []byte(identity.SourceKey)).Scan(&graphID, &retired)
				missing := errors.Is(err, sql.ErrNoRows)
				if err != nil && !missing {
					tx.Rollback()
					return err
				}
				if retired.Valid {
					if mode == "register" {
						tx.Rollback()
						return errors.New("retired identity matches an existing native source")
					}
					violations++
					retiredCount++
					continue
				}
				if missing {
					inserted++
				}
				ownerCounts := owners[row.owner]
				ownerCounts[0]++
				if missing {
					ownerCounts[1]++
				}
				owners[row.owner] = ownerCounts
				if missing && mode == "register" {
					graphID, err = EnsureNeuron(ctx, tx, identity)
					if err != nil {
						tx.Rollback()
						return err
					}
				}
				if missing && mode == "verify" {
					violations++
				}
				if mode == "register" && !missing {
					var edgeCount int64
					if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM garden_synapses WHERE user_id=? AND source_id=?`, row.owner, graphID).Scan(&edgeCount); err != nil {
						tx.Rollback()
						return err
					}
					if edgeCount == 0 {
						for _, text := range row.fields {
							if len(ParseMentions(text).Targets) > 0 {
								tx.Rollback()
								return errors.New("untracked Garden markers found; refusing registration")
							}
						}
					}
				}
				for i, text := range row.fields {
					markers := ParseMentions(text).Targets
					if mode == "check" {
						collisions += int64(len(markers))
						continue
					}
					if mode == "register" && len(markers) > 0 && missing {
						tx.Rollback()
						return errors.New("unregistered source contains Garden markers; refusing registration")
					}
					if mode != "verify" || missing {
						continue
					}
					stored, err := tx.QueryContext(ctx, `SELECT target_id,target_key_id FROM garden_synapses WHERE user_id=? AND source_id=? AND source_field=?`, row.owner, graphID, spec.fields[i])
					if err != nil {
						tx.Rollback()
						return err
					}
					set := map[Target]bool{}
					for stored.Next() {
						var target Target
						if err := stored.Scan(&target.ID, &target.Part); err != nil {
							stored.Close()
							tx.Rollback()
							return err
						}
						set[target] = true
					}
					if err := stored.Err(); err != nil {
						stored.Close()
						tx.Rollback()
						return err
					}
					stored.Close()
					for _, target := range markers {
						if !set[target] {
							violations++
						}
						delete(set, target)
					}
					violations += int64(len(set))
				}
				if passage != nil {
					resolved, newPassage, err := passage(ctx, tx, row.owner, row.id, mode)
					if err != nil {
						tx.Rollback()
						return err
					}
					if !resolved {
						unresolved++
					}
					if newPassage {
						passagesInserted++
					}
				}
			}
			if err := tx.Commit(); err != nil {
				return err
			}
			if mode == "register" {
				fmt.Fprintf(output, "%s: committed_batch=%d\n", spec.kind, len(batch))
				if len(batch) > 0 {
					committedBatches++
					if stopAfter > 0 && committedBatches == stopAfter {
						return errors.New("garden: injected interruption after committed batch")
					}
				}
			}
			count += int64(len(batch))
			if len(batch) < 500 {
				break
			}
		}
		fmt.Fprintf(output, "%s: rows=%d missing_or_inserted=%d conflicting_retired=%d markers=%d unresolved_passages=%d passages_inserted=%d violations=%d\n", spec.kind, count, inserted, retiredCount, collisions, unresolved, passagesInserted, violations)
		ownerIDs := make([]int64, 0, len(owners))
		for owner := range owners {
			ownerIDs = append(ownerIDs, owner)
		}
		sort.Slice(ownerIDs, func(i, j int) bool { return ownerIDs[i] < ownerIDs[j] })
		for _, owner := range ownerIDs {
			totals := owners[owner]
			fmt.Fprintf(output, "  owner=%d rows=%d missing_or_inserted=%d\n", owner, totals[0], totals[1])
		}
		if violations > 0 {
			return errors.New("Garden audit found integrity violations")
		}
	}
	if mode == "verify" {
		checks := map[string][]struct{ kind, query string }{
			"zapohteh": {
				{"book", `SELECT COUNT(*) FROM garden_neurons g LEFT JOIN books n ON n.user_id=g.user_id AND CAST(n.id AS CHAR)=g.source_key WHERE g.app='zapohteh' AND g.source_type='book' AND g.deleted_at IS NULL AND n.id IS NULL`},
				{"lesson", `SELECT COUNT(*) FROM garden_neurons g LEFT JOIN courses n ON n.user_id=g.user_id AND CAST(n.id AS CHAR)=g.source_key WHERE g.app='zapohteh' AND g.source_type='lesson' AND g.deleted_at IS NULL AND n.id IS NULL`},
				{"audible", `SELECT COUNT(*) FROM garden_neurons g LEFT JOIN audibles n ON n.user_id=g.user_id AND CAST(n.id AS CHAR)=g.source_key WHERE g.app='zapohteh' AND g.source_type='audible' AND g.deleted_at IS NULL AND n.id IS NULL`},
				{"author", `SELECT COUNT(*) FROM garden_neurons g LEFT JOIN authors n ON n.user_id=g.user_id AND CAST(n.id AS CHAR)=g.source_key WHERE g.app='zapohteh' AND g.source_type='author' AND g.deleted_at IS NULL AND n.id IS NULL`},
				{"lesson_note", `SELECT COUNT(*) FROM garden_neurons g LEFT JOIN notes n ON n.user_id=g.user_id AND CAST(n.id AS CHAR)=g.source_key WHERE g.app='zapohteh' AND g.source_type='lesson_note' AND g.deleted_at IS NULL AND n.id IS NULL`},
				{"book_note", `SELECT COUNT(*) FROM garden_neurons g LEFT JOIN book_notes n ON n.user_id=g.user_id AND CAST(n.id AS CHAR)=g.source_key WHERE g.app='zapohteh' AND g.source_type='book_note' AND g.deleted_at IS NULL AND n.id IS NULL`},
				{"lesson_highlight", `SELECT COUNT(*) FROM garden_neurons g LEFT JOIN course_highlights n ON n.user_id=g.user_id AND CAST(n.id AS CHAR)=g.source_key WHERE g.app='zapohteh' AND g.source_type='lesson_highlight' AND g.deleted_at IS NULL AND n.id IS NULL`},
				{"book_excerpt", `SELECT COUNT(*) FROM garden_neurons g LEFT JOIN book_excerpts n ON n.user_id=g.user_id AND CAST(n.id AS CHAR)=g.source_key WHERE g.app='zapohteh' AND g.source_type='book_excerpt' AND g.deleted_at IS NULL AND n.id IS NULL`},
			},
			"bennana":   {{"annotation", `SELECT COUNT(*) FROM garden_neurons g LEFT JOIN bennana_notes n ON n.user_id=g.user_id AND CAST(n.id AS CHAR)=g.source_key WHERE g.app='bennana' AND g.source_type='annotation' AND g.deleted_at IS NULL AND n.id IS NULL`}},
			"pineapple": {{"note", `SELECT COUNT(*) FROM garden_neurons g LEFT JOIN pineapple_notes n ON n.user_id=g.user_id AND CAST(n.id AS CHAR)=g.source_key WHERE g.app='pineapple' AND g.source_type='note' AND g.deleted_at IS NULL AND n.id IS NULL`}},
		}
		for _, check := range checks[app] {
			var extra int64
			if err := conn.QueryRowContext(ctx, check.query).Scan(&extra); err != nil {
				return err
			}
			if extra != 0 {
				return fmt.Errorf("Garden audit found %d extra %s identities", extra, check.kind)
			}
		}
		if app == "bennana" {
			rows, err := conn.QueryContext(ctx, `SELECT source_key FROM garden_neurons WHERE app='bennana' AND source_type='passage' AND deleted_at IS NULL`)
			if err != nil {
				return err
			}
			var unavailable int64
			for rows.Next() {
				var key string
				if err := rows.Scan(&key); err != nil {
					rows.Close()
					return err
				}
				if !validPassageKey(key) {
					unavailable++
				}
			}
			if err := rows.Err(); err != nil {
				rows.Close()
				return err
			}
			rows.Close()
			fmt.Fprintf(output, "historical_out_of_bounds_passages=%d\n", unavailable)
		}
		rows, err := conn.QueryContext(ctx, `SELECT g.user_id,g.source_type,g.source_key,s.source_field,s.target_key_id FROM garden_neurons g LEFT JOIN garden_synapses s ON s.user_id=g.user_id AND s.source_id=g.id WHERE g.app=?`, app)
		if err != nil {
			return err
		}
		for rows.Next() {
			var owner int64
			var kind, key string
			var field, part sql.NullString
			if err := rows.Scan(&owner, &kind, &key, &field, &part); err != nil {
				rows.Close()
				return err
			}
			identity := Identity{UserID: owner, App: app, SourceType: kind, SourceKey: key}
			if !identity.valid() || field.Valid && (!sourceRegistry[app+"/"+kind].fields[field.String] || !part.Valid || !allowedPart(part.String)) {
				rows.Close()
				return errors.New("Garden registry contains an invalid identity or edge")
			}
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return err
		}
		if err := rows.Close(); err != nil {
			return err
		}
		// Incoming references to retired targets or to parts that were cleared
		// are retained by design. Report them separately from integrity errors.
		broken, err := conn.QueryContext(ctx, `SELECT s.user_id,s.target_id,s.target_key_id FROM garden_synapses s JOIN garden_neurons source ON source.user_id=s.user_id AND source.id=s.source_id WHERE source.app=? AND source.deleted_at IS NULL ORDER BY s.user_id,s.target_id,s.target_key_id`, app)
		if err != nil {
			return err
		}
		type ownedTarget struct {
			owner  int64
			target Target
		}
		var all []ownedTarget
		for broken.Next() {
			var v ownedTarget
			if err := broken.Scan(&v.owner, &v.target.ID, &v.target.Part); err != nil {
				broken.Close()
				return err
			}
			all = append(all, v)
		}
		if err := broken.Err(); err != nil {
			broken.Close()
			return err
		}
		if err := broken.Close(); err != nil {
			return err
		}
		var unavailable int64
		for start := 0; start < len(all); {
			end := start
			for end < len(all) && all[end].owner == all[start].owner && end-start < batchSize {
				end++
			}
			targets := make([]Target, 0, end-start)
			for _, item := range all[start:end] {
				targets = append(targets, item.target)
			}
			tx, err := conn.BeginTx(ctx, nil)
			if err != nil {
				return err
			}
			valid, err := validateTargets(ctx, tx, all[start].owner, targets)
			if err != nil {
				tx.Rollback()
				return err
			}
			if err := tx.Commit(); err != nil {
				return err
			}
			for _, item := range all[start:end] {
				if !valid[item.target] {
					unavailable++
				}
			}
			start = end
		}
		fmt.Fprintf(output, "retained_unavailable_links=%d\n", unavailable)
		var inactive int
		if err := conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM garden_synapses s JOIN garden_neurons g ON g.user_id=s.user_id AND g.id=s.source_id WHERE g.app=? AND g.deleted_at IS NOT NULL`, app).Scan(&inactive); err != nil {
			return err
		}
		if inactive > 0 {
			return errors.New("retired Garden sources retain outgoing links")
		}
	}
	return nil
}

func allowedPart(part string) bool {
	id, err := strconv.ParseInt(part, 10, 64)
	return err == nil && id > 0 && strconv.FormatInt(id, 10) == part
}

func maintenancePreflight(ctx context.Context, conn *sql.Conn, app string, specs []scanSpec) error {
	for _, spec := range specs {
		var last int64
		for {
			rows, err := conn.QueryContext(ctx, spec.query, last)
			if err != nil {
				return err
			}
			var batch []maintenanceRow
			for rows.Next() {
				row := maintenanceRow{fields: make([]string, len(spec.fields))}
				dest := []any{&row.id, &row.owner}
				for i := range row.fields {
					dest = append(dest, &row.fields[i])
				}
				if err := rows.Scan(dest...); err != nil {
					rows.Close()
					return err
				}
				batch = append(batch, row)
			}
			if err := rows.Err(); err != nil {
				rows.Close()
				return err
			}
			if err := rows.Close(); err != nil {
				return err
			}
			for _, row := range batch {
				last = row.id
				id := Identity{UserID: row.owner, App: app, SourceType: spec.kind, SourceKey: strconv.FormatInt(row.id, 10)}
				if !id.valid() {
					return errors.New("invalid native source identity")
				}
				var graphID int64
				var retired sql.NullString
				err := conn.QueryRowContext(ctx, `SELECT id,deleted_at FROM garden_neurons WHERE user_id=? AND app=? AND source_type=? AND source_key=?`, id.UserID, id.App, id.SourceType, []byte(id.SourceKey)).Scan(&graphID, &retired)
				missing := errors.Is(err, sql.ErrNoRows)
				if err != nil && !missing {
					return err
				}
				if retired.Valid {
					return errors.New("retired identity matches an existing native source")
				}
				for i, text := range row.fields {
					markers := ParseMentions(text).Targets
					if missing && len(markers) > 0 {
						return errors.New("unregistered source contains Garden markers")
					}
					if missing {
						continue
					}
					stored, err := conn.QueryContext(ctx, `SELECT target_id,target_key_id FROM garden_synapses WHERE user_id=? AND source_id=? AND source_field=?`, row.owner, graphID, spec.fields[i])
					if err != nil {
						return err
					}
					set := map[Target]bool{}
					for stored.Next() {
						var target Target
						if err := stored.Scan(&target.ID, &target.Part); err != nil {
							stored.Close()
							return err
						}
						set[target] = true
					}
					if err := stored.Err(); err != nil {
						stored.Close()
						return err
					}
					if err := stored.Close(); err != nil {
						return err
					}
					for _, target := range markers {
						if !set[target] {
							return errors.New("untracked Garden marker")
						}
						delete(set, target)
					}
					if len(set) != 0 {
						return errors.New("Garden links do not match saved text")
					}
				}
			}
			if len(batch) < 500 {
				break
			}
		}
	}
	return nil
}
