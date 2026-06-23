# SiteLens

SiteLens is a Firefox-first WebExtension for inspecting the active page's HTTP status, redirect path, SEO health signals, DNS records, response headers, and IP intelligence.

Version `1.0.0` is available from [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/sitelens/).

- [Install SiteLens](https://addons.mozilla.org/en-US/firefox/addon/sitelens/)
- [Product and support page](https://cmd-designs.com/sitelens/)

## Features

- Page-health and SEO inspection.
- HTTP status, redirect, response-header, and security-header reporting.
- DNS record analysis through Cloudflare DNS over HTTPS.
- Optional IP intelligence using a user-provided IPinfo Lite token.
- Local JSON and CSV report exports.
- No accounts, advertising, analytics tracking, or CMD Designs-controlled remote logging in v1.

## Build and validate

Requirements:

- Node.js 24
- npm 11 or later

```sh
npm ci
npm run check
npm run package
unzip -t build/sitelens-firefox-local.xpi
```

The package command writes `build/sitelens-firefox-local.xpi`.

## Source layout

- `src/` contains authored extension source.
- `dist/` contains generated runtime files and is intentionally tracked.
- `images/` contains SiteLens extension icons and brand assets.
- `scripts/build.js` reproduces `dist/` from `src/`.

## Privacy

Page analysis and exports remain local. DNS lookups send the requested domain and record type to Cloudflare DNS over HTTPS. IP intelligence runs only when a user supplies an IPinfo Lite token, which Firefox stores in extension-local storage.

## Development model

This repository is the official public source mirror for approved SiteLens releases. CMD Designs maintains development privately and publishes reproducible release snapshots here. Issues are welcome. Pull-request changes must be reviewed and reapplied to the canonical development repository before appearing in a release.

## License and trademarks

SiteLens source code is available under the MIT License. The SiteLens name, logo, and related brand assets remain trademarks of CMD Designs, LLC; see `TRADEMARKS.md`.
