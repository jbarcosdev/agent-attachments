# Changelog

All notable changes to `agent-attachments` are written here, newest first. The format follows [Keep a Changelog](https://keepachangelog.com) and the versions follow [semantic versioning](https://semver.org).

## 0.1.3

### Changed

- Excel cells with a built-in currency format whose code the file does not declare are written as the stored number, instead of assuming `$`.

## 0.1.2

### Changed

- Excel cells with a currency format keep their symbol, sign or parentheses and decimals.
- Excel percentages follow the decimals of their format: `0.00%` gives `15.50%` instead of `15.5%`, and `0%` gives `16%`.

## 0.1.1

### Changed

- Published from GitHub Actions with npm provenance. The code is the same as in 0.1.0.

## 0.1.0

### Added

- `extract` turns text, Markdown, CSV, JSON, HTML, docx, pptx, xlsx and PDF files into Markdown or plain text, with limits and typed errors.
- One function per format that needs conversion: `extractHtml`, `extractDocx`, `extractPptx`, `extractXlsx` and `extractPdf`.
- Documentation in `docs`, with an integration guide for people and coding agents.
