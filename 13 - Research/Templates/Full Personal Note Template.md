---
indexes:
sources:
created: <% tp.file.creation_date("DD/MM/YYYY") %>
---
<%*
let title = tp.file.title
if (title.startsWith("Untitled")) {
title = await tp.system.prompt("Title");
}
await tp.file.rename(title)
-%>
# <% title %>
