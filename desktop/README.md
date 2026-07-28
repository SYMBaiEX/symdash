# Space Case desktop

The desktop client is a secure Electron shell around the deployed Space Case
application. It intentionally does not bundle a second Next.js server. That
keeps Convex Auth sessions, realtime data, voice calls, workflows, and web
deployments on one product/backend while Electron supplies native windows,
menus, media permissions, deep links, and installers.

The packaged client currently targets the verified live origin:
`https://spacecase-one.vercel.app`. Change `PRODUCTION_APP_URL` in
`config.cjs` only when a replacement canonical domain is live. Google OAuth
opens in the system browser and returns through `spacecase://auth/callback`.

## Local development

Open the live application:

```bash
pnpm desktop:dev
```

Or point Electron at a separately running local web app:

```bash
pnpm dev
SPACECASE_APP_URL=http://localhost:3000 pnpm desktop:dev
```

Packaged builds ignore `SPACECASE_APP_URL`; this prevents a local environment
variable from turning an installed app into a privileged browser for another
origin.

## Verification and installers

```bash
pnpm desktop:test
pnpm desktop:pack
pnpm desktop:dist:mac
pnpm desktop:dist:win
```

Artifacts are written to `release/`. Build Windows installers on Windows (or
use the release workflow); the macOS build produces a universal Apple
Silicon/Intel DMG and ZIP.

## Signing and distribution

macOS distribution needs a Developer ID Application certificate plus Apple
notarization credentials. `electron-builder` accepts either App Store Connect
API credentials (`APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`) or
the Apple ID credentials used in `.github/workflows/desktop-release.yml`.
Notarization is enabled automatically when a complete credential set exists.

Windows distribution should use an Authenticode code-signing certificate via
`WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD` in GitHub Actions. Unsigned NSIS
installers still build, but Windows SmartScreen will warn recipients.

Tagging `vX.Y.Z` runs the macOS and Windows jobs and attaches their artifacts to
a GitHub release. Because this repository is private, those release downloads
remain private; copy the signed installer files to the public download channel
you choose before broadly distributing them.

The desktop package version and the release tag must match.
