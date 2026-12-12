class AppConfig {
  const AppConfig({
    required this.firebaseApiKey,
    required this.firebaseAuthDomain,
    required this.googleWebClientId,
    required this.googleDesktopClientId,
    required this.calendarApiUrl,
  });

  factory AppConfig.fromEnvironment() {
    return const AppConfig(
      firebaseApiKey: String.fromEnvironment('SUNDAY_FIREBASE_API_KEY'),
      firebaseAuthDomain: String.fromEnvironment(
        'SUNDAY_FIREBASE_AUTH_DOMAIN',
        defaultValue: 'calender-102d7.firebaseapp.com',
      ),
      googleWebClientId: String.fromEnvironment('SUNDAY_GOOGLE_WEB_CLIENT_ID'),
      googleDesktopClientId:
          String.fromEnvironment('SUNDAY_GOOGLE_DESKTOP_CLIENT_ID'),
      calendarApiUrl: String.fromEnvironment(
        'SUNDAY_CALENDAR_API_URL',
        defaultValue:
            'https://us-central1-calender-102d7.cloudfunctions.net/getCalendarEvents',
      ),
    );
  }

  final String firebaseApiKey;
  final String firebaseAuthDomain;
  final String googleWebClientId;
  final String googleDesktopClientId;
  final String calendarApiUrl;
}
