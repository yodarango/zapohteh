package main

import (
	"flag"
	"fmt"
	"log"

	"zapohteh/internal/db"
	"zapohteh/internal/models"
	"zapohteh/repo"
)

func main() {
	apply := flag.Bool("apply", false, "copy legacy chapters into MySQL; stop app workers and back up first")
	flag.Parse()
	conn, err := db.DBConnection()
	if err != nil {
		log.Fatal(err)
	}
	defer conn.Close()
	if err := db.CheckSchema(conn); err != nil {
		log.Fatal(err)
	}
	models.SetModelsConfig(repo.NewAppRepo(nil, db.NewDBConnection(conn)))
	rows, err := conn.Query("SELECT user_id,title FROM courses ORDER BY id")
	if err != nil {
		log.Fatal(err)
	}
	type course struct {
		userID uint
		title  string
	}
	var courses []course
	for rows.Next() {
		var c course
		if err := rows.Scan(&c.userID, &c.title); err != nil {
			log.Fatal(err)
		}
		courses = append(courses, c)
	}
	if err := rows.Err(); err != nil {
		log.Fatal(err)
	}
	rows.Close()
	if !*apply {
		fmt.Println("DRY RUN: no data will be changed")
	}
	var count int
	for _, c := range courses {
		migrated, err := models.MigrateLegacyCourse(c.userID, c.title, *apply)
		if err != nil {
			log.Fatalf("user %d course %q: %v", c.userID, c.title, err)
		}
		if migrated {
			count++
			fmt.Printf("user %d course %q\n", c.userID, c.title)
		}
	}
	fmt.Printf("%d legacy documents processed; original files were retained.\n", count)
}
