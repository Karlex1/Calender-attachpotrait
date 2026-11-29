# Sunday

A calm, responsive calendar for making a little room for what matters. Serve
the folder over HTTP to use it (for example, `python3 -m http.server 8000`),
then open `http://localhost:8000`. Firebase is optional; without configuration,
events and backgrounds stay in the current browser.

## What it does

- Browse months with a page-turn animation and jump back to today.
- Add events and keep them in this browser, or sync them through Firebase.
- Upload a personal calendar background image (up to 5 MB).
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
2. In Firebase Authentication, enable **Google** as a sign-in provider and add
   the site hostname (for local testing, `localhost`) to **Authorized domains**.
3. Create a Firestore database and publish the contents of
   [`firestore.rules`](./firestore.rules) in Firestore's Rules tab.
4. (Optional) Enable Firebase Storage, add its bucket name as `storageBucket`
   in `firebase-config.js`, and publish [`storage.rules`](./storage.rules).
   Without a Storage bucket, backgrounds are saved only in the current browser.
5. Serve the app from an authorized HTTP(S) hostname. The Firebase SDK is loaded
   from Google's CDN only when a complete config is present.

On first Google sign-in, existing browser events are copied to that account if
its Firestore collection is empty. Signed-in events are stored under the user's
Firebase UID; signing out returns to the local browser calendar.

This enables Google sign-in and Sunday data sync, **not Google Calendar API
sync**. Reading or writing a user's Google Calendar is a separate permission
and integration: enable the Google Calendar API, request its OAuth scope only
when that feature is implemented, and complete Google's consent-screen setup.
