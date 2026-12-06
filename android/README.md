# Android app

A thin native shell (Kotlin, no libraries) around the web app, for phones where the browser is blocked. It is installed directly as an APK, not through the Play Store.

## What it does
- Opens the planner's site in a WebView and the Cognito sign-in page when needed. Every other address is refused ("Esta app solo abre tu agenda"), so it cannot be used as a browser. The YouTube player works because it is a frame inside the page.
- Adds `StudyPlannerApp/<version>` to the user agent. The web app then sends `x-sp-client: app`, and the parent's **Funciones** tab can switch features off for the app only (see `docs/specs/family.md`).
- Camera: "take photo" buttons open the camera directly; "choose" buttons open a picker that also offers the camera. Photos are kept in the app's private cache (deleted after a day), not in the gallery. The app asks for no camera or storage permission: the system camera app takes the picture.
- Back button goes back inside the planner, never back into the sign-in page. A retry screen appears when there is no connection.
- Android 8.0 (API 26) or newer.

## Build
1. Copy `local.properties.example` to `local.properties` (gitignored) and fill in the site URL, the Cognito domain and, for a signed build, the path to a keystore `.properties` file kept **outside the repo**.
2. Build with the JDK bundled with Android Studio:
   ```powershell
   $env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
   .\gradlew.bat assembleRelease
   ```
   The APK is `app/build/outputs/apk/release/app-release.apk`.

Create a signing key once (keep it and its password safe: updates must be signed with the same key):
```powershell
keytool -genkeypair -keystore release.jks -storetype PKCS12 -alias planner -keyalg RSA -keysize 4096 -validity 36500
```
and a `keystore.properties` next to it with `storeFile`, `storePassword`, `keyAlias`, `keyPassword`.

## Install
- Copy the APK to the phone (USB, Drive, email) and open it; allow "Install unknown apps" for the app used to open it. With Family Link, the parent may need to allow it.
- Or with USB debugging: `adb install -r app-release.apk`.
- Updates: raise `versionCode`/`versionName` in `app/build.gradle.kts`, rebuild, install over the old one. Most changes need no app update, because the app loads the web app live.

## Sign-in
No Cognito change is needed: the WebView runs the same sign-in flow as the browser, with the same redirect address. Only email and password sign-in works in a WebView (Google blocks its sign-in inside WebViews; the planner does not use it).
