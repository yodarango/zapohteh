package main

import (
	"log"
	"zapohteh/internal/db"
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
	log.Print("MySQL migrations complete")
}
