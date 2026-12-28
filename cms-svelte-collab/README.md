# CMS Ultra — Svelte Collaboration

Svelte 3 + TypeScript microfrontend for article-linked discussions and browser-based CMS activity.

## Capabilities

- Select articles from the shared `cms_articles` collection.
- Create, edit, delete, resolve and reopen article comments.
- Recognize and suggest demo-user mentions.
- Filter the activity feed by article, actor and event type.
- Refresh shared collections from same-tab CMS events and cross-tab storage changes.
- Show media metadata updates (`media:updated`) alongside upload, delete, article, comment and auth activity.
- Surface comment/activity persistence errors without pretending a failed write succeeded.
- Record comment edits and deletions in the activity feed with safe identifiers and no comment bodies.

Comments and activity are stored in `cms_collaboration_comments` and `cms_collaboration_activity`. This is a browser-local collaboration demonstration, not server-backed real-time messaging, multi-user presence or synchronized concurrent editing.

Session handling is a client-side demo only. The workspace accepts the shared `cms_session` record only when it has a non-empty `user.id`, a supported role (`Administrator`, `Editor` or `Contributor`) and a future `expiresAt`. Missing, malformed or expired sessions are shown as a guest (`Not signed in`); guests can read discussions and activity but cannot create, edit, delete or resolve comments. The workspace re-checks `cms_session` on storage changes and `auth:login` / `auth:logout` events.

## Local development and build

```bash
npm ci --legacy-peer-deps
npm start
npm run build
```

The development server uses port `8083`. The production output is `dist/main.js`, a SystemJS-compatible bundle.
