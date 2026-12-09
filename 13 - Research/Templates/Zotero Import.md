<%*
// Imports new Zotero items as notes, then adds PDFs attached later. Creates only; never edits existing notes.
// Needs Node 22+. Zotero folder defaults to ~/Zotero.
const { execFile } = require("child_process");
const vault = app.vault.adapter.getBasePath();
const script = vault + "/Scripts/zotero-import.mjs";
const base = ["--no-warnings", script, "--vault", vault, "--apply", "--include-groups"];
const run = (extra) => new Promise((resolve) => {
  execFile("node", [...base, ...extra], { windowsHide: true, timeout: 600000 }, (err, stdout, stderr) => {
    resolve({ err, out: (stdout || "") + (stderr || "") });
  });
});
new Notice("Zotero import running...");
const a = await run([]);
const b = await run(["--add-pdfs"]);
const tail = (s) => s.trim().split("\n").slice(-3).join("\n");
new Notice(((a.err || b.err) ? "Zotero import had errors\n" : "Zotero import done\n") + tail(a.out) + "\n" + tail(b.out), 15000);
tR = "";
%>
