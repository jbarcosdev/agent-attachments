# Changelog

All notable changes to `agent-attachments` are written here, newest first. The format follows [Keep a Changelog](https://keepachangelog.com) and the versions follow [semantic versioning](https://semver.org).

## 0.1.1

### Changed

- Published from GitHub Actions with npm provenance. The code is the same as in 0.1.0.

## 0.1.0

### Added

- `extract` turns text, Markdown, CSV, JSON, HTML, docx, pptx, xlsx and PDF files into Markdown or plain text, with limits and typed errors.
- One function per format that needs conversion: `extractHtml`, `extractDocx`, `extractPptx`, `extractXlsx` and `extractPdf`.
- Documentation in `docs`, with an integration guide for people and coding agents.
