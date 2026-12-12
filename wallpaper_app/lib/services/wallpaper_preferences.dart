import 'package:shared_preferences/shared_preferences.dart';

enum CalendarWallpaperTarget { home, lock, both }

class WallpaperSettings {
  const WallpaperSettings({
    required this.automaticUpdates,
    required this.showEventTitles,
    required this.target,
    required this.lastUpdated,
    required this.lastError,
  });

  final bool automaticUpdates;
  final bool showEventTitles;
  final CalendarWallpaperTarget target;
  final DateTime? lastUpdated;
  final String? lastError;
}

abstract interface class WallpaperPreferencesService {
  Future<WallpaperSettings> load();
  Future<void> setAutomaticUpdates(bool enabled);
  Future<void> setShowEventTitles(bool enabled);
  Future<void> setTarget(CalendarWallpaperTarget target);
  Future<void> recordSuccess(DateTime timestamp);
  Future<void> recordFailure(Object error);
}

class WallpaperPreferences implements WallpaperPreferencesService {
  WallpaperPreferences({SharedPreferencesAsync? store})
      : _store = store ?? SharedPreferencesAsync();

  static const _automaticUpdatesKey = 'wallpaper.automaticUpdates';
  static const _showEventTitlesKey = 'wallpaper.showEventTitles';
  static const _targetKey = 'wallpaper.target';
  static const _lastUpdatedKey = 'wallpaper.lastUpdated';
  static const _lastErrorKey = 'wallpaper.lastError';

  final SharedPreferencesAsync _store;

  @override
  Future<WallpaperSettings> load() async {
    final targetName = await _store.getString(_targetKey);
    final target = CalendarWallpaperTarget.values.firstWhere(
      (value) => value.name == targetName,
      orElse: () => CalendarWallpaperTarget.home,
    );
    final updatedAt = await _store.getString(_lastUpdatedKey);

    return WallpaperSettings(
      automaticUpdates: await _store.getBool(_automaticUpdatesKey) ?? false,
      showEventTitles: await _store.getBool(_showEventTitlesKey) ?? false,
      target: target,
      lastUpdated: updatedAt == null ? null : DateTime.tryParse(updatedAt),
      lastError: await _store.getString(_lastErrorKey),
    );
  }

  @override
  Future<void> setAutomaticUpdates(bool enabled) =>
      _store.setBool(_automaticUpdatesKey, enabled);

  @override
  Future<void> setShowEventTitles(bool enabled) =>
      _store.setBool(_showEventTitlesKey, enabled);

  @override
  Future<void> setTarget(CalendarWallpaperTarget target) =>
      _store.setString(_targetKey, target.name);

  @override
  Future<void> recordSuccess(DateTime timestamp) async {
    await _store.setString(_lastUpdatedKey, timestamp.toIso8601String());
    await _store.remove(_lastErrorKey);
  }

  @override
  Future<void> recordFailure(Object error) =>
      _store.setString(_lastErrorKey, error.toString());
}
