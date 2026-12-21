package main

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"os"

	"github.com/joho/godotenv"
	"zapohteh/api"
	"zapohteh/config"
	"zapohteh/internal/db"
	"zapohteh/internal/garden"
	"zapohteh/internal/logger"
	"zapohteh/internal/models"
	"zapohteh/repo"
)

func main() {
	if len(os.Args) > 1 {
		if err := gardenCommand(os.Args[1:]); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	errorLogger, err := logger.New("logs")
	if err != nil {
		log.Fatalf("Unable to initialize error logger: %v", err)
	}
	defer errorLogger.Close()
	log.SetOutput(errorLogger)
	log.SetFlags(log.Ldate | log.Ltime | log.Lmicroseconds | log.Lshortfile)

	// set up the db
	conn, err := db.DBConnection()

	// there is no point to continue after this if the db fails
	if err != nil {
		log.Fatalf("database connection failed: %v", err)
	}

	// Schema changes are an explicit deployment step, before workers start.
	if err := db.CheckSchema(conn); err != nil {
		log.Fatalf("database schema check failed: %v", err)
	}
	if err := garden.CheckSchema(context.Background(), conn); err != nil {
		log.Fatalf("Garden schema check failed: %v", err)
	}

	dbConfig := db.NewDBConnection(conn)
	defer dbConfig.Conn.Close()

	// set up the app
	// Load environment variables from a .env file if present, but do not fail
	// if the file is missing (e.g. when running in Docker with env vars injected).
	_ = godotenv.Load()
	env := os.Getenv("ENV")
	appConfig := config.NewAppConfig(env)

	appRepo := repo.NewAppRepo(appConfig, dbConfig)

	// pass repo to all necessary components
	api.SetRouterConfig(appRepo)
	models.SetModelsConfig(appRepo)
	api.StartVirtualNarrationWorkers()
	api.StartAudibleLinkWorkers()
	if err := api.StartCourseJobWorkers(); err != nil {
		log.Fatalf("unable to start course job workers: %v", err)
	}

	// inizialize the server
	addr := os.Getenv("LISTEN_ADDR")
	if addr == "" {
		addr = ":8014"
	}
	server := &http.Server{
		Addr:           addr,
		Handler:        api.Router(),
		MaxHeaderBytes: 5 << 20,
	}

	err = server.ListenAndServe()
	if err != nil {
		log.Fatalf("error starting server: %v", err)
	}
}

func gardenCommand(args []string) error {
	if len(args) < 2 || args[0] != "garden" {
		return fmt.Errorf("usage: server garden check|verify|register --apply")
	}
	mode := args[1]
	if mode == "reset-preview" || mode == "reset-apply" {
		if len(args) != 2 {
			return fmt.Errorf("invalid reset command")
		}
		conn, err := db.DBConnection()
		if err != nil {
			return err
		}
		defer conn.Close()
		return garden.ResetLegacyLinks(context.Background(), conn, mode == "reset-apply", os.Stdout)
	}
	if mode == "register" {
		if len(args) != 3 || args[2] != "--apply" {
			return fmt.Errorf("registration requires --apply")
		}
	} else if (mode != "check" && mode != "verify") || len(args) != 2 {
		return fmt.Errorf("unknown Garden command")
	}
	conn, err := db.DBConnection()
	if err != nil {
		return err
	}
	defer conn.Close()
	if mode == "check" {
		pending, err := garden.CheckSchemaOrPending(context.Background(), conn)
		if err != nil {
			return err
		}
		if pending {
			fmt.Fprintln(os.Stdout, "Garden schema pending; scanning original source fields only")
			return garden.PreflightSources(context.Background(), conn, "zapohteh", os.Stdout)
		}
	}
	if err := db.CheckSchema(conn); err != nil {
		return err
	}
	if err := garden.CheckSchema(context.Background(), conn); err != nil {
		return err
	}
	return garden.Maintenance(context.Background(), conn, "zapohteh", mode, os.Stdout, nil)
}
