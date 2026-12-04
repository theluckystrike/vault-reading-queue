# Vault Reading Queue

Vault Reading Queue adds a dedicated read-it-later and research reading queue sidebar to Obsidian. It scans your vault for notes that use the `reading_status` property or the `#to-read` tag, calculates exact word counts and estimated reading times, and updates frontmatter in one click.

The plugin runs in pure TypeScript with no external binaries and works on desktop and mobile. Free features make zero network requests.

<img src="https://raw.githubusercontent.com/theluckystrike/vault-reading-queue/HEAD/docs/vault-reading-queue.gif" alt="Opening the Vault Reading Queue sidebar, browsing queued notes, inspecting the Obsidian Bases tracker, and reviewing the exported Markdown reading log" width="720">

## Features

### Reading queue sidebar with word count, reading time, and status filters

Open the Reading Queue view from the ribbon icon or the command palette. The plugin scans Markdown notes across your vault that have a `reading_status` frontmatter property (`to-read`, `reading`, or `done`) or the configured `#to-read` tag in YAML tags or the note body.

Each entry shows its readable word count and estimated reading time based on your configured words per minute. The word counter skips YAML frontmatter, fenced code blocks, inline code spans, HTML comments, and Markdown image syntax so estimates reflect actual prose.

Switch between status tabs (`All`, `To read`, `Reading`, and `Done`) with live item counts. Filter the list by title, folder path, author, or tag using the search box, and sort by priority (`high`, `medium`, `low`), shortest first, longest first, recently modified, or title.

Select "Mark reading", "Mark done", or "Requeue" on any card to update `reading_status` and `finished_date` atomically through Obsidian's `vault.process` API. Existing YAML keys, comments, and CRLF or LF line endings stay intact.

<img src="https://raw.githubusercontent.com/theluckystrike/vault-reading-queue/HEAD/docs/queue-sidebar.png" alt="The Vault Reading Queue sidebar showing status tabs, search box, sort selector, word counts, reading times, and one-click status buttons" width="720">

### Reading progress, time-budget filters, and reading stats (Pro)

Pro adds per-note `reading_progress` percentage bars and a quick `+25%` button on active cards. Reaching 100% automatically marks the note as `done` and records today's `finished_date`.

Use the time-budget pills ("Fits in 10 min", "Fits in 30 min", and "Fits in 60 min") to narrow the queue to notes whose remaining reading time fits the break you have right now.

Enable the stats summary bar to see how many notes you finished in the last 7 days and 30 days, your total words read, and your current daily completion streak calculated from `finished_date`.

<img src="https://raw.githubusercontent.com/theluckystrike/vault-reading-queue/HEAD/docs/pro-stats-filter.png" alt="The Vault Reading Queue sidebar with Pro reading stats summary, daily streak counter, progress bars, and time-budget filter pills" width="720">

### Obsidian Bases reading queue tracker (Pro)

Run "Generate reading queue base (Pro)" to create `Reading Queue.base` in your export folder. The generated file defines a table view of every note with a `reading_status` property and an "Active reading" card view that hides completed items.

<img src="https://raw.githubusercontent.com/theluckystrike/vault-reading-queue/HEAD/docs/reading-queue-base.png" alt="An Obsidian Bases Reading Queue file listing queued notes with status, priority, progress, and finished date columns" width="720">

### Markdown and CSV reading log export and batch folder queuing (Pro)

Run "Export reading log as Markdown (Pro)" or "Export reading log as CSV (Pro)" to snapshot your entire reading queue into `Reading Log.md` or `reading-log.csv` inside your export folder. The Markdown export includes completion totals, streak summary, and wikilinks back to every note. The CSV export follows RFC-4180 quoting rules for spreadsheet tools.

Use "Add folder to reading queue (Pro)" from the command palette, the sidebar header, or the folder context menu to add every unqueued Markdown note in a folder (and optionally its subfolders) in one action. Notes that already have a `reading_status` are skipped. If you change your mind, select "Undo batch" or run "Undo last folder batch add (Pro)" to restore every modified file to its exact prior content.

<img src="https://raw.githubusercontent.com/theluckystrike/vault-reading-queue/HEAD/docs/reading-log.png" alt="An exported Markdown Reading Log note with completion summary and wikilinked table of queued notes" width="720">

## Install

1. Open Settings in Obsidian and select Community plugins.
2. Select Browse and search for Vault Reading Queue.
3. Select Install, then select Enable.

For manual installation, copy `main.js`, `manifest.json`, and `styles.css` from the latest GitHub release into `<vault>/.obsidian/plugins/vault-reading-queue/` and reload Obsidian.

## Usage

1. Add `reading_status: to-read` to the YAML frontmatter of a note, tag a note with `#to-read`, or run "Add current note to reading queue" from the command palette or file menu.
2. Select the book ribbon icon or run "Open reading queue" to open the sidebar view.
3. Optional: add `reading_priority: high` (or `medium`, `low`) to prioritize key research notes.
4. Click a note title to open it, or click "Mark reading" and "Mark done" to update its status in one click.
5. With Pro active, filter by "Fits in 10 min" or "Fits in 30 min", step progress with `+25%`, add folders in batches with one-click Undo, generate `Reading Queue.base`, or export `Reading Log.md` and `reading-log.csv`.

## Settings

Open "Settings -> Vault Reading Queue" to configure reading speed, queue tag detection, sorting, and Pro options.

| Setting | Default | What it does |
| --- | --- | --- |
| Words per minute | `220` | Reading speed (60 to 1200 WPM) used to estimate reading time and remaining minutes. |
| Queue tag | `#to-read` | Tag that includes a note in the queue when `reading_status` is not present. |
| Default sort order | `Priority` | Initial sort order when opening the reading queue view (`Priority`, `Shortest first`, `Longest first`, `Recently modified`, or `Title`). |
| Show reading stats summary (Pro) | On | Displays weekly and monthly completion counts, words read, and current streak above the queue. |
| Export folder (Pro) | `Reading` | Vault folder where `Reading Queue.base`, `Reading Log.md`, and `reading-log.csv` are written. |

Select "What Pro adds" in Settings or run "Show what Pro adds" to preview interactive sample outputs for time-budget filters, reading stats, the Bases tracker, log exports, and batch folder queuing without modifying any notes in your vault.

<img src="https://raw.githubusercontent.com/theluckystrike/vault-reading-queue/HEAD/docs/settings.png" alt="The Vault Reading Queue settings tab with words per minute, queue tag, sort order, Pro export folder, and Pro catalog value card" width="720">

## FAQ

### Does Vault Reading Queue work on mobile?

Yes. The plugin uses pure TypeScript and standard Obsidian APIs with no Node-only modules or external binaries.

### Does updating reading status alter my YAML comments or line endings?

No. Status, progress, and finished date updates use an atomic frontmatter upserter through `vault.process` that preserves existing YAML keys, comment lines, and CRLF or LF line endings.

### Are fenced code blocks counted in reading time?

No. YAML frontmatter, triple-backtick and tilde fenced code blocks, inline code spans, HTML comments, and Markdown image syntax are excluded before counting words.

### How does the daily reading streak work?

The streak counts consecutive calendar days with at least one completed note that has a `finished_date` in `YYYY-MM-DD` format. Completing multiple notes on the same day counts as one streak day.

### Can I undo a batch folder add?

Yes. Batch folder queuing records the exact previous content of every modified file in memory. Select "Undo batch" in the sidebar or run "Undo last folder batch add (Pro)" to restore those files.

## Payment, account and network

The core features are free. Pro features need a GitHub Sponsors sponsorship of theluckystrike: $9 a month or more, or $29 once. A total payment of $29 meets the payment requirement for Pro without further payment. Sign-in and the checks below still apply. Your notes stay readable and editable with or without Pro.

[One payment turns on Pro in every NoteMods plugin](https://notemods.com/pro/).

GitHub handles the payment. Sponsor at https://notemods.com/pro/go?p=vault-reading-queue&s=readme. You need no account for the free features. Pro needs the GitHub account that sponsors.

Until you select "Sign in with GitHub" in the settings, Vault Reading Queue makes no network requests. Sign in uses the GitHub device flow. Vault Reading Queue sends its public client ID and the scope `read:user` to `https://github.com/login/device/code` and shows you a code. While you enter the code at https://github.com/login/device, it asks `https://github.com/login/oauth/access_token` every few seconds to check the sign-in status. The scope permits profile reads only. GitHub needs this access to show the sponsorship tier. It grants no repository scope and no write access.

After sign in, Vault Reading Queue sends one query to `https://api.github.com/graphql`. It checks if the signed-in account sponsors theluckystrike. It asks for the tier and the total payment to theluckystrike. The plugin reuses a successful check for 7 days. Failed checks can retry after 6 hours. Select Refresh to request an earlier check. It sends no note content, file names or other vault data, and it has no telemetry.

After a successful check, Pro can work offline for up to 14 days. Sign out or a negative sponsorship answer turns Pro off. The plugin stores the GitHub token through the secret storage API of Obsidian. It does not put the token in its saved settings or its local sponsorship data. The local storage of this device keeps your GitHub login, the tier and the time of the last check. Sign out clears the token. You can also revoke the access in your GitHub settings, under Applications.

## Support

Report bugs and feature requests in this repository's GitHub issues.
