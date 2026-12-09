---
modified: Wednesday, December 9th 2026, 8:47:41 pm
---
# Research guide

## Install
1. Install [Obsidian](https://obsidian.md), Node 22+ and (optional) Zotero.
2. Download the repo <https://github.com/benvdl26/research-vault-starter> and open the folder as a vault (or copy its `.obsidian`, `Scripts` and `13 - Research/Templates` into yours).
3. Settings → Community plugins → turn on, and trust the plugins.
4. Add the Relay shared folder.
5. Todoist: paste your own API token in its settings (not included).

## Plugins
- **PDF++**: open a PDF in `Papers`, select text, pick a color to copy a link plus the quote. Paste into a note. Backlinks highlight in the PDF.
- **Zotero import**: see below.
- **ZotLit**: browse, cite and pull annotations (needs Zotero + the ZotLit add-on).
- **Omnisearch** (Ctrl+0): search notes and PDFs. **Dataview**: tables of papers and tasks.

## Zotero import
1. Join the shared Zotero group library and let it sync.
2. Command palette → "Templater: Zotero Import.md" (or bind a hotkey). Keep a note open.
3. It reads your local Zotero, so wait for Zotero to finish syncing first.

It does two things: makes one note per Zotero item in `Source notes` (skipping papers already there, matched by DOI or title), then copies any PDFs into `Papers` and links them in the note. Run it again whenever new papers or PDFs appear. It only adds; it never edits or overwrites your notes.

**PDFs do not sync through Relay.** Notes sync; PDFs don't. Each person gets their own PDFs from the Zotero group library by running the import. If a paper has no PDF, attach it to the item in the group library in Zotero (Add Attachment → File), let Zotero sync, then run the import again. Don't drop PDFs straight into `Papers` for others to see.

PDF++ highlights are links in notes, so they sync. They only show once you have the PDF with the same name.

## Note structure
Inspired by The Effortless Academic: read once, capture once, build up.
- **Papers**: the PDFs.
- **Source notes**: one per paper, in its own words. Quotes carry a PDF link.
- **Ideas**: one claim per note, written by you, linked to source notes.
- **Indexes**: one hub per topic or project, listing the papers and ideas.
- **Operations**: the actual work (question, outline, draft) built from ideas.

Rule: link, don't copy. Every idea points to its source; every output points to its ideas.
