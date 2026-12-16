# Third-party notices

SYMDash depends on third-party packages and assets. Their licenses and terms
apply independently of the license selected for SYMDash itself.

## Included visual assets

The three character sprites in `public/assets/kenney/` are from Kenney asset
packs and are offered under
[CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/).
Attribution is not required; the source is [kenney.nl](https://kenney.nl/).

## JavaScript and native dependencies

The package-manager lockfiles identify the exact dependency graph. Review the
installed metadata with:

```bash
pnpm licenses list
pnpm --dir desktop licenses list
pnpm --filter @symdash/realtime licenses list
pnpm --filter @symdash/realtime-speech-worker licenses list
```

Most installed packages declare permissive MIT, ISC, Apache-2.0, or BSD-family
licenses. The graph also contains packages under other terms, including MPL,
CC-BY, and an optional platform-specific libvips binary under LGPL terms.
Downstream distributors are responsible for reviewing and satisfying the
license obligations for the exact artifacts they ship.

## Cloudflare RealtimeKit

As of the July 29, 2026 audit, the npm metadata and installed package contents
for `@cloudflare/realtimekit` and
`@cloudflare/realtimekit-virtual-background` do not declare a package license.
Cloudflare publishes [RealtimeKit third-party license
notices](https://developers.cloudflare.com/realtime/realtimekit/legal/3rdparty/),
but those notices describe dependencies and are not a license grant for the
RealtimeKit SDK itself. Confirm the applicable
[Cloudflare terms](https://www.cloudflare.com/terms/) before redistribution.

This file is an engineering inventory, not legal advice or a substitute for a
release-specific software-composition analysis.

## Desktop agent calls

[Frames.swift](desktop/native/Frames.swift) adapts OCR, image comparison and frame
buffering from [OpenSkydive](https://github.com/nafisfaysal/OpenSkydive/blob/e64e3af7d1edcf76b59e4327fc7793f3ece6d37a/Sources/OpenSkydive/Screen.swift)
by Nafis Faysal. The [MIT license](desktop/native/OpenSkydive-LICENSE.txt)
ships with the desktop client.
