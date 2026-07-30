# Microsoft Store identity

SYMDash is reserved in Microsoft Partner Center with the following immutable
package identity:

| Manifest field | Value |
| --- | --- |
| `Package/Identity/Name` | `SYMXLabs.SYMDash` |
| `Package/Identity/Publisher` | `CN=835B3A7A-A37B-40F9-A8C0-9AE9C48B77AF` |
| `Package/Properties/PublisherDisplayName` | `SYMX Labs` |
| `Package/Applications/Application/Id` | `SYMDash` |

Partner Center reference values:

| Field | Value |
| --- | --- |
| Package Family Name | `SYMXLabs.SYMDash_gg5y787sy7msw` |
| Store ID | `9NTLCD8WQM56` |
| Store URL | `https://apps.microsoft.com/detail/9NTLCD8WQM56` |
| Store protocol URL | `ms-windows-store://pdp/?productid=9NTLCD8WQM56` |
| MSA app ID | `a808d91a-b298-4fbc-89d4-f21b391fa6d4` |

Build the Store packages on Windows:

```bash
pnpm desktop:dist:win:store
```

The resulting x64 and ARM64 `.appx` files are for Partner Center submission.
Their generated `AppxManifest.xml` must match the identity table above.
Microsoft signs accepted AppX packages after Store certification. Direct
distribution of the AppX files outside the Store requires a trusted signing
certificate. On macOS, electron-builder requires a configured Windows virtual
machine to access Microsoft's AppX packaging tools.

## Store listing assets

Use `desktop/store-assets/symdash-store-screenshot-windows.png` for the
Windows desktop listing. Microsoft Store certification requires screenshots
for a Windows package to show Windows UI; screenshots with macOS window
controls are rejected as inaccurate representation.

Before resubmitting a release, verify that Partner Center recognizes both the
x64 and ARM64 packages at the new version and reports each package as
validated.
