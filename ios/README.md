# SYMDash for iOS

SYMDash is a native SwiftUI application that securely hosts the production
SYMDash experience at `https://symdash.com`. The native layer provides
universal links, system Google authentication, camera and microphone prompts,
native sharing, navigation gestures, and resilient loading/offline states.

## Generate and run

```sh
xcodegen generate --spec ios/project.yml
open ios/SYMDash.xcodeproj
```

The project uses automatic signing with the SYMX Labs Apple team
`3VZKJ253J2` and bundle identifier `com.symxlabs.symdash`.

## Release

Build numbers live in `ios/project.yml`. Increment
`CURRENT_PROJECT_VERSION`, regenerate the project, run the tests, archive the
`SYMDash` scheme for a generic iOS device, and export with
`ios/UploadOptions.plist`.

The public `/.well-known/apple-app-site-association` file must remain deployed
on `symdash.com` for universal links and shared web credentials.
