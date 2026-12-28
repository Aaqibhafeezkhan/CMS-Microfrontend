# Browser persistence contract

CMS Ultra is a client-side demonstration. Browser storage is the persistence boundary; this is not a substitute for a server-side database or authorization service.

| Key | Owner | Shape |
| --- | --- | --- |
| `cms_session` | Angular Auth / shell | Demo session with nested user, issuedAt and expiresAt |
| `cms_users` | Angular Auth | Demo user profiles and role assignments; no stored passwords |
| `cms_articles` | React Editorial | Article records, lifecycle state and revisions |
| `cms_collaboration_comments` | Svelte Collaboration | Article-linked comments |
| `cms_collaboration_activity` | Svelte Collaboration | Recent activity entries |
| `cms_assets` | Vue Media | Asset metadata and stable media references |
| `cms_media_selection` | Vue Media → React Editorial | One-shot selected asset reference with `altText` and `decorative` metadata |
| `cms_platform_schema` | Root platform | Browser contract version metadata |
| `cms_sidebar_collapsed` | Root shell | UI preference |

Uploaded image Blobs are stored in IndexedDB database `cms-media-library`, object store `assets`, keyed by stable asset ID. Article records keep `media://<assetId>` references. Object URLs are temporary previews and must not be persisted.

The root platform helper exposes allowlisted reads/writes, session validation and a versioned CustomEvent contract. Current MFEs also use focused local storage wrappers so they can preserve local component state when writes fail. Callers must check write results before updating visible success state or publishing success events.

Same-tab changes are coordinated with browser CustomEvents. Cross-tab changes use the browser `storage` event. Storage events do not fire in the tab that performed the write. Data remains in the current browser profile; clearing site data removes the demo workspace.

## Collection read states and recovery

`CMSPlatform.inspectCollection(key)` reads one collection (`cms_articles`, `cms_collaboration_comments`, `cms_collaboration_activity`, `cms_assets`) and returns `{ key, status, value, raw, message }`. The status is one of:

| Status | Meaning |
| --- | --- |
| `ok` | Stored value parsed as a JSON array; `value` holds the records |
| `missing` | No value stored for the key yet |
| `malformed` | Stored text is not valid JSON; `raw` holds the original text |
| `non-array` | Stored JSON is not an array; `raw` holds the original text |
| `unavailable` | Browser storage could not be read (blocked or disabled) |
| `invalid` | The key is not a registered collection |

`initializeCollection(key, seed)` writes `seed` only when the key is genuinely `missing`. For `malformed`, `non-array` or `unavailable` data it returns an empty list and leaves the stored value untouched. `getSnapshot()` includes a `recovery` list built from `getRecoveryState()`, which reports every collection that is `malformed`, `non-array` or `unavailable`.

The root dashboard shows a recovery notice for those collections and does not overwrite them until the user chooses an action:

- `keep` — leave the stored value untouched and hide the notice for this session.
- `backup-and-reset` — copy the original raw text to `<key>:recovery-backup`, then write an empty array to the collection. If the backup cannot be saved, the collection is not reset.
- `reset` — discard the unreadable value and write an empty array after the explicit click.

`recoverCollection(key, action)` refuses to change collections that are `ok`, `missing` or `unavailable`, and returns `{ ok, status?, reason? }`. Failed writes dispatch `cms:storage:error` so the recovery panel can tell the user that nothing was replaced.
