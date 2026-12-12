import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:workmanager/workmanager.dart';

import '../config/app_config.dart';
import 'auth_service.dart';
import 'calendar_api.dart';
import 'wallpaper_preferences.dart';
import 'wallpaper_updater.dart';

@pragma('vm:entry-point')
void wallpaperBackgroundCallbackDispatcher() {
  Workmanager().executeTask((task, inputData) async {
    WidgetsFlutterBinding.ensureInitialized();
    final preferences = WallpaperPreferences();
    try {
      if (!(await preferences.load()).automaticUpdates) return true;

      final config = AppConfig.fromEnvironment();
      final updater = WallpaperUpdater(
        authService: FirebaseGoogleAuth(config: config),
        eventsService: CalendarApi(endpoint: config.calendarApiUrl),
        preferences: preferences,
      );
      await updater.refresh();
      return true;
    } catch (error, stackTrace) {
      await preferences.recordFailure(error);
      debugPrint('Automatic wallpaper refresh failed: $error');
      debugPrintStack(stackTrace: stackTrace);
      return false;
    }
  });
}
