## Changelog

All notable changes to `jirallm` are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.17.0] - 2026-12-09

### Added

- `transition <KEY> [status]` takes the status as a positional (`--to` still works; giving both with
  different values is an error). Matching is case- and accent-insensitive: exact target-status name,
  exact transition name, then a unique whole-word partial match of either (3+ characters), so
  `testing` resolves to `QA Testing` while `valid` never matches `Invalid`. A partial match never
  picks a negated status (`Done` never resolves to `Not Done`), and transitions leading to the same
  status count as one. An ambiguous or unknown status fails with the candidates and a did-you-mean.
- `--pick <paths>` on the read commands (`fetch`, `search`, `comment:ls`, `worklog:ls`,
  `project:meta`, the metadata lists, `users`, `me`, `boards`, `sprints`, `board:issues`,
  `watchers`, `transition` and `orgs`): `a,b.c,items[].key,items[0].key` prints only those paths.
  One path that resolves to a string prints it raw, several paths print an object keyed by path, a
  missing path or out-of-range index is `null`. It implies JSON and replaces the `| jq` examples in
  the help and README.
- `--json` is accepted on every leaf command. `auth list` and `comment:rm` print JSON; on `export`,
  `init`, `auth set`/`rm`/`status`, `orgs rm`, `orgs project rm` and `setup` it only formats errors
  as JSON, and their help says so.
- `search -P <project>` scopes the JQL to `project = KEY AND (<jql>)` and picks the org; without
  `-o`, `search` resolves the org from `-P`, the project keys in the JQL, then the only configured
  org.
- `project:meta <KEY> [-t <type>]`: issue types, components, versions, statuses, the sprint field
  and (with `-t`) the required create fields in one call.
- `--raw` on `issuetypes`, `components`, `versions`, `linktypes`, `projects` and `fields` returns
  the raw Jira objects.
- `worklog:ls` (`--mine`), `worklog:edit` (duration, `--started`, `-d`) and `worklog:rm`
  (`--yes`, `--dry-run`).
- A browser `url` in the output of `create`, `edit`, `assign`, `link`, `transition`, `comment`,
  `comment:edit`, `worklog` and `fetch` (`attach` adds `issueUrl`; worklog entries carry their own
  `url`), so callers no longer build URLs by hand.
- `comment:edit --drop-media` removes the media embedded in the comment.
- `--keep-attachments` on `comment:edit`, `comment:rm` and `edit` skips the orphaned-attachment
  cleanup. Their JSON output gains `deletedAttachments`, `keptAttachments` (`id`, `filename`,
  `reason`) and, when a deletion fails, `cleanupErrors`; `--dry-run` reports `attachmentsToDelete`
  (`comment:rm`, exact) or `attachmentsToCheck` (`comment:edit`, `edit`) plus `keptAttachments`.
- `fetch --fields "+<display name>"` and `--fields "+customfield_N"` resolve custom fields that are
  not in the org config, from the instance's field catalog.
- A media spec can be written as the unquoted `path:caption` the shell actually passes.
- Nested and mixed markdown lists render as nested wiki lists, and chunking keeps their indentation.

### Changed

- **Breaking:** `issuetypes`, `components`, `versions`, `linktypes`, `projects` and `fields` print
  slim JSON by default. Pass `--raw` for the previous raw Jira objects. `projects` keeps its
  pagination envelope.
- **Breaking:** `doctor`, `upgrade` and `worklog` emit JSON when stdout is not a TTY, like the other
  commands, instead of only with `--json`.
- **Breaking:** the JSON `to` of `transition` is the matched status; the text you passed is in
  `requested`.
- **Breaking (library API):** `markdownToWiki` renders indented and nested lists as nested wiki
  lists instead of flattening them, and `splitIntoChunks` keeps indentation and never splits a media
  marker from its file.
- `comment:edit` keeps media already embedded in the comment (layout and width included) unless a
  new spec replaces it or `--drop-media` is passed.
- **Behaviour change:** jirallm no longer leaves orphaned attachments. Attachments embedded in a
  comment body that `comment:edit` replaces or drops, in a comment that `comment:rm` deletes, or in a
  description that `edit --description`/`--description-file` replaces are deleted once nothing on the
  issue (description or any comment) still embeds them. Attachments never embedded in the changed
  content are not touched. Previously the old file stayed on the issue, so re-attaching `red.png`
  piled up copies.
- When `comment`, `comment:edit`, `create` or `edit` uploads files and then fails to save the content
  that embeds them (including a later upload failing), the files uploaded by that run are deleted
  again and the original error is rethrown; a failed rollback is reported on stderr.
- `-o` is optional on `projects`, `sprints`, `linktypes`, `me` and `board:issues`: the org falls back
  to the only configured org.
- Bare `jirallm orgs` lists the orgs and exits 0, the same as `orgs list`.
- `jirallm comment:add` and other unknown commands fail with `Unknown command "comment:add". Did you
  mean "comment"?` instead of `Invalid issue key`; real issue keys, lowercase ones included, still
  export.
- Root `--help` lists the commands first, keeps export-only options in `export --help`, and fits in
  about 3 KB.
- ADF textarea custom fields are shown as Markdown in `search` and `fetch` output.

### Fixed

- `link:rm <link-id> -o <org>` failed with "No project specified" when the org had several projects;
  removing by id needs only the org (and falls back to the only configured org).
- `comment:rm --json --yes` printed plain text; it now prints `{issueKey, id, deleted}` only.
- `fetch`, `comment:ls` and exports flattened nested Jira lists into one level of Markdown; nested and
  mixed lists now keep their indentation.
- `issuetypes`, `components`, `versions`, `boards`, `fields` and `users` without a project failed
  with `Project "" not found`; they now resolve the org (and the project when the org has one).
- `--sprint` on a site without a Sprint field reports that, and reports separately when the field
  catalog could not be read; `--sprint none` is then a no-op with a warning, and an `edit` with
  nothing else to change skips the update and reports `updated: false`.
- Attachment paths are checked before any upload or issue creation, so a missing file no longer
  leaves a half-created issue or orphan uploads.
- A `--attach-images` spec written as `path:caption` without quotes is accepted.
- Re-uploading a file whose name already exists on the issue no longer leaves the new upload
  unreferenced: identical content is reused, different content is uploaded under a unique name
  (`comment`, `comment:edit`, `edit`, `create`; JSON adds `reusedAttachments` and `renamedUploads`).

## [0.16.0] - 2026-11-12

### Removed

- **Breaking:** the export flag `--api-token <token>` is gone — a token in argv is visible in `ps`,
  shell history and agent transcripts. Passing it now fails with a pointer to its replacement,
  `--token-stdin`.

### Added

- `--token-stdin` on export (`jirallm <keys>` / `jirallm export`) reads the API token from piped
  stdin, e.g. `pbpaste | jirallm PROJ-123 --token-stdin`.
- `JiraConfig.allowInsecureHttp` and the `JIRALLM_ALLOW_INSECURE_HTTP=1` environment variable opt in
  to a plain-`http://` base URL on a non-loopback host.

### Security

- `--base-url` no longer pairs a stored token with another host: when it is not same-origin with
  the org's configured `base_url`, the export is refused unless the token is piped with
  `--token-stdin`.
- Base URLs must be `https://` with no embedded credentials, query string or fragment — in
  `config.toml`, `init` (flags and wizard), `--base-url` and the `JiraClient` constructor. Plain
  `http://` is accepted only for `localhost` / `127.0.0.1` / `[::1]` or with the opt-in above.
  **An existing config with an `http://` `base_url` stops loading until it is changed or the opt-in
  is set.**
- `JiraClient.downloadAttachment` refuses any URL that is not same-origin with `baseUrl`, so the
  token is never sent to a host named in a Jira response. If Jira reports attachment URLs on a
  different host or port than the configured `base_url` (a Data Center reached through an alias of
  its Base URL, or a gateway base URL), exports of issues with attachments now fail with a
  "not the configured Jira origin" error until `base_url` matches the host Jira reports.
- A redirect to a different port on the Jira host is no longer treated as "the host the caller
  asked for": it now has to pass the same https / private-address / allowlist checks as any other
  redirect target.
- Every id or key placed in a request path is percent-encoded as a single segment, and `''`, `.`
  and `..` are rejected, so a value such as `../issue/PROJ-9?deleteSubtasks=true` can no longer
  reach a different endpoint. `link:rm`, `comment:rm`, `comment:edit`, `comment --reply-to` and
  `attach:rm` additionally reject non-numeric ids up front, dry run included.
- Attachment filenames from Jira are reduced to a safe single path segment and de-duplicated
  case-insensitively; the on-disk name and its link in `task.md` can therefore differ from the name
  in Jira. Issue keys returned by the server are re-validated before they become folder names.
- Export refuses to write through symlinks found inside the output directory (issue folder,
  `task.md`, `attachments/`, attachments, frames folders). `task.md` and attachments are written via
  a temp file and renamed into place, so an interrupted download no longer leaves a truncated file
  that later runs skip.
- `task.md` marks Jira-authored free text as data: a notice with a random per-issue nonce follows
  the frontmatter, and the description, each history entry's body and each worklog comment are
  wrapped in `<<<jira-data NONCE>>>` / `<<<end-jira-data NONCE>>>` lines. Author names, titles and
  field names in tool-written header lines are collapsed to a single line, and frontmatter strings
  escape newlines and control characters.
- Code blocks converted from ADF use a fence longer than any backtick run in their body, the
  `language` attribute is limited to a safe token, and heading levels are clamped to 1–6.
- `--fps` must be a whole number from 1 to 30 and `--max-frames` from 1 to 200. Values of
  `video_frames.fps` / `video_frames.max_frames` already saved in config are rounded and clamped
  into the same ranges instead of being rejected, so an older config keeps loading.
- Frame extraction is bounded: `framewise` is bumped to `^0.2.0`, which stops ffmpeg after 30
  minutes of video or 3000 raw frames, kills runs that exceed its timeout and ships `sharp` 0.35.5
  (fixing its high-severity advisories). Videos that declare more than 30 minutes are skipped with
  a warning (the video file is still exported), and stale `frame-*` / `raw-*` files in a video's
  frames folder are removed before extraction. `JiraExporter` accepts `videoFrames.maxDurationSeconds` to change the cap.
- `init` validates the email address properly before deriving a default base URL from it.

### Changed

- `zod` is bumped to `^4.6.7`.

## [0.15.0] - 2026-10-20

### Added

- New client methods for editing and removing existing worklogs, plus reading one back by id:
  `JiraClient.updateWorklog(issueKey, worklogId, payload)` (`PUT /rest/api/2/issue/{key}/worklog/{id}`,
  any subset of `started` / `timeSpentSeconds` / plain-string `comment` / `visibility`, returns
  `{ id, issueId }` like `addWorklog`), `JiraClient.deleteWorklog(issueKey, worklogId)`
  (`DELETE …/worklog/{id}?adjustEstimate=leave`, so the remaining estimate is untouched) and
  `JiraClient.getWorklog(issueKey, worklogId)` (returns `{ id, started, timeSpentSeconds,
  authorAccountId?, comment? }`, an ADF comment converted to markdown). Failures throw
  `JiraApiError` with the HTTP `status` — a worklog that no longer exists surfaces as `status: 404`
  and is left to the caller to treat as already gone.
- `fetchIssueWorklogs` (and `fetchIssueDetails(..., { includeWorklog: true })`) now also keeps each
  worklog's `id`, `timeSpentSeconds` and `authorAccountId` on `WorklogSummary`, so callers can match
  remote worklogs to local records. The fields are optional and set only when Jira returns them
  (`authorAccountId` is Cloud-only). Existing fields and the markdown output are unchanged;
  `fetch --with-worklog --json` gains the three keys per worklog.
- The package root now exports the `WorklogSummary`, `WorklogWritePayload`, `WorklogWriteVisibility`,
  `WorklogRef` and `JiraWorklog` types.

## [0.14.0] - 2026-10-19

### Added

- `create`/`edit --fix-versions <name>` and `--affects-versions <name>` write the built-in Fix
  versions (`fixVersions`) and Affects versions (`versions`) fields (#27). Both work like
  `--components`: one literal name per occurrence (repeat the flag for several, never comma-split),
  sent as `[{ name }]`, and on `edit` the list replaces the existing set — `--fix-versions ''`
  clears it. Dry-run output shows them under their Jira ids `fixVersions` / `versions`.
- Before writing, `edit` / `create` check `--fix-versions` / `--affects-versions` against the
  issue's edit screen (`editmeta`) or the issue type's create screen (`createmeta`), and abort
  before any upload or write when Jira would reject them (#27). A field missing from the screen is
  reported as such — e.g. `Fix versions isn't on the edit screen of CN-4467, so Jira would reject
  --fix-versions.`, which is common for Story/Task screens — and a name that is not one of the
  screen's allowed values is listed with the valid ones and a `did you mean` hint for a case-only
  mismatch. Clearing with `''` only needs the field on the screen. On `edit` the check is one
  `editmeta` read; on `create` it reuses the create-screen read the `--field` guard already makes.
  It is skipped on `--dry-run`, which stays offline, and warns and proceeds if the screen metadata
  can't be read. New client method: `JiraClient.getEditFields(issueKey)`.
- `jirallm versions -o <org> -P <project>` lists a project's versions with their
  released / unreleased / archived status, the names `--fix-versions` / `--affects-versions`
  expect (#27). Library: `JiraClient.listVersions(projectKey)` and the `JiraVersion` type;
  `createIssue` / `editIssue` accept `fixVersions` and `versions` name lists.
- `--field` now recognises system-field keys (case-insensitively, with or without a `:type`
  suffix) and points to the dedicated flag instead of reporting an unknown custom field — e.g.
  `--field fixVersions:array=2.0.0` says to use `--fix-versions`, `--field status=Done` says to use
  `jirallm transition` (#27). The JQL spellings `fixVersion` / `affectedVersion` are recognised too.
  A configured custom field with the same friendly name still wins.

### Fixed

- `edit` uploaded `--attach` / `--attach-images` files before validating the rest of the input, so
  a malformed `--field` or an unresolvable assignee or sprint failed after the files were already
  on the issue (#27). Every check jirallm makes itself — including the version screen check above —
  now runs before the first upload. Values only Jira validates (component, priority or parent
  names) are still checked by Jira after the upload, so a rejected one leaves the uploaded files in
  place.
- `edit` with only attachment flags uploaded the files and then failed with
  `editIssue called with no fields to update.` (#27). It now uploads, leaves the fields alone and
  reports `{ issueKey, updated: false, attachments }`. `edit` with no field or attachment flag at
  all fails up front with `Nothing to edit: …`, before any network call — `--dry-run` included, so
  `edit KEY --dry-run` alone (which used to print an empty preview) now exits 1. A dry run with
  attachments no longer claims the files were uploaded, and lists them as `attach:` lines like
  `create` does.
- `--components` followed directly by another flag (`edit KEY --components --dry-run`) swallowed
  that flag as the component name, so `--dry-run` was lost and Jira was written to with a
  component called `--dry-run` (#27). `--components`, `--fix-versions` and `--affects-versions` now
  reject a value starting with `--`; single-dash names such as `-1.0` still work.
- `--field constructor=1` (or `__proto__`, `toString`, …) resolved against `Object.prototype` and
  sent a custom field keyed `undefined`, and `fetch --fields constructor` failed with
  `name.startsWith is not a function` instead of the unknown-field error (#27). Field-name lookups now only see own keys.
- Repeated `--components` / `--labels` names are de-duplicated before they reach Jira, and
  `create --components ''` no longer sends an empty `components` list (#27).

## [0.13.1] - 2026-08-01

### Added

- `search --description-format <markdown|adf|both>` chooses how an opt-in `description` is rendered
  in the JSON rows (#26), defaulting to `markdown`. The lossless ADF document is exposed under a
  separate `descriptionAdf` key, never under `description`: `adf` emits `descriptionAdf` only,
  `both` emits both keys, `markdown` emits `description` only — all three from the same search
  request, with no second call. A plain-string (wiki markup) description has no ADF document to
  emit, so `adf` falls back to `description` for it. `description` stays opt-in and is absent from
  every preset, `all` included, because the ADF is roughly 2.1x the size of the Markdown and would
  land on every row of a 50-row page; name it explicitly with `--fields +description`. Naming it
  costs no extra `GET /rest/api/3/field`, though another unknown token, a preset, or any of
  `sprint` / `storyPoints` / `epic` in the same selector still pays for one. Passing
  `--description-format` without `description` in the resolved field set is an error, as is naming
  `description` when an org config maps a custom field to that key — see `README.md` for both.

### Changed

- `convertADFToMarkdown` moved out of the `JiraClient` class into a pure leaf module
  (`src/lib/adfToMarkdown.ts`), so the search path can render descriptions without depending on the
  client (#26). This is an internal refactor, not a breaking change:
  `JiraClient.convertADFToMarkdown` is retained as a delegate and the published `./client` API
  surface is unchanged.

### Fixed

- `search --json --fields "summary,description"` returned `description` as the raw Jira ADF object
  while `fetch --json` returned the same field as a Markdown string (#26). One field name now has
  one shape across both commands: on the search path `description` is always rendered to Markdown
  through the same converter `fetch` uses, and `SearchRow['description']` — which type-checked as
  `string | undefined` the whole time, so `.slice()` / `.toLowerCase()` compiled and then threw at
  runtime — now matches the value actually emitted. The two renderings are byte-identical, embedded
  media included: whenever `description` is in the resolved field set, `search` additionally
  requests Jira's `attachment` field and derives the same attachment metadata `fetch` does, so a
  `media` node comes out as `![image](attachments/screenshot.png)` on both paths. A search that
  does not select `description` requests no extra field. `fetch` is unchanged — it already returned
  Markdown, and `fetch --raw` already yields the ADF in a single request.
- `search --fields +Description` (mis-cased) now reports the accurate alias diagnosis —
  `"Description" → "description"` — instead of failing with the unused-`--description-format` error
  when that flag was passed alongside it. `description` exempts itself from `search`'s raw-ID check
  by exact spelling, so a mis-cased token falls through to the catalog check like any other display
  name.
- `convertADFToMarkdown` no longer throws on a malformed ADF node (#26). A `null`, `undefined` or
  non-object entry in a `content` array, a node carrying no usable `type`, or a `content` property
  that is not an array previously raised a `TypeError` that aborted the whole operation — a whole
  page of issues for `search`, the whole issue for `fetch`. Malformed nodes are now skipped and
  traversal continues with their siblings, and a document whose own `content` is missing or not an
  array returns an empty string. Well-formed documents render exactly as before, including the
  positional attachment fallback. This covers every caller: descriptions, comments and worklog
  comments across `fetch`, `export`, `comment` and `search`.

## [0.13.0] - 2026-08-01

### Added

- The normalised `parent` object returned by `fetch --json` and `search --json` now also carries
  `issueType` and `priority` (#22), so an Epic parent can be told apart from a Story/Task parent
  without a second `fetch` on the parent key or a `--raw` round trip. Both are omitted when Jira
  does not supply them; no extra request is made.
- `search` now includes `parent` in its default field set (#21): every row carries the same
  normalised `{ key, title, status, issueType, priority }` object `fetch` returns (omitted when the
  issue has no parent),
  so a `parent in (A, B, C)` query groups into a parent → children map without an extra `fetch` per
  child. Drop it with `--fields -parent`; a narrowing selector like `--fields summary,status` omits
  it. Human-readable output labels the parent key on each line when present.
- `search --fields` now projects `epic` (#25). The instance's Epic Link custom field id is resolved
  at runtime — the org's `[orgs.X.export.custom_fields] epic` override first, else auto-detected
  from the field catalog (the `com.pyxis.greenhopper.jira:gh-epic-link` schema, or a field named
  "Epic Link"), else the common epic custom field ids — and added to the request exactly as `sprint`
  and `storyPoints` already were, so `jirallm search 'project = PROJ' --fields default,+epic` emits
  the epic on every row. Either shape Jira returns is read — an epic object or a bare epic key, with
  the title omitted when Jira supplies none — on both the resolved-id and the fallback path. The
  catalog read is memoised per client, so one invocation makes at most one `GET /rest/api/3/field`
  across the raw-ID check and the sprint / story-points / epic detection.
- `ParentRef` is now a public type export (used by `JiraTaskData.parent` and
  `JiraTaskSummary.parent`).
- Failed Jira requests now throw a `JiraApiError` carrying the response `status`, `body` and
  `headers` instead of a flat `Error`, so callers can branch on the status code and read Jira's
  error payload without re-issuing the request.
- `export --include-parent` pulls a child's parent along as its own full bundle (#24) — its own
  directory with `task.md`, attachments and frames — instead of only the flattened
  `parent: "PROJ-100 - <title>"` frontmatter line, so the parent's description, where the
  requirements usually live, travels with the child. The whole ancestor chain is walked: a sub-task
  under a Story under an Epic pulls both. It is the counterpart to `--include-subtasks`, which goes
  the other way and stays metadata-only. The flag has no org-config counterpart; the library
  equivalent is `includeParent` on `ExportOptions`.
- `JiraClient.clearFieldCaches()` resets the memoised `GET /rest/api/3/field` catalog together with
  the sprint, story-points and epic-link detector caches (#25). The catalog cache now also holds a
  failed read, which is right for a CLI invocation but would pin a transient 5xx for the lifetime of
  a long-lived SDK client; this is the escape hatch that lets the next call re-read it.

### Changed

- `--fields` now matches field names case-insensitively, on both the add and the drop side (#25).
  `--fields "+Epic"`, `--fields "+STORYPOINTS"` and `--fields "minimal,-Subtasks"` resolve to the
  canonical friendly names instead of being rejected, and raw-ID aliases fold the same way
  (`DueDate` → `dueDate`). Two things stay case-sensitive by design: an unmapped raw Jira field ID
  is sent to `search` exactly as typed (pass `environment`, not `Environment`), and a configured
  custom-field key is matched as configured, so `--fields Team` against a configured `team` key is
  still reported as unknown.
- `epic.title` is now optional on `JiraTaskData` and `JiraTaskSummary` (#25). Jira hands back a bare
  epic key with no summary on some instances, so the title can legitimately be absent; the exported
  frontmatter prints the key alone rather than `KEY - undefined`, and `--json` omits the `title`
  property entirely. Consumers that read `epic.title` must now handle `undefined`.

### Removed

- The unused `includeParentEpic` field has been dropped from the public `ExportOptions` type (#24).
  This is a breaking change to that public type: passing `includeParentEpic` in an object literal —
  the usual way to call `exportIssues` — is now a compile error, because TypeScript's excess
  property check rejects it. The field was declared but never read, so nothing it was meant to do is
  lost and no runtime behaviour changes; the fix is to delete the property from the call.

### Security

- Redirects to private or non-allowlisted hosts are refused. A Jira response redirecting to a
  loopback, link-local or RFC 1918 address (or any host outside the configured site) no longer has
  the request — and its `Authorization` header — followed to that target.

### Fixed

- `jirallm search 'project = PROJ' --fields "minimal,-Subtasks"` now genuinely drops `subtasks`
  (#25). The exclude side was matched case-sensitively, so a capitalised `-Subtasks` left the key in
  the resolved set and the user got the "`search` cannot project `subtasks`" warning despite having
  explicitly excluded it. On the include side, `--fields Sprint` is likewise accepted now instead of
  being rejected as an unknown field.
- A field-catalog read that fails is now memoised like a successful one (#25). Against a
  `/rest/api/3/field` that 500s or 403s,
  `jirallm search 'project = PROJ' --fields "default,+epic,+customfield_10050"` issued four requests
  to the dead endpoint — the raw-ID check plus the sprint, story-points and epic-link detections,
  each retrying it independently — and now issues one. The guarantee is now clean: at most one
  `GET /rest/api/3/field` per invocation, success or failure. Concurrent callers share the in-flight
  request instead of each starting their own, and the rejection is rethrown unchanged, so error
  handling is unaffected. Use `JiraClient.clearFieldCaches()` to retry after a transient failure.
- `search --fields` no longer accepts `epic` and `subtasks` and then silently returns neither (#25).
  Both friendly names map to internal sentinels that are stripped from the wire request, and
  `search` had no step to resolve them the way it already resolved `sprint` and `storyPoints`, so
  `jirallm search 'project = PROJ' --fields default,+epic` and `--fields minimal` returned rows
  without either field while `fetch` on the same issue returned both. `epic` is now resolved and
  returned. `subtasks` cannot be projected by `search` at all — Jira returns no subtasks in a search
  page, so it would mean one extra request per row on a page of up to 50 — and it now fails loudly
  instead of silently: naming it explicitly (`--fields subtasks`, `--fields default,+subtasks`) is
  an error exiting 1 and pointing at `jirallm fetch <KEY> --with-subtasks`, while `subtasks` arriving
  only implicitly — from a preset (`minimal`, `default` and `all` all contain it) or the configured
  base — prints one `Warning:` line on stderr and the search proceeds, so those presets stay usable.
  Both guards match the name case-insensitively.
  `fetch` and `export` are unchanged and still supply subtasks via `--with-subtasks` /
  `includeSubtasks`.
- `--fields "+name"` now adds to the current field set instead of replacing it (#23). Previously a
  lone `+name` (with no `-name` alongside it and no explicit preset) was indistinguishable from a
  bare replacement list, so asking for one extra field silently discarded the rest of the preset —
  `fetch PROJ-1 --fields "+priority"` returned a single field instead of the default set plus
  `priority`. `+name`/`-name` now consistently adjust the current set across `export`, `fetch` and
  `search`; a bare comma list or an explicit preset still replaces it.
- Unrecognised `--fields` names are now rejected instead of being silently dropped (#23). A typo
  such as `--fields "+issuelinkz"` previously yielded no data and no diagnostic; `fetch` and
  `export` now fail with the offending name and the list of valid ones. `search` still passes
  unmapped raw Jira field IDs (`customfield_10050`, `environment`) straight through, as documented.
- `search --fields` now catches typos in those raw pass-through IDs (#23). A name outside jirallm's
  vocabulary is verified against the instance's field catalog (one extra `GET /field`, made only
  when such a name is present) and rejected with a closest-match suggestion instead of silently
  producing an empty column. Only IDs are accepted — a display name is rejected with the ID to use
  (`"Team" → "customfield_10050"`). `*all`/`*navigable` and `-name` exclusions are never checked, and
  a catalog that cannot be read only warns, leaving the search to run as before.
- `export --fields` adjustments now compose with the org's configured `[orgs.X.export.fields]` base
  rather than discarding it (#23). An unrecognised name coming from config warns and continues, so a
  stale config cannot hard-fail an export.
- `search --json` rows are now shaped from the resolved `--fields` set (#20) instead of a fixed
  projection, so a narrowed or widened selector is reflected in the emitted rows.
- A key repeated on an `export` command line is now exported once (#24).
  `jirallm export PROJ-123 PROJ-100 PROJ-100` previously fetched `PROJ-100` twice and reported it in
  both the "Imported" and the "Updated" summary bucket, printing its download banner twice;
  attachment bytes were already guarded, but the issue fetch, comments, changelog, subtask fetch,
  markdown rewrite and video frame extraction all repeated. Keys are now deduplicated
  case-insensitively, keeping the casing and position of the first occurrence, and each one is
  reported exactly once. The dedupe happens both in the CLI — so the `--dry-run` listing and the
  `Exporting N issue(s)` count agree with what is written — and inside `JiraExporter.exportIssues`,
  so programmatic callers get the same guarantee.

## [0.12.0] - 2026-07-21

### Added

- `users <query>` (alias `user`): resolve any Jira user to their `accountId` by email, display name
  or accountId prefix — no more `assign --dry-run` detour. Supports `-P/--project` and
  `--issue` to restrict results to assignable users, `--limit`, and `me` as a query shorthand.
- `--sprint <id|active|none>` on `create` and `edit`: a first-class Sprint flag. Pass a sprint id,
  `active` to auto-resolve the project's scrum board's active sprint, or `none`/`null` to clear it —
  no more `--field customfield_XXXXX:number=`. `--board <name>` disambiguates `active` when the
  project has several scrum boards.
- `--field name=` (empty) or `--field name=null` now clears any nullable field (writes JSON `null`),
  for both friendly names and raw `customfield_NNNNN` ids.
- `--attach-images` now accepts **any** file type, and `--attach-media` is available as an alias:
  - videos (`.mp4`, `.mov`, `.webm`, `.mkv`, …) are sized inline via `ffprobe`, falling back to
    parsing `ffmpeg -i` output; without either binary the video still embeds, just unsized;
  - non-media files (`.txt`, `.log`, `.har`, …) embed as a compact ADF `mediaGroup` tile instead of a
    full-width attachment card, and consecutive uncaptioned files share one tile row.
- Positional embedding: write `@@media:<file>@@` on its own line in the body to place a file exactly
  there instead of appending it. Matches the basename or the path passed on the command line, works
  with `--no-wiki`, and warns (leaving the text alone) when nothing matches.
- `fetch --rendered` adds `expand=renderedFields` and returns a `renderedFields` object alongside the
  raw fields (implies raw JSON), so rich bodies can be verified as rendered HTML without dropping to
  raw REST. `fetch --expand <list>` passes arbitrary Jira expand params through on the raw object.
- `comment:ls --rendered` adds `expand=renderedBody` and includes `renderedBody` per comment
  (implies JSON).
- `--no-wiki` on `create` and `edit`, matching `comment --no-wiki`: the description is sent verbatim
  instead of being converted markdown → wiki, so Jira wiki-markup templates (`h2.`, `#`, `{panel}`)
  can be submitted as-is.
- `attach --json` now emits the full attachment objects Jira returns (#19) — `self`, `mimeType`,
  `created`, `content`, `thumbnail` and `author` — typed as `UploadedAttachment` rather than narrowed
  to id/filename/size.

### Fixed

- `create --field` is now pre-flighted against the project + issue-type create screen (#12). Jira
  silently drops (and defaults) custom fields that are not on the create screen, so values were lost
  without any error; the command now aborts with the offending field ids before the POST, and
  warns-and-proceeds when the screen cannot be fetched.

## [0.11.0] - 2026-07-21

### Added

- `fetch` now resolves the shared `default` field preset (components, labels, priority, assignee, …)
  and org custom fields (#3), so `--json` is no longer trimmed to key/title/status/description/
  issueType. `--fields <list>` reuses the `export` preset/`+add`/`-drop` resolver.
- `fetch --raw` dumps the untouched Jira field object (`fields=*all&expand=names`) for verifying what
  actually landed after a `create` or `edit`, backed by a new `JiraClient.fetchIssueRaw`.

### Fixed

- `create`/`edit` `--components` is now repeatable (one literal name per occurrence, like
  `-F/--field`) instead of comma-split (#2). Splitting on `,` tore a single valid component name
  containing a comma (e.g. `"Foo, Bar & Baz"`) into non-existent ones.

## [0.10.0] - 2026-07-20

### Added

- `--attach-images <spec...>` on `comment`, `comment:edit`, `create` and `edit`: uploads images and
  embeds them as ADF `mediaSingle` nodes instead of wiki thumbnails, so they can be sized and
  aligned. Spec format is `file.png` or `file.png:"caption"`.
- `--image-layout` (`center`, `align-start` (default), `align-end`, `wrap-left`, `wrap-right`,
  `wide`, `full-width`) and `--image-width` (percent of container width, 1–100, default 50).
- `--attach` on `create` and `edit` (embeds into the issue description).
- Image pixel dimensions are read from the file header (PNG/JPEG/GIF/WEBP/BMP) and sent to Jira.

### Notes

- Content is still posted through REST v2 (wiki markup) so Jira keeps generating the ADF for tables,
  code blocks and attachment cards; `jirallm` then rewrites only the marked images over REST v3.
- Captions are emitted as an italic (`em`) paragraph directly after the image. ADF's `caption` node
  is deliberately **not** used: Jira stores it but never renders it in comments (Confluence only).
- `--attach` behaviour is unchanged (images still embed as `!file|thumbnail!`).

## [0.9.0] - 2026-07-15

### Added

- `comment:edit` accepts attachments, matching `comment`.

## [0.8.0] - 2026-07-15

### Added

- `comment:edit` for editing an existing comment.
- `edit` now supports `parent` and due date.

## [0.7.0] - 2026-07-08

### Added

- Attachments can be embedded in comments, and media is rendered when reading issues back.
- Comment listings and issue details now include the full comment body instead of a truncated
  preview.

## [0.6.1] - 2026-07-07

### Fixed

- The CLI now runs when invoked through a symlinked `bin` (e.g. a `pnpm link`ed global install).

## [0.6.0] - 2026-07-07

### Added

- Org and project context is inferred from the working directory and config, so most commands no
  longer need explicit `-o/-P` flags.

### Changed

- Assorted CLI ergonomics and safety improvements around the inferred context.

## [0.5.0] - 2026-07-05

### Changed

- Replaced the local video frame extractor with [`framewise`](https://www.npmjs.com/package/framewise).
- Migrated the release pipeline to the shared
  [`@doryski/release`](https://www.npmjs.com/package/@doryski/release) workflow.

## [0.4.0] - 2026-07-04

### Added

- `export` subcommand, plus `--with-*` data flags on `fetch` and `export` for opting into extra
  issue data.

### Fixed

- The release version is now derived from conventional commits.

## [0.3.0] - 2026-06-09

### Added

- Custom field and component support on `create` and `edit`.

## [0.2.0] - 2026-05-23

### Added

- Discovery, search and mutation commands: `me`, `projects`, `boards`, `sprints`, `issuetypes`,
  `linktypes`, `search`, `fetch`, `create`, `edit`, `assign`, `link`, `attach`, `watchers`. Read
  commands emit JSON when stdout is not a TTY; write commands accept `--dry-run`.
- `comment` command with markdown → wiki conversion and chunking for long bodies.
- `board:issues` and `transition` commands.
- `worklog` command for batch Jira time logging.
- `upgrade` command with a version check and update notifier.
- Configurable field selection and custom fields on `export`.
- Export results and the summary output now include file paths.
- A `.gitignore` is auto-generated in the export output directory.

### Changed

- Flattened the frontmatter structure and enriched export item metadata.

## [0.1.1] - 2026-05-03

### Changed

- Replaced `keytar` with [`@napi-rs/keyring`](https://www.npmjs.com/package/@napi-rs/keyring)
  for OS keychain access. Ships prebuilt binaries via NAPI-RS — no `node-gyp`
  rebuild required, fixing failures on global installs (`pnpm add -g jirallm`,
  `npm i -g jirallm`).
- Updated `jirallm doctor` and setup hints to reflect the new backend.

### Platforms

- Prebuilt binaries available for macOS (arm64, x64), Linux (x64, arm64, arm,
  riscv64; glibc and musl), Windows (x64, arm64, ia32), and FreeBSD (x64).
- Linux still requires a Secret Service provider (`gnome-keyring`, KWallet) for
  keychain operations.

## [0.1.0] - 2026-05-01

### Added

- Initial public release.
- CLI `jirallm <ISSUE-KEY> [ISSUE-KEY ...]` for exporting one or more Jira issues
  into a structured folder.
- ADF-to-Markdown rendering for issue descriptions and comments.
- Authenticated download of all attachments with original filenames.
- Video frame extraction via `ffmpeg` with `pixelmatch`-based deduplication of
  near-identical frames; configurable via `--fps`, `--max-frames`, and
  `--no-video-frames`.
- Optional subtask metadata via `--include-subtasks`.
- Per-issue `index.md` summary suitable for pasting into an LLM context window.
- Programmatic API (`JiraExporter`, `JiraClient`, `loadProfile`, and credential
  helpers) for use as a library.
- Multi-organization / multi-project configuration in
  `~/.config/jirallm/config.toml` (or `$XDG_CONFIG_HOME/jirallm/config.toml`),
  with API tokens stored in the OS keychain via `keytar` (macOS Keychain,
  libsecret, Windows Credential Manager) — never written to disk.
- `jirallm init` interactive setup wizard (creates a new org or adds a project
  to an existing one) and `jirallm doctor` reachability check.
- `jirallm auth set|rm|list|status` and `jirallm orgs list|rm|project rm`
  subcommands for credential and config management.
- `jirallm setup` to install missing system dependencies (`ffmpeg`) with
  cascading consent, and `jirallm setup --bundled` to install the
  `ffmpeg-static` npm package globally instead of touching the system.
- `jirallm init` offers to run `jirallm setup` at the end when video frames are
  enabled and `ffmpeg` is missing from `PATH`. Defaults to opt-in everywhere
  except macOS without Homebrew, where it defaults to no (since setup may
  cascade into a long Homebrew + Xcode CLT install).

[0.17.0]: https://github.com/doryski/jirallm/releases/tag/v0.17.0
[0.16.0]: https://github.com/doryski/jirallm/releases/tag/v0.16.0
[0.15.0]: https://github.com/doryski/jirallm/releases/tag/v0.15.0
[0.14.0]: https://github.com/doryski/jirallm/releases/tag/v0.14.0
[0.13.1]: https://github.com/doryski/jirallm/releases/tag/v0.13.1
[0.13.0]: https://github.com/doryski/jirallm/releases/tag/v0.13.0
[0.12.0]: https://github.com/doryski/jirallm/releases/tag/v0.12.0
[0.11.0]: https://github.com/doryski/jirallm/releases/tag/v0.11.0
[0.10.0]: https://github.com/doryski/jirallm/releases/tag/v0.10.0
[0.9.0]: https://github.com/doryski/jirallm/releases/tag/v0.9.0
[0.8.0]: https://github.com/doryski/jirallm/releases/tag/v0.8.0
[0.7.0]: https://github.com/doryski/jirallm/releases/tag/v0.7.0
[0.6.1]: https://github.com/doryski/jirallm/releases/tag/v0.6.1
[0.6.0]: https://github.com/doryski/jirallm/releases/tag/v0.6.0
[0.5.0]: https://github.com/doryski/jirallm/releases/tag/v0.5.0
[0.4.0]: https://github.com/doryski/jirallm/releases/tag/v0.4.0
[0.3.0]: https://github.com/doryski/jirallm/releases/tag/v0.3.0
[0.2.0]: https://github.com/doryski/jirallm/releases/tag/v0.2.0
[0.1.1]: https://github.com/doryski/jirallm/releases/tag/v0.1.1
[0.1.0]: https://github.com/doryski/jirallm/releases/tag/v0.1.0
