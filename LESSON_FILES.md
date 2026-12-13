# Lesson attachments

Open the **Assets** tab in an authenticated course or Virtual reader.
Lesson owners can upload and delete files; accepted collaborators can list,
download and preview them. Public share tokens do not grant attachment access.
Owner-only means the owner of each lesson, not an application-wide administrator.

Supported extensions: PDF, TXT, MD, PNG, WebP, JPG/JPEG, SVG, MP3, MP4, MOV,
HTML/HTM (case insensitive). The server checks basic format signatures and requires
UTF-8 for text formats. These checks are not antivirus scanning or full format
validation. Static JPEG, PNG and WebP uploads are limited to 10 MiB and compressed
to WebP; animated PNG/WebP and SVG are preserved unchanged. Other files are limited
to 50 MiB. Limits: 100 files / 500 MB per lesson, 5 MB per HTML
preview. Nginx's request-body limit must exceed 51 MB. Multiple supported files of
different types can be selected or dropped together; they are uploaded sequentially
with a progress indicator and individual error reporting. Closing the Assets panel
interrupts the remaining queue. Original filenames are metadata, never disk paths.
Asset previews have their own authenticated page under the lesson's `/assets/`
route. The URL includes the file ID to distinguish files with the same name;
the close control returns to the lesson.
The list also includes the lesson's current and previous cover and chapter images,
imported images, and installed Virtual narration when present. These lesson media
files can be previewed and downloaded but not deleted from Assets. Image previews
support zoom and pan. Generated lesson text is stored as lesson content, not as an
attachment, and is not listed as a separate file.

PDF previews use the browser's built-in PDF viewer without an iframe sandbox,
because Chromium blocks its PDF viewer inside sandboxed frames. Only open PDFs
you trust; browser-specific PDF features and security settings apply. HTML and
other preview isolation is unchanged.

New Virtuals imported from a PDF also retain the original PDF in Assets using
its uploaded filename. It is a regular private attachment: the owner can delete
it, and accepted collaborators can preview or download it. This does not recover
PDFs from older imports whose temporary uploads have already been removed.

## Storage and deployment

MySQL migration `0003_lesson_files.sql` adds attachment metadata, not file blobs.
Run the explicit migrator before starting the new server:

```sh
docker compose build zapohteh_app
docker compose up -d zapohteh_mysql
docker compose run --rm --no-deps zapohteh_app ./migrate
docker compose up -d --no-build zapohteh_app
```

The deployment script includes this migration step. Back up MySQL before schema
changes; the image rollback path does not reverse database migrations.

`ATTACHMENT_DIR` must be outside `CONTENT_DIR`. In Docker it is `/app/secuted_data`.
The host directory defaults to `secuted_data` beside `HOST_DATA_PATH` (or `./secuted_data`
when the content directory uses its default `./data`). `HOST_ATTACHMENT_PATH` can
override that host location. Local development also defaults to `secuted_data` next to
the content directory. For example, host content at `/var/www/repos/zapohteh/data`
uses `/var/www/repos/zapohteh/secuted_data` for non-image attachments. Those files are stored
under `user_<owner ID>/lesson_<database ID>/<random file ID>`. Image attachments are
stored under `CONTENT_DIR/user_<owner ID>/images/private/lesson_<database ID>/`.
Lesson deletion removes both directories.
Back up this directory along with MySQL; do not expose it through Nginx or `/data/`.
The folder name does not enforce browser isolation; authenticated endpoints and
the iframe sandbox below still provide those protections. Before upgrading, back up
existing attachments and stop all app instances and workers. Rename the old `sandbox`
directory (or older `.lesson-files` directory) to `secuted_data` beside the content
directory, then restart the app. If the destination already exists, reconcile the
directories without overwriting files. Alternatively, retain the old location by
setting `HOST_ATTACHMENT_PATH` for Docker or `ATTACHMENT_DIR` for local development.
Changing the default or mount does not automatically migrate existing files.

## HTML preview isolation and limitations

An authenticated request retrieves a prepared document, which the UI renders only
in an iframe with `sandbox="allow-scripts"` and no `allow-same-origin`, top-navigation,
forms, popups or downloads permission. A CSP meta element is placed first in the
document head; the preview endpoint also sends a CSP sandbox response header.
The meta policy restricts resources, not sandbox flags; the iframe enforces those.
Inline scripts/styles and embedded data/blob images/media are permitted. External
scripts, fetch/XHR, workers, frames, forms and remote resources are blocked by policy.
Static external links, base elements and uploaded HTTP-equivalent meta tags are
removed in the preview only. Original downloads remain unchanged.

This is isolation, not sanitization of arbitrary JavaScript. The frame cannot read
the parent app's DOM, cookies or localStorage under the same-origin policy, but code
can still consume CPU/memory, display deceptive content, send postMessage, and
attempt to navigate its own frame. CSP is not a guaranteed network firewall;
do not promise zero outbound communication or execution-time limits. Never add a
permissive message handler in the parent or combine scripts with same-origin access.
For arbitrary hostile third-party HTML, use an independently isolated serving
origin and additional controls rather than treating this preview as a full sandbox VM.

HTML with external assets or companion relative files may not work. This feature
supports self-contained documents like the historical peoples tree. SVG is displayed
as an image rather than an interactive document. All downloads use attachment disposition, octet-stream MIME type,
no-store caching, nosniff and a restrictive CSP. Opening a downloaded HTML/SVG file
outside the application is outside this sandbox: only open files you trust.