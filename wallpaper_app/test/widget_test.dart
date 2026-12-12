import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sunday_companion/models/calendar_event.dart';
import 'package:sunday_companion/main.dart';
import 'package:sunday_companion/services/auth_service.dart';
import 'package:sunday_companion/services/calendar_api.dart';
import 'package:sunday_companion/services/wallpaper_preferences.dart';
import 'package:sunday_companion/services/wallpaper_scheduler.dart';
import 'package:sunday_companion/services/wallpaper_updater.dart';

void main() {
  testWidgets('sign-in loads the calendar events', (tester) async {
    final authService = _FakeAuthService();
    final eventsService = _FakeCalendarEventsService();
    await tester.pumpWidget(
      SundayCompanionApp(
        authService: authService,
        eventsService: eventsService,
        wallpaperPreferences: _FakeWallpaperPreferences(),
        wallpaperScheduler: _FakeWallpaperScheduler(),
        wallpaperUpdater: _FakeWallpaperUpdater(eventsService),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('sunday.'), findsOneWidget);
    expect(find.text('A calmer calendar for your wallpaper.'), findsOneWidget);
    expect(find.byTooltip('Previous month'), findsOneWidget);
    expect(find.byTooltip('Next month'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('Sign in to load your synced events.'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('Sign in to load your synced events.'), findsOneWidget);

    await tester.tap(find.text('Sign in with Google'));
    await tester.pumpAndSettle();

    expect(authService.signedIn, isTrue);
    expect(find.text('A little walk'), findsOneWidget);
  });
}

class _FakeWallpaperPreferences implements WallpaperPreferencesService {
  WallpaperSettings settings = const WallpaperSettings(
    automaticUpdates: false,
    showEventTitles: false,
    target: CalendarWallpaperTarget.home,
    lastUpdated: null,
    lastError: null,
  );

  @override
  Future<WallpaperSettings> load() async => settings;

  @override
  Future<void> recordFailure(Object error) async {}

  @override
  Future<void> recordSuccess(DateTime timestamp) async {}

  @override
  Future<void> setAutomaticUpdates(bool enabled) async {
    settings = WallpaperSettings(
      automaticUpdates: enabled,
      showEventTitles: settings.showEventTitles,
      target: settings.target,
      lastUpdated: settings.lastUpdated,
      lastError: settings.lastError,
    );
  }

  @override
  Future<void> setShowEventTitles(bool enabled) async {}

  @override
  Future<void> setTarget(CalendarWallpaperTarget target) async {}
}

class _FakeWallpaperScheduler implements WallpaperScheduleService {
  @override
  Future<void> initialize() async {}

  @override
  Future<void> setEnabled(bool enabled) async {}
}

class _FakeWallpaperUpdater implements WallpaperRefreshService {
  _FakeWallpaperUpdater(this.eventsService);

  final CalendarEventsService eventsService;

  @override
  Future<List<CalendarEvent>> refresh() async =>
      eventsService.fetchEvents('test-firebase-id-token');
}

class _FakeAuthService implements CalendarAuthService {
  bool signedIn = false;

  @override
  Future<String?> getFirebaseIdToken() async =>
      signedIn ? 'test-firebase-id-token' : null;

  @override
  Future<void> signInWithGoogle() async {
    signedIn = true;
  }

  @override
  Future<void> signOut() async {
    signedIn = false;
  }
}

class _FakeCalendarEventsService implements CalendarEventsService {
  @override
  Future<List<CalendarEvent>> fetchEvents(String firebaseIdToken) async {
    expect(firebaseIdToken, 'test-firebase-id-token');
    return [
      CalendarEvent(
        id: 'walk',
        title: 'A little walk',
        date: DateTime.now().toIso8601String().substring(0, 10),
        time: '09:00',
        color: 'green',
      ),
    ];
  }
}
