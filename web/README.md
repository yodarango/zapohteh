# Zapohteh

## Background course creation

Course creation is queued in MySQL and processed by the application server. Once
the Create page confirms that a job is queued, the browser can be closed; returning
to Create shows the saved status. A single application instance must run the
worker: starting a second instance against the same database would incorrectly
mark another instance's running jobs as interrupted. After a server restart,
queued jobs continue and jobs that were running are marked interrupted; partial
course content is retained and a new title is needed to start again.

PDF imports are staged until processing finishes. Set `JOB_UPLOAD_DIR` to a private,
persistent directory outside `CONTENT_DIR` and outside any static-file root. The
included Compose configuration mounts `./job-uploads` separately; customize it
with `HOST_JOB_UPLOAD_PATH`. Without `JOB_UPLOAD_DIR`, uploads are stored in a
`.course-job-uploads` sibling of `CONTENT_DIR`. A browser must remain open until
its upload and job submission have been confirmed. Temporary files can contain
private documents and are deleted after processing or interruption; orphaned
files are cleaned up after 24 hours.

PDF extraction uses Poppler and Tesseract as fallbacks, and MuPDF's `mutool` to
recover some PDFs whose page structure the Go parser cannot read. The Docker
images include these utilities; install them separately for local Go development.

Virtual imports can optionally translate extracted PDF or article content into
English, Italian, Spanish, or German. The original language is kept by default.
Translation sends extracted text to the configured AI provider in chunks, may incur
costs, and adds a translation step to creation progress. AI output may contain
translation or formatting errors. A failed translation fails the job instead of
silently saving the original as translated; partial reserved lessons may remain.
Existing Virtuals are not modified by this creation-time option.

Virtual imports require a material type (book, article, essay, or blog). Owners
can change it using Edit Virtual. Existing Virtuals remain unclassified until
their owners choose a type; import jobs queued before this change also remain
unclassified. The field is stored on `courses`, shared by Virtuals
and courses. Before starting this version, back up MySQL and run `go run ./cmd/migrate`
(or the deployment's equivalent migrator) to apply migration 0016.

Optional course-ready emails use the existing `SMTP_HOST`, `SMTP_PORT`,
`SMTP_USERNAME`, `SMTP_PASSWORD`, and `FROM_EMAIL` settings. Set `BASE_URL` to
the public absolute application URL. Email is attempted independently of course
creation and retried up to three times; a failed email does not fail the course.

AI-powered learning companion. Research any topic with AI and turn it into structured courses. Track your reading progress, chat with an AI assistant, and organize your learning by subjects.

## What's included

- Go backend with authentication, JWT, and AI-powered course generation
- MySQL database setup with explicit migrations (see `../MYSQL_MIGRATION.md`)
- React frontend with Vite, React Router, and a custom design system
- Docker and Docker Compose configuration
- Email templates for verification, welcome, and password reset

## NAMING CONVENTIONS

- All dates prefixed with at are in `time.Time` format
- All dates suffixed with `Date` are in `string` format
- Function that return Date structs must return the date `2000-01-01 00:00:00` if there is no date to return. This is to avoid returning a `&reference` of date to allow for `nil`
