# Third-Party Notices

SiteLens keeps runtime dependencies intentionally small.

## Runtime Public APIs

- Cloudflare DNS-over-HTTPS JSON endpoint
  - Used for DNS record lookups.
  - Documentation: https://developers.cloudflare.com/1.1.1.1/encryption/dns-over-https/make-api-requests/
  - Authentication: none required.

- IPinfo Lite API
  - Used for optional IP and ASN intelligence when the user provides a token.
  - Documentation: https://ipinfo.io/developers
  - Authentication: user-provided token stored in extension local storage.

## Development Tooling

- web-ext
  - Used for Firefox extension linting and package generation.
  - Package: https://www.npmjs.com/package/web-ext
  - License: MPL-2.0

## Removed From Runtime Package

The runtime package does not include bundled icon fonts, custom legacy fonts, or legacy extension logos. SiteLens uses system fonts and original SVG icons.
