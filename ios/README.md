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

## Native notifications and system actions

APNs registration is explicit: the web Settings control asks the native app for
permission, then sends the device token and stable per-install device ID to the
authenticated Convex mutation. APNs provider credentials stay in Convex env
variables and are never exposed to the app or web renderer.

The iOS app includes only two thin App Shortcuts: Open Command Center and Open
Notifications. Both use the `symdash://` URL policy so routing remains central.

PushKit/CallKit are deliberately not included: calls do not have a native
incoming-invitation or ringing-state contract. Native RealtimeKit is also out
of scope because the app has no authenticated native Convex session bridge.
There is no Share Extension because no secure native authenticated compose or
upload handoff exists yet.
