# SYMDash desktop

The desktop client is a secure Electron shell around the deployed SYMDash
application. It intentionally does not bundle a second Next.js server. That
keeps Convex Auth sessions, realtime data, voice calls, workflows, and web
deployments on one product/backend while Electron supplies native windows,
menus, media permissions, deep links, installers, and signed automatic updates.

The packaged client currently targets the verified live origin:
`https://symdash.com`. Change `PRODUCTION_APP_URL` in
`config.cjs` only when a replacement canonical domain is live. Google OAuth
opens in the system browser and returns through `symdash://auth/callback`.

## Private agent calls

Open **Call → New Agent Call** or choose **Private call** in an agent DM.
See the [harness setup and data flow](../docs/AGENT_CALLS.md) for supported
clients, on-device commands, model usage, handoff and the standalone Mac preview.

## Local development

Open the live application:

```bash
pnpm desktop:dev
```

Or point Electron at a separately running local web app:

```bash
pnpm dev
SYMDASH_APP_URL=http://localhost:3000 pnpm desktop:dev
```

Packaged builds ignore `SYMDASH_APP_URL`; this prevents a local environment
variable from turning an installed app into a privileged browser for another
origin.

## Verification and installers

```bash
pnpm desktop:test
pnpm desktop:pack
pnpm desktop:dist:mac
pnpm desktop:dist:win
pnpm desktop:dist:win:store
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

The direct Windows NSIS installers use Azure Artifact Signing with the
`symdash-public-release` Public Trust certificate profile. GitHub Actions
authenticates without a stored client secret through the `artifact-signing`
environment and Microsoft Entra workload identity federation. The custom
electron-builder signing hook signs the packaged application and final
installers before electron-builder generates blockmaps and update hashes.

The repository requires `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, and
`AZURE_SUBSCRIPTION_ID` GitHub Actions secrets. The Entra application needs the
**Artifact Signing Certificate Profile Signer** role on the certificate
profile. Local PFX signing through `WIN_CSC_LINK` remains supported for
developers who use a different certificate.

The Microsoft Store build uses the reserved `SYMXLabs.SYMDash` package
identity and `SYMX Labs` publisher display name. Run
`pnpm desktop:dist:win:store` to produce x64 and ARM64 AppX packages. Microsoft
signs accepted Store packages after certification, so this submission path does
not require buying a separate code-signing certificate.

Tagging `vX.Y.Z` runs the macOS and Windows jobs and attaches their artifacts to
a GitHub release. Release downloads follow the repository visibility: they are
private while the repository is private and public after the repository is
made public. The same tagged workflow also copies signed installer files to the
public Vercel Blob download and update channel.

The desktop package version and the release tag must match.

## Automatic updates

Direct macOS DMG and Windows NSIS installs check the public SYMDash release
feed shortly after launch and every four hours while running. When a new stable
version exists, the app asks before downloading it, shows native
taskbar/Dock progress, installs the verified package, and relaunches SYMDash.
Users can also choose **Check for Updates…** from the application/help menu.

Microsoft Store installs use Store-managed updates instead of the direct
updater. Development and unpackaged builds never contact the release feed.

The tag release workflow publishes `latest-mac.yml`, `latest.yml`, ZIP/NSIS
packages, and blockmaps to the public Vercel Blob update channel. Publish the
versioned artifacts before deploying download-page metadata for that version.
