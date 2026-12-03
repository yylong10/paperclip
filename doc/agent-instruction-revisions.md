# Legacy instruction revision compatibility

The revision-based design in the first version of PR #14325 has been superseded
by [persistent agent files](agent-files.md). Current managed files are authoritative;
new edits do not create revision or head rows.

Published migrations 0285 and 0286 and existing revision records are retained so
preview installations and saved sessions can upgrade safely. Old heads are
adopted once. Legacy collectors and UUID-based APIs compare their baseline bytes
against current files before writing. Read-only history and restore endpoints
remain for pre-upgrade records; they are not advertised as new agent capabilities
or shown as a history feature in the current file editor.

See the current document for directory layout, synchronization, conflicts,
authorization, recovery, and verification.

## Local external instruction history

Local external entry files retain their configured paths and remain authoritative.
Instance administrators can save, inspect, compare and restore their revisions using
the existing instruction history endpoints. Agents and ordinary users cannot use
this host-file capability. Managed agent files keep the existing behavior above.

Snapshots are stored under the instance data directory's
`external-instruction-history`, scoped by company, agent, configured root and entry.
History preserves the initial observed content and subsequent saves or observed
local changes; it does not watch or reconstruct intermediate edits between reads.
A restore creates a new revision. No legacy revision/head tables are written.

Writes require the version or content hash read by the editor, reject stale bases,
recheck current disk contents before replacement, and use regular-file checks plus
atomic replacement. External editors do not share Paperclip's agent lock; avoid
editing the same file concurrently while saving or restoring from the browser.
Only the configured entry is versioned; handoff files and other working files keep
their existing location and behavior. Include the history directory in data backups.
