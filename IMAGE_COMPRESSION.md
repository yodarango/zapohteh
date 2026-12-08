# Image compression

Configure `MORAH_URL` (the service base URL, without `/compress`) and
`MORAH_API_KEY` (the Morah service's `API_KEY`) privately in the backend
environment or `.env`. Use a trusted private network or HTTPS. A Docker container's
`127.0.0.1` is not the host or another container. Do not commit credentials.

Static images are sent to Morah before storage. Course and library AI covers use
WebP quality 80 within 1600×1600; educational chapter images, article imports,
lesson image attachments, library source/excerpt photos and audiobook image
inputs use WebP quality 88 at original dimensions. GIF, animated PNG/WebP and
SVG are preserved or, where the existing library photo pipeline cannot preserve
animation, rejected. PDF, audio, video and other unsupported files are unchanged.
Existing files are not converted. Morah strips metadata and may produce larger
output; quality does not specify a target file size.

The service accepts at most 10 MiB of input by default. Requests have a 30-second
timeout and retry one busy response. If Morah is unavailable, supported static
images are not silently stored uncompressed. AI generation can incur a cost before
a later compression failure; generated images are not retained in that case.
Library OCR still operates locally on a validated PNG before a photo is saved.
The library retains previously stored PNG images and accepts JPEG/PNG uploads
with its existing 20-megapixel limit. Library photos and imported content may be
sent to the Morah server; choose its deployment location accordingly.