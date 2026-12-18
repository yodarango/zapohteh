package main

import (
	"log"
	"zapohteh/internal/db"
	"zapohteh/internal/models"
	"zapohteh/repo"
)

func main() {
	conn, err := db.DBConnection()
	if err != nil {
		log.Fatal(err)
	}
	defer conn.Close()
	if err := db.RunMigrations(conn); err != nil {
		log.Fatal(err)
	}
	models.SetModelsConfig(repo.NewAppRepo(nil, db.NewDBConnection(conn)))
	count, err := models.BackfillAudibleVirtualText(conn)
	if err != nil {
		log.Fatalf("audible Virtual text backfill failed; fix the source or content directory and rerun migrate: %v", err)
	}
	log.Printf("Audible Virtual text backfill complete: %d copied", count)
	log.Print("MySQL migrations complete")
}
