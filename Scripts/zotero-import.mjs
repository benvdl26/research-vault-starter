// zotero-import.mjs
// Reads the Zotero library (a READ-ONLY copy of zotero.sqlite) and creates one literature note per item in
// "13 - Research/Source notes", copying each item's first PDF into "13 - Research/Papers" and linking it.
//
// Usage (needs Node 22+):
//   node --no-warnings Scripts/zotero-import.mjs --vault "." [--zotero "<path to Zotero folder>"] [--apply] [--limit N] [--add-pdfs]
//
// Without --apply it is a DRY RUN: it writes nothing and prints what it would do.
// It never writes to Zotero, never overwrites an existing note or PDF, and skips items that already have a note
// (found by the `zotero_key` property). Safe to run again to pick up new items.

import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const vault = opt('--vault');
const zoteroDir = opt('--zotero', path.join(os.homedir(), 'Zotero'));
const apply = args.includes('--apply');
const groupNames = args.flatMap((a, i) => (a === '--group' ? [args[i + 1]] : [])); // import one named group library (repeatable)
const limit = Number(opt('--limit', '0')) || Infinity;
if (!vault) { console.error('Missing --vault'); process.exit(1); }

const notesDir = path.join(vault, '13 - Research', 'Source notes');
const pdfDir = path.join(vault, '13 - Research', 'Papers');

// 1. Read-only copy of the Zotero database (the original is never opened for writing).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zotero-copy-'));
for (const f of ['zotero.sqlite', 'zotero.sqlite-wal']) {
  const src = path.join(zoteroDir, f);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(tmp, f));
}
const db = new DatabaseSync(path.join(tmp, 'zotero.sqlite'), { readOnly: true });
const all = (sql, ...p) => db.prepare(sql).all(...p);

// 2. Keys that already have a note.
const existing = new Set();
const normT = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const normD = (d) => String(d ?? '').toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '').trim();
const seenTitles = new Set(); // titles of every note already in Source material (with or without zotero_key)
const seenDois = new Set();
const walk = (dir) => {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith('.md')) {
      const txt = fs.readFileSync(p, 'utf8');
      const m = txt.match(/^zotero_key:\s*"?([A-Z0-9]{8})"?\s*$/m);
      if (m) existing.add(m[1]);
      const h1 = txt.match(/^# (.+)$/m)?.[1];
      const tp = txt.match(/^title:\s*"?(.+?)"?\s*$/m)?.[1];
      for (const t of [h1, tp]) if (t && normT(t).length > 15) seenTitles.add(normT(t));
      const dp = txt.match(/^doi:\s*"?(\S+?)"?\s*$/m)?.[1];
      if (dp) seenDois.add(normD(dp));
    }
  }
};
walk(notesDir);

// 2b. --add-pdfs: for notes I already created that have no PDF link, check whether Zotero has a PDF for the item now.
// Copies the PDF into "13 - Research/Papers" and adds a `pdf` property and a PDF link to that note. Nothing else is changed.
// All live (not trashed) top-level items in every library, with normalised title and DOI, for matching.
let _cand;
const candidates = () => _cand ??= all(`
  select i.itemID,
    (select v.value from itemData d join fields f using(fieldID) join itemDataValues v using(valueID) where d.itemID = i.itemID and f.fieldName = 'title') title,
    (select v.value from itemData d join fields f using(fieldID) join itemDataValues v using(valueID) where d.itemID = i.itemID and f.fieldName = 'DOI') doi
  from items i join itemTypes t using(itemTypeID)
  where t.typeName not in ('attachment','note','annotation') and i.itemID not in (select itemID from deletedItems)`)
  .map((r) => ({ itemID: r.itemID, title: normT(r.title), doi: r.doi ? normD(r.doi) : '' }));
if (args.includes('--add-pdfs')) {
  const found = [];
  if (fs.existsSync(notesDir)) {
    for (const f of fs.readdirSync(notesDir)) {
      if (!f.endsWith('.md')) continue;
      const np = path.join(notesDir, f);
      const s = fs.readFileSync(np, 'utf8');
      const key = s.match(/^zotero_key:s*"?([A-Z0-9]{8})"?s*$/m)?.[1];
      if (!key || /^pdf:/m.test(s)) continue;
      const pdfOf = (where, ...p) => all(`
        select a.key, ia.path from itemAttachments ia join items a on a.itemID = ia.itemID
        join items p on p.itemID = ia.parentItemID
        where ${where} and ia.contentType = 'application/pdf' and ia.linkMode in (0, 1)
          and a.itemID not in (select itemID from deletedItems) order by ia.itemID`, ...p)[0];
      let att = pdfOf('p.key = ?', key);
      if (!att) {
        // The note's item may have moved to another library (e.g. a group library) or been trashed: match by DOI, then title.
        const nd = normD(s.match(/^doi:s*"?(S+?)"?s*$/m)?.[1]);
        const nt = normT(s.match(/^title:s*"?(.+?)"?s*$/m)?.[1]);
        for (const c of candidates()) {
          if ((nd && c.doi === nd) || (nt.length > 15 && c.title === nt)) { att = pdfOf('p.itemID = ?', c.itemID); if (att) break; }
        }
      }
      if (!att || !att.path) continue;
      const src = att.path.startsWith('storage:') ? path.join(zoteroDir, 'storage', att.key, att.path.slice(8)) : att.path;
      if (!fs.existsSync(src)) continue;
      found.push({ np, s, src, base: f.slice(0, -3) });
    }
  }
  console.log(`${apply ? 'APPLY' : 'DRY RUN'} --add-pdfs: ${found.length} note(s) have a new PDF in Zotero`);
  for (const x of found) {
    console.log(' - ' + x.base);
    if (!apply) continue;
    fs.mkdirSync(pdfDir, { recursive: true });
    const pdfName = x.base + '.pdf';
    const dest = path.join(pdfDir, pdfName);
    if (!fs.existsSync(dest)) fs.copyFileSync(x.src, dest);
    let t = x.s.replace(/^---\r?\n([\s\S]*?)\r?\n---/, (m0, fm) => `---\n${fm}\npdf: ${q('[[' + pdfName + ']]')}\n---`);
    t = t.replace(/^\*\*Zotero:\*\*/m, `**PDF:** [[${pdfName}]]  \n**Zotero:**`);
    fs.writeFileSync(x.np, t);
  }
  process.exit(0);
}

// 3. Items (top-level, not deleted, not attachments/notes/annotations).
const items = all(`
  select i.itemID, i.key, t.typeName from items i
  join itemTypes t using(itemTypeID)
  where t.typeName not in ('attachment','note','annotation')
    and i.itemID not in (select itemID from deletedItems)
    ${args.includes('--include-groups') ? '' : `and (i.libraryID = 1${groupNames.length ? ' or i.libraryID in (select libraryID from groups where name in (' + groupNames.map(() => '?').join(',') + '))' : ''}) -- my own library, plus any group named with --group`}
  order by i.itemID`, ...(args.includes('--include-groups') ? [] : groupNames));

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const q = (s) => '"' + clean(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
const safe = (s) => clean(s).replace(/[\\/:*?"<>|#^\[\]]/g, '').replace(/\s+/g, ' ').trim();
const today = new Date();
const created = `${String(today.getDate()).padStart(2, '0')}/${String(today.getMonth() + 1).padStart(2, '0')}/${today.getFullYear()}`;

const usedNames = new Set();
const plan = [];
const skippedDupes = [];
for (const it of items) {
  if (existing.has(it.key)) continue;
  const f = Object.fromEntries(all(`
    select f.fieldName k, v.value v from itemData d
    join fields f using(fieldID) join itemDataValues v using(valueID)
    where d.itemID = ?`, it.itemID).map((r) => [r.k, r.v]));
  const creators = all(`
    select c.firstName fn, c.lastName ln, c.fieldMode fm, ct.creatorType ct from itemCreators ic
    join creators c using(creatorID) join creatorTypes ct using(creatorTypeID)
    where ic.itemID = ? order by ic.orderIndex`, it.itemID);
  const authors = creators.map((c) => (c.fm === 1 ? c.ln : [c.fn, c.ln].filter(Boolean).join(' ')));
  const firstLast = creators[0] ? creators[0].ln : 'Unknown';
  const year = (f.date || '').match(/\d{4}/)?.[0] || '';
  const title = clean(f.title) || '(untitled)';
  // Never import duplicates: skip if a note (keyed or not) or an earlier item in this run has the same title or DOI.
  const nt = normT(title), nd = f.DOI ? normD(f.DOI) : '';
  if ((nt.length > 15 && seenTitles.has(nt)) || (nd && seenDois.has(nd))) { skippedDupes.push(`${firstLast} ${year} - ${title}`); continue; }
  if (nt.length > 15) seenTitles.add(nt);
  if (nd) seenDois.add(nd);
  let base = safe(`${firstLast}${year ? " " + year : ""}`).slice(0, 110).trim();
  if (usedNames.has(base.toLowerCase()) || fs.existsSync(path.join(notesDir, base + '.md'))) base = `${base} ${it.key}`;
  usedNames.add(base.toLowerCase());

  const collections = all(`
    select c.collectionName n from collectionItems ci join collections c using(collectionID)
    where ci.itemID = ?`, it.itemID).map((r) => r.n);

  const att = all(`
    select a.key, ia.path, ia.linkMode from itemAttachments ia join items a on a.itemID = ia.itemID
    where ia.parentItemID = ? and ia.contentType = 'application/pdf' and ia.linkMode in (0, 1)
      and a.itemID not in (select itemID from deletedItems) order by ia.itemID`, it.itemID)[0];
  let pdfSrc = null;
  if (att && att.path) {
    pdfSrc = att.path.startsWith('storage:')
      ? path.join(zoteroDir, 'storage', att.key, att.path.slice(8))
      : att.path;
    if (!fs.existsSync(pdfSrc)) pdfSrc = null; // file not on this computer
  }
  plan.push({ it, f, authors, year, title, base, collections, pdfSrc });
  if (plan.length >= limit) break;
}

if (skippedDupes.length) console.log(`Skipped ${skippedDupes.length} duplicate(s):\n` + skippedDupes.map((d) => ' x ' + d).join('\n'));
const summary = { items: items.length, alreadyImported: existing.size, toCreate: plan.length, withPdf: plan.filter((p) => p.pdfSrc).length };
let pdfBytes = 0;
for (const p of plan) if (p.pdfSrc) pdfBytes += fs.statSync(p.pdfSrc).size;
summary.pdfMB = Math.round(pdfBytes / 1048576);

if (!apply) {
  console.log('DRY RUN (nothing written):', JSON.stringify(summary));
  for (const p of plan.slice(0, 10)) console.log(` - ${p.base}.md${p.pdfSrc ? '  + PDF' : ''}`);
  if (plan.length > 10) console.log(` ... and ${plan.length - 10} more`);
  process.exit(0);
}

fs.mkdirSync(notesDir, { recursive: true });
fs.mkdirSync(pdfDir, { recursive: true });

// Names of every note already in the vault, so an index note is only created if none exists anywhere.
const indexDir = path.join(vault, '13 - Research', 'Indexes');
const noteNames = new Set();
const scan = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) scan(p);
    else if (e.name.endsWith('.md')) noteNames.add(e.name.slice(0, -3).toLowerCase());
  }
};
scan(vault);
function ensureIndexNote(name) {
  if (noteNames.has(name.toLowerCase())) return;
  fs.mkdirSync(indexDir, { recursive: true });
  const body = ['---', 'indexes:', 'sources:', `created: ${created}`, 'tags:', '  - claude', '  - linker-exclude', '---', `# ${name}`, '',
    '#### Papers', '', '```base', 'filters:', '  and:', '    - file.inFolder("13 - Research/Source notes")', '    - file.hasLink(this.file)', 'views:', '  - type: table', '    name: Papers', '    order:', '      - file.name', '      - year', '      - journal', '    sort:', '      - property: file.name', '        direction: ASC', '```', ''].join('\n');
  fs.writeFileSync(path.join(indexDir, name + '.md'), body, { flag: 'wx' });
  noteNames.add(name.toLowerCase());
  console.log('Created index note:', name);
}
let made = 0, pdfs = 0;
for (const p of plan) {
  const { it, f, authors, year, title, base, collections, pdfSrc } = p;
  let pdfName = null;
  if (pdfSrc) {
    pdfName = base + '.pdf';
    const dest = path.join(pdfDir, pdfName);
    if (!fs.existsSync(dest)) { fs.copyFileSync(pdfSrc, dest); pdfs++; }
  }
  // Index = a note named after each Zotero collection the item is in. Create it in 13 - Research/Indexes if no such note exists.
  const indexNames = collections.map(safe).filter(Boolean);
  for (const name of indexNames) ensureIndexNote(name);
  const indexLines = indexNames.length ? ['indexes:', ...indexNames.map((n) => `  - ${q('[[' + n + ']]')}`)] : ['indexes:'];
  const lines = ['---', ...indexLines, 'sources: Zotero', `created: ${created}`, 'tags:', '  - literature', '  - claude',
    `zotero_key: ${it.key}`, `item_type: ${it.typeName}`, `title: ${q(title)}`];
  if (authors.length) { lines.push('authors:'); for (const a of authors) lines.push(`  - ${q(a)}`); }
  if (year) lines.push(`year: ${year}`);
  const journal = f.publicationTitle || f.websiteTitle || f.bookTitle || f.proceedingsTitle || '';
  if (journal) lines.push(`journal: ${q(journal)}`);
  if (f.DOI) lines.push(`doi: ${q('https://doi.org/' + clean(f.DOI).replace(/^doi:\s*/i, '').replace(/^https?:\/\/(dx\.)?doi\.org\//i, ''))}`);
  if (f.url) lines.push(`url: ${q(f.url)}`);
  if (pdfName) lines.push(`pdf: ${q('[[' + pdfName + ']]')}`);
  lines.push('---', `# ${title}`, '');
  lines.push(`${pdfName ? `**PDF:** [[${pdfName}]]  \n` : ''}**Zotero:** [Open in Zotero](zotero://select/library/items/${it.key})`, '');
  if (f.abstractNote) lines.push('## Abstract', '', clean(f.abstractNote), '');
  fs.writeFileSync(path.join(notesDir, base + '.md'), lines.join('\n'), { flag: 'wx' });
  made++;
}
console.log('DONE:', JSON.stringify({ ...summary, notesCreated: made, pdfsCopied: pdfs }));
