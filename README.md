# Sunday

A calm, responsive calendar for making a little room for what matters. Serve
the folder over HTTP to use it (for example, `python3 -m http.server 8000`),
then open `http://localhost:8000`. Firebase is optional; without configuration,
events and backgrounds stay in the current browser.

## What it does

- Browse months with a page-turn animation and jump back to today. Turn on
  app sounds for a soft page-turn effect and a gentle focus-timer chime.
- Choose whether the calendar shows Sunday events from Firebase or read-only
  events from the signed-in user's primary Google Calendar.
- Add Sunday events and sync them through Firebase.
- Upload a personal calendar background image (up to 5 MB).
- Open account settings from the profile avatar to choose a light or dark theme
  and set a public Google Drive image for each month.
- Sign in with Google through Firebase Authentication and store events in
  Firestore. Background images stay in this browser unless Firebase Storage is
  enabled.
- Start a 15-, 25-, or 45-minute focus timer over the calendar, with an
  optional gentle chime.

## Firebase setup

1. The web app config from project `calender-102d7` is in
   `firebase-config.js`. If you use another project, replace it with that
   project's Web app config. Firebase web config is public client configuration;
   access control must come from the rules below, not from hiding these values.
2. In Firebase Authentication, click **Get started** if prompted to initialize
   Authentication. Under **Sign-in method**, enable **Google** and set a support
   email. In **Settings → Authorized domains**, add the site hostname without a
   scheme or port (for `http://localhost:8000`, add `localhost`). With VS Code
   port forwarding, add the hostname shown in the browser's address bar.
3. Create a Firestore database and deploy
   [`firestore.rules`](./firestore.rules) with
   `firebase deploy --only firestore:rules`, or publish the rules manually in
   Firestore's Rules tab.
4. (Optional) Enable Firebase Storage, add its bucket name as `storageBucket`
   in `firebase-config.js`, and publish [`storage.rules`](./storage.rules).
   Without a Storage bucket, backgrounds are saved only in the current browser.
5. Serve the app from an authorized HTTP(S) hostname. The Firebase SDK is loaded
   from Google's CDN only when a complete config is present.

On first Google sign-in, existing browser events are copied to that account if
its Firestore collection is empty. Signed-in events are stored under the user's
Firebase UID; signing out returns to the local browser calendar.

## Google Calendar events

The Google Calendar source is read-only and uses the primary calendar. Select
it in account settings to request the
`https://www.googleapis.com/auth/calendar.events.readonly` scope; the access
token stays in memory and is not stored. Enable the Google Calendar API for the
Firebase project and configure the Google OAuth consent screen for this scope.
If the app is in testing mode, add each test account to the consent screen's
test users. Reconnect from account settings after a page reload or when access
expires.

Month images accept Google Drive sharing links only when the image is shared
with **Anyone with the link**. The app converts the link to an image URL and
stores the month-to-image preference in the current browser; it does not browse
private Drive files or request Drive access. Theme and calendar-source
preferences are also stored per account in this browser; these preferences are
not synced across devices.

## Automatic wallpaper companions

The Android and Windows companion apps use Flutter for a shared UI. Android
uses the native Google Sign-In plugin; Windows uses Google OAuth in the system
browser with PKCE. Both exchange the Google ID token with Firebase
Authentication's REST API, then use the Node.js Cloud Function API for event
data. This avoids depending on Firebase's beta Windows Flutter plugins.

The `getCalendarEvents` API accepts a Firebase ID token in the
`Authorization: Bearer <token>` header and returns only the signed-in user's
valid events. It uses the Firebase Admin SDK on the server; never put service
account credentials in either companion app. The companion stores only the
Firebase refresh token in platform secure storage and obtains a fresh ID token
for API calls.

The companion can render the current month as a PNG and apply it as the Android
home screen, lock screen, or both, or as the Windows desktop wallpaper. Event
titles are hidden by default. Android schedules a best-effort refresh every six
hours with WorkManager; Windows registers hourly and at-logon tasks for the
current user. Android may defer background work to conserve battery. The manual
“Set wallpaper now” action is also available.

To install dependencies and run the API tests from the repository root, use
`npm --prefix functions install` and `npm --prefix functions test`. To deploy
it, configure the Firebase CLI for this project, then run
`firebase deploy --only functions`.

The Flutter app is in [`wallpaper_app/`](./wallpaper_app). With Flutter
installed, run
`flutter create --platforms=android,windows --org com.sunday --project-name sunday_companion .`
from that directory to generate the native runner projects. This sets the
Android application ID to `com.sunday.sunday_companion`. Then run
`flutter pub get` and `flutter test`.

Before sign-in will work:

1. Enable Google in Firebase Authentication.
2. Register an Android OAuth client for `com.sunday.sunday_companion` and its
   signing certificate SHA-1. Set the associated web OAuth client ID as
   `SUNDAY_GOOGLE_WEB_CLIENT_ID`.
3. Create a Google OAuth desktop client and set its public client ID as
   `SUNDAY_GOOGLE_DESKTOP_CLIENT_ID`.
4. Pass the Firebase web API key with `SUNDAY_FIREBASE_API_KEY`. The auth
   domain defaults to this project's `calender-102d7.firebaseapp.com`; override
   it with `SUNDAY_FIREBASE_AUTH_DOMAIN` if using another Firebase project.
5. Deploy the function and set `SUNDAY_CALENDAR_API_URL` if the deployed URL
   differs from the default project URL.

These are public app/client identifiers, not service-account credentials.
The Flutter source includes Firebase sign-in, calendar loading, calendar image
rendering, wallpaper settings, manual wallpaper application, and scheduled
refresh. Native runners still need to be generated and verified on Android and
Windows build hosts. For Windows, keep the application at its installed path
after enabling automatic updates; the scheduled tasks launch that executable.

Pass the values at run time, not as source-code literals. For example, from
`wallpaper_app/`, run
`flutter run -d windows --dart-define=SUNDAY_FIREBASE_API_KEY=<web-api-key> --dart-define=SUNDAY_GOOGLE_DESKTOP_CLIENT_ID=<desktop-client-id>`.
For Android, also pass `SUNDAY_GOOGLE_WEB_CLIENT_ID` and run on a device with
the matching Android OAuth package ID and SHA-1 registered.
