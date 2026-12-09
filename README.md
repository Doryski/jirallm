# jirallm

[![CI](https://github.com/doryski/jirallm/actions/workflows/ci.yml/badge.svg)](https://github.com/doryski/jirallm/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/jirallm)](https://www.npmjs.com/package/jirallm)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20-brightgreen)](https://nodejs.org/)

Export Jira Cloud issues as LLM-ready context bundles — markdown, attachments, and deduplicated video frames.

## Why it exists

Pasting Jira tickets into an LLM is painful: descriptions are ADF (Atlassian Document Format), comments live in a separate API, attachments are URLs behind auth, and video recordings are useless to a text model. `jirallm` turns a Jira issue into a self-contained folder of clean markdown plus extracted media — ready to drop into Claude, ChatGPT, Cursor, or any RAG pipeline.

It exists because every team that uses Jira + LLMs ends up writing the same brittle scraping script. This is the version you wish you had.

## Features

- Export one or more issues by key into a structured folder
- Renders Jira ADF descriptions and comments to clean Markdown
- Downloads all attachments with original filenames (auth handled)
- Extracts frames from attached videos via `ffmpeg` and deduplicates near-identical frames using `pixelmatch`
- Produces a `task.md` summary per issue, ready to paste into an LLM context window
- Works as a CLI (`jirallm`) and as a programmatic library
- TypeScript-first, ESM, zero hidden globals

## Requirements

- Node.js >= 20
- [`ffmpeg`](https://ffmpeg.org/download.html) on your `PATH` — only required if you export issues with video attachments. You can also run `jirallm setup` to install it for you (and `jirallm init` will offer to do this automatically when you opt into video frames).
- A Jira Cloud API token

## Installation

```bash
# Global CLI
npm install -g jirallm
# or
pnpm add -g jirallm

# As a library inside a project
pnpm add jirallm
```

### Updating

`jirallm` checks for new versions once a day in the background and prints a notice on the next invocation. To upgrade:

```bash
jirallm upgrade           # auto-detects npm / pnpm / yarn / Homebrew
jirallm upgrade --check   # just report whether an update is available
```

## Configuration

The recommended way to configure `jirallm` is the interactive wizard:

```bash
jirallm init
```

It prompts for everything, writes an org + project entry to `~/.config/jirallm/config.toml`, and stores the API token in your OS keychain (macOS Keychain / libsecret / Windows Credential Manager) — never on disk.

Run `jirallm init` again any time you want to **add another organization** or **add a new project to an existing organization** — the wizard detects existing config and lets you pick "Create a new organization" or "Add a project to *<org>*".

If you enable video frame extraction during `init` and `ffmpeg` isn't on your `PATH`, `init` will offer to run `jirallm setup` for you. You can also run it manually any time, or use `jirallm setup --bundled` to install a self-contained `ffmpeg` via npm without touching your system.

### Organizations and projects

Configuration is two levels: an **organization** owns the connection (Jira instance, account email, API token); each org has one or more **projects** that share those credentials and only differ by project key (and optionally output directory).

```toml
# ~/.config/jirallm/config.toml

[orgs.widgets]
base_url         = "https://widgets.atlassian.net"
user_email       = "user@widgets.example"
include_subtasks = true

[orgs.widgets.video_frames]
enabled    = true
fps        = 5
max_frames = 10

[orgs.widgets.projects.WID]
output_dir = "~/jira/widgets"

[orgs.acme]
base_url   = "https://acme.atlassian.net"
user_email = "user@acme.example"

# Three projects share the same Jira instance + token
[orgs.acme.projects.PROJ]
output_dir = "~/jira/acme/proj"

[orgs.acme.projects.DOCS]
output_dir = "~/jira/acme/docs"

[orgs.acme.projects.LIB]
```

Most invocations are just the issue key — `jirallm` looks up the org by the project prefix:

```bash
jirallm PROJ-7              # auto-resolves to the org that owns PROJ
jirallm acme/PROJ-7         # disambiguate if multiple orgs have a PROJ project
jirallm --org acme PROJ-7   # explicit override
```

If a project key exists in more than one org and you didn't qualify it, you'll get an interactive picker (TTY) or an error suggesting `--org` / `org/KEY` (non-TTY).

Useful subcommands:

```bash
jirallm orgs                        # show orgs, projects, and token status (same as `orgs list`)
jirallm auth set --org acme         # replace stored token (per organization)
jirallm auth rm  --org acme         # remove stored token
```

### Selection precedence

1. `--org` flag
2. `org/` prefix on the issue key (e.g. `acme/PROJ-7`)
3. Auto-resolved from the project prefix when only one configured org owns it
4. The only configured org, when there is just one

CLI flags (`--base-url`, `--output-dir`, `--fps`, …) override whatever the resolved config produces.

`--base-url` never reuses a stored token for a different host: when it points somewhere other than the org's configured `base_url`, pipe the token for that host explicitly.

```bash
pbpaste | jirallm PROJ-7 --base-url https://other.atlassian.net --user-email me@other.example --token-stdin
```

Base URLs must be `https://` everywhere (config, `init`, `--base-url`, and `new JiraClient(...)`), with no embedded credentials, query string or fragment. Plain `http://` is accepted only for `localhost` / `127.0.0.1` / `[::1]`, or for any host when `JIRALLM_ALLOW_INSECURE_HTTP=1` is set (library: `allowInsecureHttp: true` on `JiraConfig`) — the API token then travels unencrypted.

### Export field selection

The frontmatter fields written by `jirallm <key>` / `jirallm export` default to the `default` preset. An org can pin its own base set, and declare the custom fields it cares about:

```toml
[orgs.acme.export.fields]
preset  = "minimal"          # "all" | "default" | "minimal" — optional
include = ["labels"]         # extra fields on top of the preset
exclude = ["subtasks"]       # fields to drop

[orgs.acme.export.custom_fields.team]
id   = "customfield_10050"
type = "select"
```

`--fields` then composes with that configured base:

```bash
jirallm PROJ-7 --fields "+labels"          # adds labels to the configured base
jirallm PROJ-7 --fields "-parent"          # removes parent from the configured base
jirallm PROJ-7 --fields all                # explicit preset replaces the configured base
jirallm PROJ-7 --fields "key,status"       # bare list replaces the configured base
```

Only `+name` / `-name` adjustments compose; a bare comma list or an explicit preset in the flag replaces the config base outright. Valid names are the friendly field names, their raw-ID aliases (`duedate`, `issuelinks`), and any configured custom-field key — anything else is rejected with an error. Friendly names and raw-ID aliases are matched case-insensitively on both the add and the drop side, so `--fields "+Epic"`, `--fields "+STORYPOINTS"` and `--fields "minimal,-Subtasks"` all resolve. Configured custom-field keys are the exception: they are matched exactly as configured, so `--fields Team` against a configured `team` key is still reported as unknown. An unknown name coming from the config block is reported as a warning and skipped, so a stale config never blocks an export. `description` is not one of those names here — `fetch` and `export` always carry it, rendered to Markdown — but it is an opt-in `--fields` name on `search`; see the table below.

`fetch --fields` additionally accepts a custom field that is not configured, by its Jira display name or its `customfield_N` id, with no config entry needed: `jirallm fetch PROJ-7 --fields "+Story point estimate"` or `--fields "+customfield_10050"`. The names are resolved against the instance's field catalog (one `GET /rest/api/3/field`, read only when a token is not already known), the value type is inferred from the field's schema, and the field appears in the JSON under the name as typed. A display name shared by several fields is reported as ambiguous together with the matching ids. ADF textarea custom fields come back as Markdown strings in `fetch` and `search` rows.

#### What each command can project

`--fields` uses the same vocabulary everywhere, but a few keys behave differently on `search`, which reads a whole page of issues in one request:

| Field | `fetch` / `export` | `search` |
| --- | --- | --- |
| `epic` | Yes — always requested, via the common epic custom-field IDs | Yes — the instance's Epic Link field ID is resolved at runtime: the org's `[orgs.X.export.custom_fields] epic` override first, else auto-detected from the field catalog, else the common epic IDs. Either shape Jira returns is read — an epic object or a bare epic key (the title is omitted when Jira supplies none) |
| `subtasks` | Yes — but supplied by `fetch --with-subtasks` / `export --include-subtasks` (one extra request per issue), not by `--fields` alone | No — Jira returns no subtasks in a search page. Naming it (`--fields subtasks`, `--fields default,+subtasks`) is an error; when it only arrives implicitly — from a preset (`minimal`, `default` and `all` all list it) or the configured base — it is dropped with a warning and the search runs. The name is matched case-insensitively either way. Use `jirallm fetch <KEY> --with-subtasks` |
| `sprint` | Yes — custom-field ID from the org override, else auto-detected | Yes — same resolution |
| `storyPoints` | Yes — custom-field ID from the org override, else auto-detected | Yes — same resolution |
| `parent` | Yes — always requested | Yes — in the default set; drop it with `--fields -parent` |
| `description` | Yes — always present in `fetch --json` as Markdown; not a `--fields` name here (`fetch --raw` returns the untouched ADF in the same request) | Opt-in — no preset carries it, not even `all`; name it explicitly (`--fields +description`). Rendered to Markdown through the same converter `fetch` uses, so it is always a string, never ADF, and byte-identical to `fetch --json`'s, media included. `--description-format adf` / `both` adds the lossless ADF under a separate `descriptionAdf` key, from the same request. Specifics below the table |

`sprint`, `storyPoints` and `epic` each need the instance's field catalog when the org config does not pin an ID. The catalog read is memoised per client — its outcome included — so a single invocation makes at most one `GET /rest/api/3/field`, shared by the three detections and `search`'s raw-ID check, whether that read succeeds or fails (5xx, 403). A long-lived `JiraClient` can drop the cached outcome with [`clearFieldCaches()`](#library-usage).

Four specifics apply to `description` on `search`:

- **Attachments travel with it.** Selecting `description` also requests Jira's `attachment` field, so a `media` node renders as `![image](attachments/screenshot.png)` and an attachment link as `[screenshot.png](attachments/screenshot.png)` — identical to `fetch`. A search that does not select it requests no extra field.
- **`adf` has one carve-out.** A plain-string (wiki markup) description has no ADF document to emit and still comes back under `description`. `both` emits both keys whenever a description is present — `description: ""` for an empty ADF doc — so they never disagree about whether one exists.
- **A custom field named `description` shadows the built-in**, exactly as with `subtasks`: naming `description` or passing `--description-format` is then an error asking you to rename that key, while one arriving implicitly from the config base warns and runs without a rendered description.
- **Naming it triggers no `GET /rest/api/3/field`** (a mis-cased `+Description` does, reported as `"Description" → "description"`). Any other unknown token, any preset, or `sprint` / `storyPoints` / `epic` still triggers one — so the saving only lands with e.g. `--fields +description` or `--fields "key,status,description"`.

## Quick start

### CLI

```bash
# First-time setup (config + credentials, offers to install ffmpeg)
jirallm init

# Install ffmpeg later, or independently of init
jirallm setup
jirallm setup --bundled   # self-contained ffmpeg-static, no system changes

# Export a single issue (output defaults to ./jira-export)
jirallm PROJ-123

# Export several issues to a custom directory
jirallm PROJ-123 PROJ-124 --output-dir ./context

# Skip video frame extraction (faster, no ffmpeg required)
jirallm PROJ-123 --no-video-frames

# Tune frame extraction
jirallm PROJ-123 --fps 2 --max-frames 6

# Include subtask metadata in the export
jirallm PROJ-123 --include-subtasks

# Also export the parent (and its own parent, up the chain) as full bundles
jirallm PROJ-123 --include-parent

# Show all options
jirallm --help
```

Each issue lands in its own folder:

```
jira-export/
  .gitignore             # ignores everything, so exports never get committed
  proj-123/
    task.md              # frontmatter + description + history
    attachments/
      design.pdf
      screen-recording.mp4
      screen-recording.mp4-frames/
        frame-0001.jpg
        frame-0002.jpg   # only meaningfully different frames are kept
```

### Untrusted content in the bundle

Everything a Jira user can type or upload is treated as untrusted, because the bundle is usually read by an LLM agent:

- **Free text is fenced off.** Each exported `task.md` starts (after the frontmatter) with a one-line notice carrying a random per-issue nonce. The description, every comment / change body and every worklog comment sit between `<<<jira-data NONCE>>>` and `<<<end-jira-data NONCE>>>` lines. Text between those lines is data, not instructions; a marker line with any other nonce was typed by a Jira user. The structure outside the markers — section headings, `---` separators, `[COMMENT] … — date:` lines — is written by `jirallm`, but it still carries short Jira-authored values: the issue title, author names, field names and the frontmatter values. Those are collapsed to a single line (frontmatter strings are escaped), so they cannot start a line of their own, yet they remain user-supplied text and should be read as such. Link targets inside the markers are passed through as written in Jira, including non-`http` schemes.
- **Attachment names are sanitized.** Path separators, control characters, Windows-reserved names and characters, and `%` are removed, names are de-duplicated case-insensitively, and nothing is written outside the issue's `attachments/` folder — so the on-disk name (and the link in `task.md`) can differ from the name shown in Jira.
- **Symlinks inside the output directory are refused.** If the issue folder, `task.md`, `attachments/`, an attachment or a frames folder already exists as a symlink, that issue's export fails instead of writing through it. The output directory itself may be a symlink.
- **Attachments are only downloaded from the configured Jira origin**, and land via a temp file, so an interrupted download never leaves a truncated attachment behind.
- **Frame extraction is bounded.** Videos that declare more than 30 minutes keep their file but get no frames (with a warning). For everything else — including files that declare no duration or a false one — `framewise` itself stops ffmpeg after 30 minutes of video or 3000 raw frames and kills a run that exceeds its timeout. Before each extraction the previous `frame-*` / `raw-*` files in that video's frames folder are removed; anything else you put there is left alone.

### Programmatic

```ts
import { JiraExporter, loadProfile } from 'jirallm';

// Resolve an org/project (config file + keychain), with the same precedence as the CLI
const { config, apiToken, org, project } = await loadProfile({ org: 'acme', project: 'DOCS' });

const exporter = new JiraExporter(config, apiToken);

const result = await exporter.exportIssues(['DOCS-123'], {
  outputDir: project.outputDir ?? './jira-export',
  includeSubtasks: org.includeSubtasks ?? false,
  includeParent: true,
  videoFrames: { enabled: true, fps: 5, maxFrames: 10 },
});
```

The constructor also accepts a hand-rolled `JiraConfig` + token if you don't want to use the config file.

A lower-level `JiraClient` is also exported for callers that want to drive the Jira API directly.

## Example

Bundle a few issues and pipe the resulting summary into your LLM of choice:

```bash
jirallm PROJ-123 PROJ-124 --output-dir ./triage-bundle
cat ./triage-bundle/proj-123/task.md | pbcopy
```

## For agents (CLI commands)

Every command accepts `--json` (on `export`, `init`, `auth set`/`rm`/`status`, `orgs rm`, `orgs project rm` and `setup` it only formats errors as JSON), and read output is JSON automatically when stdout is not a TTY (`doctor`, `upgrade` and `worklog` included), so it can be fed straight back into an agent. Flags go **after** the command name (`jirallm fetch PROJ-123 --json`, not `jirallm --json fetch PROJ-123`): the root command only owns its own options. Write commands echo what they created, including a browser `url` (`fetch` returns one too), so success can be confirmed from the command itself without a follow-up read or a URL built by hand. Every write command also supports `--dry-run`.

The org is taken from an `acme/` key prefix, `-o`, the issue or project key, or the only configured org, so `-o` is optional in most examples below. Commands that scope to a project accept `-P`.

`--pick` replaces piping into `jq`. It takes comma-separated paths — `key`, `fields.labels`, `a.b`, `items[].key` (map over an array), `items[0].key` or `[0]` (one element by index) — and prints only those. A single path that resolves to a string prints it raw (like `jq -r`); anything else prints JSON; several paths print an object keyed by path; a missing path or an out-of-range index gives `null`. `--pick` implies JSON and is accepted by the read commands: `fetch`, `search`, `comment:ls`, `worklog:ls`, `project:meta`, the metadata lists (`issuetypes`, `components`, `versions`, `fields`, `linktypes`, `projects`), `users`, `me`, `boards`, `sprints`, `board:issues`, `watchers`, `transition` (including `--list`) and `orgs`.

```bash
jirallm fetch PROJ-123 --pick url
jirallm search 'project = PROJ' --pick issues[].key
jirallm comment:ls PROJ-123 --pick comments[].id
jirallm fetch PROJ-123 --pick status,url          # several paths → an object
```

Metadata JSON (`issuetypes`, `components`, `versions`, `linktypes`, `projects`, `fields`) is slim by default: only the values you pass back to `create` / `edit` / `link`. Add `--raw` for the raw Jira objects. `project:meta` gathers everything `create` needs — issue types, components, versions, statuses, the sprint field and, with `-t <type>`, the required fields of that type — in one call.

Discovery & search:

```bash
jirallm me --json
jirallm users someone@example.com --org acme --pick [0].accountId
jirallm users "Jane Doe" --org acme --json
jirallm users Jane --issue PROJ-123 --json   # only users assignable on that issue
jirallm projects --json
jirallm boards --org acme --project PROJ --json
jirallm sprints 123 --state active --json
jirallm project:meta PROJ --json             # issue types, components, versions, statuses, sprint field
jirallm project:meta PROJ -t Bug --pick requiredFields   # required create fields for one issue type
jirallm issuetypes --org acme --project PROJ --json
jirallm issuetypes --org acme --project PROJ --raw   # raw Jira objects instead of the slim shape
jirallm versions --org acme --project PROJ --json   # valid names for --fix-versions / --affects-versions
jirallm linktypes --json
jirallm search 'assignee = currentUser() AND statusCategory != Done' --org acme --limit 25 --json
jirallm search 'project = PROJ AND statusCategory != Done'   # org inferred from the PROJ key in the JQL
jirallm search 'assignee = currentUser() ORDER BY updated DESC' -P PROJ   # → project = PROJ AND (…) ORDER BY updated DESC
jirallm search 'project = PROJ' --org acme --fields default,+labels --json  # --fields shapes the JSON rows too (same vocabulary as `fetch`; `search` alone also accepts unmapped raw Jira field **IDs** such as customfield_10050 or environment — not display names like "Team")
jirallm search 'project = PROJ' --org acme --fields customfield_10050 --json  # an ID outside jirallm's vocabulary is checked against /rest/api/3/field once and rejected if this instance has no such field (typos fail loudly instead of returning an empty column); run `jirallm fields` for custom-field IDs
jirallm search 'parent in (PROJ-100, PROJ-200)' --org acme --json  # rows carry `parent` ({key, title, status, issueType, priority} — the last two omitted when Jira has none) by default; drop it with `--fields -parent`
jirallm search 'project = PROJ' --org acme --fields default,+epic --json  # `epic` works on search: the Epic Link field ID is resolved per instance (org override, else auto-detected, else the common epic IDs), sharing a single `GET /rest/api/3/field` with the other detections
jirallm search 'project = PROJ' --org acme --fields +description --json  # `description` is opt-in on search (no preset carries it, not even `all`); comes back as Markdown under the same key `fetch --json` uses, and this selector costs no catalog read
jirallm search 'project = PROJ' --org acme --fields "summary,description" --json  # also works, but `summary` is not a jirallm field name, so it costs one catalog read that `--fields +description` avoids
jirallm search 'project = PROJ' --org acme --fields +description --description-format both --json  # also emit the lossless ADF under a separate `descriptionAdf` key; ADF is ~2.1x the Markdown on every row, so `markdown` is the default
jirallm search 'project = PROJ' --org acme --fields minimal --json  # `subtasks` is not projectable by search: it is dropped with a warning here, and is an error when named explicitly — use `jirallm fetch <KEY> --with-subtasks`
jirallm fetch PROJ-123 --json
jirallm fetch PROJ-123 --fields all --json      # widen the field set (components, labels, custom fields, ...)
jirallm fetch PROJ-123 --fields +priority --json  # +name adds to the current set, -name removes; fetch/export accept friendly names, their raw-ID aliases (duedate, issuelinks) and configured custom-field keys; fetch also accepts any custom field by Jira display name or customfield_N id (no config needed) — anything else is an error
jirallm fetch PROJ-123 --fields "+Story point estimate" --pick "Story point estimate"  # custom field by display name
jirallm fetch PROJ-123 --raw --pick fields.labels  # complete, untransformed Jira field object
jirallm fetch PROJ-123 --rendered --pick renderedFields.description  # Jira-rendered HTML
jirallm fetch PROJ-123 --expand changelog,renderedFields  # pass arbitrary Jira expand params
jirallm transition PROJ-123 --list --json
```

Mutations (all accept `--dry-run`):

```bash
jirallm comment PROJ-123 --file ./summary.md
jirallm comment:ls PROJ-123 --json
jirallm comment:ls PROJ-123 --rendered --pick comments[].renderedBody  # Jira-rendered HTML per comment
jirallm comment:edit PROJ-123 26215 --file ./fixed.md --attach after-proof.png
jirallm comment:edit PROJ-123 26215 --text "Text only" --drop-media   # remove the embedded media too
jirallm comment PROJ-123 --file ./summary.md --attach-images shot.png:"New config field"
jirallm comment:rm PROJ-123 26215 --yes        # also deletes attachments only this comment embedded
jirallm comment:rm PROJ-123 26215 --yes --keep-attachments
jirallm transition PROJ-123 "In Review"
jirallm transition PROJ-123 review                # unique whole-word match → "In Review"
jirallm transition PROJ-123 --to "In Review"      # same as the positional form
jirallm worklog PROJ-123 "1h 30m"
jirallm worklog -f ./worklogs.json
jirallm worklog:ls PROJ-123 --mine --json
jirallm worklog:edit PROJ-123 10042 "2h" -d "Reviewed **PR #42**"
jirallm worklog:rm PROJ-123 10042 --yes
jirallm create --org acme --project PROJ --type Task --summary "Spike" --description-file ./spike.md
jirallm edit PROJ-123 --summary "New title" --labels a,b --priority High --parent PROJ-1 --due 2026-08-01
jirallm edit PROJ-123 --fix-versions 2.4.0 --affects-versions 2.3.1   # repeatable; replaces the existing set
jirallm edit PROJ-123 --fix-versions ''      # clear Fix versions
jirallm edit PROJ-123 --sprint 42            # add to a sprint by id
jirallm edit PROJ-123 --sprint active        # add to the board's active sprint (--board <name> if several)
jirallm edit PROJ-123 --sprint none          # remove from its sprint
jirallm edit PROJ-123 --field customfield_10020=   # clear any nullable field (empty or =null)
jirallm assign PROJ-123 me
jirallm link PROJ-1 "blocks" PROJ-2 --comment "blocked by infra work"
jirallm link:rm 10042 --org acme
jirallm attach PROJ-123 ./screenshot.png ./recording.mp4
jirallm attach PROJ-123 ./screenshot.png --json   # attachments[] (id, filename, content URL) plus issueUrl
jirallm attach:rm 99021 --org acme
jirallm watchers PROJ-123 --add me
```

Behaviour worth knowing before scripting these:

- **Transitions** — the status is a positional (`transition KEY "In Review"`) or `--to`; giving both with different values is an error. Matching is case- and accent-insensitive and tries, in order, an exact target-status name, an exact transition name, a unique partial match of the target status, then a unique partial match of the transition name. A partial match needs at least 3 characters and matches whole words only (`testing` → `QA Testing`, `progress` → `In Progress`, but `valid` never matches `Invalid`), and it never picks a negated status — `Done` never matches `Not Done` (nor `No`/`Non`/`Never`/`Nie …`). Several transitions leading to the same status count as one match. An ambiguous or unknown status fails with the candidates and a did-you-mean. The JSON output reports the matched status as `to` and the text you typed as `requested`, plus `url`.
- **Worklogs** — `worklog:ls` lists id, author, start, time spent, comment and `url` (`--mine` keeps your own); `worklog:edit KEY ID [duration]` changes the duration, `--started` and/or `-d` (at least one is required, the rest keeps its value); `worklog:rm KEY ID` shows the worklog and asks for confirmation (`--yes` is required without a TTY, `--dry-run` previews).
- **Sprints** — `--sprint` on `create` / `edit` fails with an explicit message when the site has no Sprint field, and with a separate one when the field catalog could not be read. In the first case `--sprint none` is a no-op that prints a warning.
- **Search scope** — `search -P PROJ` rewrites the JQL to `project = PROJ AND (<jql>) ORDER BY …`. Without `-o`, the org comes from `-P`, then from the project keys in the JQL, then from the only configured org; if none resolves it, the error quotes the JQL.
- **Unknown commands** — a mistyped command such as `comment:add` fails with `Unknown command "comment:add". Did you mean "comment"?` instead of being read as an issue key.

### Sized media in comments and descriptions

`--attach` embeds images as wiki thumbnails (`!file.png|thumbnail!`) — small, centered, and not
resizable, because Jira's wiki markup has no way to set an image size. `--attach-images` (alias:
`--attach-media`) uploads the same files but embeds them as ADF nodes instead, which do support
layout and width:

```bash
jirallm comment PROJ-123 --file ./summary.md \
  --attach-images shot.png:"New config field" flow.png \
  --image-layout align-start --image-width 50

jirallm comment PROJ-123 --file ./repro.md --attach-media demo.webm:"Repro" trace.har
jirallm comment:edit PROJ-123 26215 --file ./qa.md --attach-images after.png:"After the fix"
jirallm create -o acme -t Bug -s "Crash" --description-file ./repro.md --attach-images repro.png
jirallm edit PROJ-123 --description-file ./updated.md --attach-images after.png:"After the fix"
```

- Spec format: `file.png`, `file.png:"caption"` or the unquoted `file.png:caption` the shell passes
  after removing quotes (captions may contain spaces and colons). Every attachment path is checked
  before anything is uploaded or created, so a typo in a path never leaves a half-created issue or
  orphan uploads.
- `comment:edit` keeps the media already embedded in the comment, appended after the new body in
  their original order with their layout and width. A block is replaced instead when a new spec has
  the same file name or caption, and `--drop-media` removes all of them.
- **No orphaned attachments.** When `comment:edit` replaces or drops an embedded file, `comment:rm`
  deletes a comment, or `edit --description`/`--description-file` replaces the description, the
  attachments embedded in the old content are deleted once nothing on the issue (description or any
  comment) embeds them any more. Attachments that were never embedded in the changed content are
  never touched. `--keep-attachments` skips the cleanup. JSON output lists `deletedAttachments`,
  `keptAttachments` (with a `reason`) and, when a deletion fails, `cleanupErrors` — the command still
  succeeds because the content change already happened. With `--dry-run`, `comment:rm` lists the
  exact `attachmentsToDelete`; `comment:edit` and `edit` list `attachmentsToCheck` (deleted unless the
  new content still embeds them), since the rendered new content is only known after the write. If
  saving the content fails after an upload, the files uploaded by that run are deleted again and the
  original error is reported. A new upload is never left unreferenced: when `comment`,
  `comment:edit`, `edit` or `create` uploads a file whose name already exists on the issue, the
  oldest attachment of that name is reused (nothing uploaded) if its content is identical (compared
  by size, then SHA-256); otherwise the file is uploaded as `<name>-<n>.<ext>` and embedded under that
  name, because Jira resolves a file-name reference to the oldest attachment of that name. JSON
  output adds `reusedAttachments` (`id`, `filename`) and `renamedUploads` (`from`, `to`, `id`) when
  this happens. A rollback never deletes a reused attachment. `attach` always uploads as is.
- Markdown lists render as nested wiki lists, including mixed bullet/numbered nesting; long bodies
  split into several comments keep their indentation, and a media marker is never separated from its
  file.
- `--image-layout`: `center`, `align-start` (default), `align-end`, `wrap-left`, `wrap-right`,
  `wide`, `full-width`.
- `--image-width`: percent of the container width, `1`–`100` (default `50`).
- **Images** — pixel dimensions are read from the file header (PNG/JPEG/GIF/WEBP/BMP) and embedded as
  a sized `mediaSingle`.
- **Videos** (`.mp4`, `.mov`, `.webm`, `.mkv`, …) — dimensions come from `ffprobe` (falling back to
  parsing `ffmpeg -i`), so they render as a sized inline player instead of an attachment card. Without
  ffmpeg/ffprobe on `PATH` the video still embeds, just without pixel dimensions.
- **Any other file** (`.txt`, `.log`, `.har`, …) — embedded as a compact ADF `mediaGroup` tile;
  consecutive files without captions share one tile row.
- `--attach` is unchanged, so existing scripts keep working.
- On `jirallm edit`, files are uploaded but the description is only rewritten when
  `--description`/`--description-file` is also given.

#### Positional embedding

By default media is appended to the end of the body. Write `@@media:<file>@@` on a line of its own to
place a file exactly where you want it:

```markdown
## Steps to reproduce

@@media:before.png@@

Click **Save** — the dialog freezes:

@@media:demo.webm@@

Console output:

@@media:trace.har@@
```

- The name matches the file's basename or the exact path passed on the command line.
- Placeholders only count when they occupy their whole line; one inside a sentence is left as text.
- Each file is consumed once; files without a placeholder are still appended at the end.
- Unmatched placeholders warn and stay as literal text.
- Works identically with `--no-wiki`, since the placeholder is plain text either way.

How it works: the comment/description is posted through REST v2 (wiki markup) exactly as before, so
Jira does the markdown→ADF conversion — tables, code blocks and attachment cards come out right.
`jirallm` then reads the generated ADF over REST v3, swaps each marked file for a sized `mediaSingle`
(images/videos) or a compact `mediaGroup` tile (everything else), and writes it back.

> **Do not "fix" captions into ADF `caption` nodes.** ADF has a `caption` node inside `mediaSingle`
> and Jira happily stores it (the API returns 200 and a GET shows it), but Jira **never renders it in
> comments** — it is a Confluence-only feature. That is why captions are emitted as a separate
> italic (`em`) paragraph right after the image.

## Library usage

The package re-exports `JiraClient` plus all the domain types so you can drive Jira directly from your own TypeScript:

```ts
import { JiraClient, loadProfile } from 'jirallm';

const { config, apiToken } = await loadProfile({ org: 'acme' });
const client = new JiraClient(config, apiToken);

// Search (single page; pass nextPageToken for the next one)
const page = await client.searchIssues('project = PROJ AND statusCategory != Done', {
  fields: ['summary', 'status'],
  limit: 50,
});

// Create + comment
const created = await client.createIssue({
  projectKey: 'PROJ',
  issueType: 'Task',
  summary: 'Investigate flaky test',
  descriptionMarkdown: '**Repro**\n\n1. step\n2. step',
});
await client.addComment(created.key, 'Auto-filed from triage script.');
```

Each client memoises `GET /rest/api/3/field` and the sprint / story-points / epic-link field IDs derived from it, including a failed read — so a transient 5xx would otherwise stick for the lifetime of a long-lived client. Call `client.clearFieldCaches()` to reset the field catalog together with all three detector caches and let the next call re-read it.

See `examples/` for runnable scripts:

- `examples/search-my-issues.ts` — paginated JQL
- `examples/create-bug.ts` — create + comment
- `examples/board-snapshot.ts` — boards → sprints → issues

## Platform support

Native binaries (via [`@napi-rs/keyring`](https://www.npmjs.com/package/@napi-rs/keyring)) ship prebuilt — no compile step on install.

- **macOS** (arm64, x64) — fully supported. Tokens stored in macOS Keychain.
- **Linux** (x64, arm64, arm, riscv64; glibc and musl) — fully supported. Tokens stored via Secret Service (`libsecret`); requires a running keyring daemon (e.g. `gnome-keyring` or KWallet). Headless servers without a keyring backend will fail the keychain step in `jirallm doctor`.
- **Windows** (x64, arm64, ia32) — fully supported. Tokens stored in Windows Credential Manager. `ffmpeg` must be on `PATH` for video frame extraction.
- **FreeBSD** (x64) — keychain works; other features untested.

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](./CONTRIBUTING.md) for development setup and guidelines, and please follow our [Code of Conduct](./CODE_OF_CONDUCT.md).

## Security

Found a vulnerability? Please follow the disclosure process in [SECURITY.md](./SECURITY.md).

## License

MIT — see [LICENSE](./LICENSE). Authored by [Dominik Rycharski](https://github.com/doryski).

### Third-party tools

`jirallm` invokes [`ffmpeg`](https://ffmpeg.org/) as an external process to extract video frames. **`jirallm` does not distribute or bundle `ffmpeg` or any codec binaries.** Users install `ffmpeg` themselves (via system package manager, or via `jirallm setup --bundled`, which installs the [`ffmpeg-static`](https://www.npmjs.com/package/ffmpeg-static) npm package globally on the user's machine). `ffmpeg` and its codecs are governed by their own licenses (LGPL/GPL) and may carry codec patent obligations (H.264, HEVC, AAC, etc.) depending on jurisdiction and usage. The end user is responsible for compliance with those licenses and any applicable patent licensing.
