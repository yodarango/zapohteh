// Migrate images with the application stopped and a verified backup of MySQL,
// CONTENT_DIR and ATTACHMENT_DIR. Dry-run is the default.
package main

import (
	"bytes"
	"database/sql"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"

	"zapohteh/internal/db"
	"zapohteh/internal/utils"
)

var userDir = regexp.MustCompile(`^user_([0-9]+)$`)
var imageID = regexp.MustCompile(`^[a-f0-9]{32}$`)
var bookDir = regexp.MustCompile(`^book_[0-9]+$`)

func copyVerified(source, target string, apply bool) error {
	info, err := os.Lstat(source)
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return fmt.Errorf("not a regular file: %s", source)
	}
	data, err := os.ReadFile(source)
	if err != nil {
		return err
	}
	fmt.Printf("%s -> %s\n", source, target)
	if !apply {
		return nil
	}
	if err := writeVerified(target, data, info.Mode().Perm()); err != nil {
		return err
	}
	return os.Remove(source)
}

func writeVerified(path string, data []byte, mode os.FileMode) error {
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, mode)
	if os.IsExist(err) {
		info, e := os.Lstat(path)
		if e != nil || !info.Mode().IsRegular() {
			return fmt.Errorf("destination is not a regular file: %s", path)
		}
		previous, e := os.ReadFile(path)
		if e != nil {
			return e
		}
		if !bytes.Equal(previous, data) {
			return fmt.Errorf("destination differs: %s", path)
		}
		return nil
	}
	if err != nil {
		return err
	}
	_, writeErr := f.Write(data)
	if writeErr == nil {
		writeErr = f.Sync()
	}
	closeErr := f.Close()
	if writeErr != nil || closeErr != nil {
		os.Remove(path)
		if writeErr != nil {
			return writeErr
		}
		return closeErr
	}
	check, err := os.ReadFile(path)
	if err != nil || !bytes.Equal(check, data) {
		os.Remove(path)
		return fmt.Errorf("verification failed for %s", path)
	}
	return nil
}

func migrateLibrary(conn *sql.DB, apply bool) error {
	rows, err := conn.Query("SELECT id,user_id FROM library_images WHERE OCTET_LENGTH(image_data)>0 ORDER BY user_id,id")
	if err != nil {
		return err
	}
	type item struct {
		id   string
		user uint
	}
	var items []item
	for rows.Next() {
		var x item
		if err := rows.Scan(&x.id, &x.user); err != nil {
			rows.Close()
			return err
		}
		items = append(items, x)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, x := range items {
		if !imageID.MatchString(x.id) {
			return fmt.Errorf("invalid image ID %q", x.id)
		}
		var data []byte
		if err := conn.QueryRow("SELECT image_data FROM library_images WHERE id=? AND user_id=?", x.id, x.user).Scan(&data); err != nil {
			return err
		}
		ext := ""
		switch http.DetectContentType(data) {
		case "image/png":
			ext = ".png"
		case "image/webp":
			ext = ".webp"
		default:
			return fmt.Errorf("unsupported library image %s", x.id)
		}
		path := filepath.Join(utils.LibraryImageDir(x.user), x.id+ext)
		fmt.Printf("MySQL library image %s (user %d) -> %s\n", x.id, x.user, path)
		if !apply {
			continue
		}
		if err := writeVerified(path, data, 0600); err != nil {
			return err
		}
		result, err := conn.Exec("UPDATE library_images SET size_bytes=?,image_data=X'' WHERE id=? AND user_id=? AND image_data=?", len(data), x.id, x.user, data)
		if err != nil {
			return err
		}
		count, err := result.RowsAffected()
		if err != nil || count != 1 {
			return fmt.Errorf("image %s changed during migration", x.id)
		}
	}
	return nil
}

func migrateCourses(apply bool) error {
	users, err := os.ReadDir(utils.ContentDir())
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	for _, user := range users {
		match := userDir.FindStringSubmatch(user.Name())
		if !user.IsDir() || match == nil {
			continue
		}
		id, err := strconv.ParseUint(match[1], 10, 32)
		if err != nil {
			return err
		}
		root := filepath.Join(utils.ContentDir(), user.Name())
		courses, err := os.ReadDir(root)
		if err != nil {
			return err
		}
		for _, course := range courses {
			if !course.IsDir() || course.Name() == "images" {
				continue
			}
			source := filepath.Join(root, course.Name(), "images")
			info, err := os.Lstat(source)
			if os.IsNotExist(err) {
				continue
			}
			if err != nil {
				return err
			}
			if !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
				return fmt.Errorf("unsafe images directory: %s", source)
			}
			files, err := os.ReadDir(source)
			if err != nil {
				return err
			}
			for _, file := range files {
				if file.IsDir() || !utils.IsImageExtension(filepath.Ext(file.Name())) {
					continue
				}
				if err := copyVerified(filepath.Join(source, file.Name()), filepath.Join(utils.CourseImageDir(uint(id), course.Name()), file.Name()), apply); err != nil {
					return err
				}
			}
			if apply {
				_ = os.Remove(source)
			}
		}
	}
	return nil
}

func migrateAttachments(conn *sql.DB, apply bool) error {
	rows, err := conn.Query(`SELECT f.id, f.extension, c.user_id, c.id FROM lesson_files f JOIN courses c ON c.id=f.course_id WHERE f.extension IN ('.png','.webp','.jpg','.jpeg','.svg','.gif')`)
	if err != nil {
		return err
	}
	type item struct {
		id, ext string
		user    uint
		course  int
	}
	var items []item
	for rows.Next() {
		var x item
		if err := rows.Scan(&x.id, &x.ext, &x.user, &x.course); err != nil {
			rows.Close()
			return err
		}
		items = append(items, x)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, x := range items {
		if !imageID.MatchString(x.id) {
			return fmt.Errorf("invalid attachment ID %q", x.id)
		}
		oldDir, err := utils.LessonAttachmentDir(x.user, x.course)
		if err != nil {
			return err
		}
		source, target := filepath.Join(oldDir, x.id), filepath.Join(utils.LessonImageDir(x.user, x.course), x.id+x.ext)
		if _, err := os.Lstat(source); os.IsNotExist(err) {
			if _, e := os.Lstat(target); e == nil {
				continue
			}
			return fmt.Errorf("missing attachment image %s", source)
		} else if err != nil {
			return err
		}
		if err := copyVerified(source, target, apply); err != nil {
			return err
		}
	}
	root, err := utils.AttachmentDir()
	if err != nil {
		return err
	}
	users, err := os.ReadDir(root)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	for _, user := range users {
		match := userDir.FindStringSubmatch(user.Name())
		if !user.IsDir() || match == nil {
			continue
		}
		id, err := strconv.ParseUint(match[1], 10, 32)
		if err != nil {
			return err
		}
		dirs, err := os.ReadDir(filepath.Join(root, user.Name()))
		if err != nil {
			return err
		}
		for _, dir := range dirs {
			if !dir.IsDir() || !bookDir.MatchString(dir.Name()) {
				continue
			}
			source := filepath.Join(root, user.Name(), dir.Name(), "excerpts")
			files, err := os.ReadDir(source)
			if os.IsNotExist(err) {
				continue
			}
			if err != nil {
				return err
			}
			for _, file := range files {
				if file.IsDir() || !utils.IsImageExtension(filepath.Ext(file.Name())) {
					continue
				}
				target := filepath.Join(utils.UserImageDir(uint(id)), "private", dir.Name(), "excerpts", file.Name())
				if err := copyVerified(filepath.Join(source, file.Name()), target, apply); err != nil {
					return err
				}
			}
			if apply {
				_ = os.Remove(source)
				_ = os.Remove(filepath.Dir(source))
			}
		}
	}
	return nil
}

func main() {
	apply := flag.Bool("apply", false, "move files and clear migrated database blobs; stop the app and back up first")
	flag.Parse()
	conn, err := db.DBConnection()
	if err != nil {
		log.Fatal(err)
	}
	defer conn.Close()
	if *apply {
		var found int
		if err := conn.QueryRow(`SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='library_images' AND column_name='size_bytes'`).Scan(&found); err != nil || found != 1 {
			log.Fatal("Apply schema migrations before moving images")
		}
	}
	if !*apply {
		fmt.Println("DRY RUN: no files or database rows will be changed")
	}
	for _, fn := range []func() error{func() error { return migrateLibrary(conn, *apply) }, func() error { return migrateCourses(*apply) }, func() error { return migrateAttachments(conn, *apply) }} {
		if err := fn(); err != nil {
			log.Fatal(err)
		}
	}
	_, _ = io.WriteString(os.Stdout, "Image migration complete.\n")
}
