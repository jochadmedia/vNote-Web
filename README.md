# vNote — Web (PWA)

A local-first notebook for the browser with rich text, checklists, notebooks,
tags and trash — plus optional sync against a self-hosted vNote server.
No build step, no framework, no CDN.

## Features

- **Notes & checklists** with rich text (bold, italic, underline, strike,
  headings, lists, code, links), autosave, pin, colors, tags.
- **Notebooks** with per-notebook counts, colored dots and deletion (notes are
  moved, not lost).
- **Tasks view** aggregating every open checklist item, with due dates and a
  late indicator.
- **Search** across titles, body text and tags.
- **Trash** with restore and permanent delete / empty trash.
- **Backup**: export/import a JSON snapshot; export a note as Markdown.
  Import `.md` / `.txt` files as new notes.
- **Optional sync** with the vNote `/v2` server API (snapshot merge with
  tombstones and revision checks).
- **PWA**: installable, offline app shell via a service worker.

## Run locally

Any static server works (service workers require `http://localhost` or HTTPS):

```sh
cd vNote-Web
python3 -m http.server 8080
```

Then open `http://localhost:8080/`. `file://` also works, minus the service
worker.

## Sync (optional)

1. Start `vnote_sync.py` (default port 8787) and create/verify an account
   there.
2. In vNote Web open **Sync & settings** → enter the server URL, email,
   password and display name → **Create account**, or **Sign in** if the
   account already exists.
3. Sync runs on sign-in, every 5 minutes while the tab is visible, when the
   browser comes back online, and any time you press **Sync now**.

The server must send permissive CORS headers for the web origin, or be served
from the same origin as this app. Sync stores a bearer token in
`localStorage`; **Sign out** clears it locally and revokes it on the server.

## Data & storage

- Everything lives in `localStorage` under the key `vnote-web-v1`
  (notes, notebooks, tags, tombstones, settings).
- Text content is stored as **RT1** (`[[VNOTE-RT1:<base64>]]` + plain-text
  fallback), the same format the Android app uses.
- A corrupt payload is backed up to `vnote-web-v1-corrupt-<timestamp>` before
  the store resets.
- Use **Export backup** regularly; browser storage can be cleared by the user
  or the OS.

## Files

```
index.html              app shell, markup, SVG icon sprite
manifest.webmanifest    PWA manifest
sw.js                   service worker (app-shell cache)
icons/                  SVG + 192/512 PNG icons
assets/styles.css       all styling (light/dark, responsive, print)
assets/text.js          Markdown ↔ HTML ↔ RT1 conversion
assets/store.js         state, CRUD, merge, backup, persistence
assets/app.js           UI wiring, editor, popovers, sync, import/export
```

## Notes on behavior

- Autosave debounces title (280 ms) and body (500 ms); switching notes,
  hiding the tab or unloading flushes pending writes.
- Sync is a three-way-friendly merge: newer `updatedAt` wins, tombstones are
  merged by `at`, unknown remote fields are preserved in `extra`.
- Snapshot schema is `1`; the server gates writes with `baseRev` and returns
  `409` on conflict (the client retries the merge a few times).

## Limitations

- Pasting is sanitized: unknown HTML is unwrapped, scripts/iframes removed,
  links restricted to `http(s)`.
- Google sign-in needs a configured Google OAuth client on the server; from the
  web app it shows “Google sign-in is not configured on this server” until
  then.
- No images/attachments UI yet (fields exist in the schema and are preserved).
- Each fresh install seeds its own welcome/checklist notes (same as the Android
  app), so a second device will show both copies after the first sync; delete
  the extra ones once.
