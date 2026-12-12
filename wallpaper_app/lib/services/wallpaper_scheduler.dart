import 'dart:io';

import 'package:workmanager/workmanager.dart';

import 'wallpaper_preferences.dart';
import 'wallpaper_worker.dart';

abstract interface class WallpaperScheduleService {
  Future<void> initialize();
  Future<void> setEnabled(bool enabled);
}

class WallpaperScheduler implements WallpaperScheduleService {
  WallpaperScheduler({required WallpaperPreferencesService preferences})
      : _preferences = preferences;

  static const _androidTaskId = 'sunday-calendar-wallpaper-refresh';
  static const _androidTaskName = 'refreshCalendarWallpaper';
  static const _windowsHourlyTask = 'SundayCalendarWallpaperHourly';
  static const _windowsLogonTask = 'SundayCalendarWallpaperOnLogon';
  static const _backgroundArgument = '--wallpaper-background';

  final WallpaperPreferencesService _preferences;

  @override
  Future<void> initialize() async {
    if (Platform.isAndroid) {
      await Workmanager().initialize(wallpaperBackgroundCallbackDispatcher);
    }

    final settings = await _preferences.load();
    if (settings.automaticUpdates) {
      await _registerPlatformTasks();
    }
  }

  @override
  Future<void> setEnabled(bool enabled) async {
    if (enabled) {
      await _registerPlatformTasks();
      await _preferences.setAutomaticUpdates(true);
      return;
    }

    await _preferences.setAutomaticUpdates(false);
    if (Platform.isAndroid) {
      await Workmanager().cancelByUniqueName(_androidTaskId);
    } else if (Platform.isWindows) {
      await _deleteWindowsTask(_windowsHourlyTask);
      await _deleteWindowsTask(_windowsLogonTask);
    }
  }

  Future<void> _registerPlatformTasks() async {
    if (Platform.isAndroid) {
      await Workmanager().registerPeriodicTask(
        _androidTaskId,
        _androidTaskName,
        frequency: const Duration(hours: 6),
        constraints: Constraints(networkType: NetworkType.connected),
      );
      return;
    }

    if (Platform.isWindows) {
      await _createWindowsTask(_windowsHourlyTask, 'HOURLY');
      await _createWindowsTask(_windowsLogonTask, 'ONLOGON');
      return;
    }

    throw UnsupportedError(
      'Automatic wallpaper updates are supported on Android and Windows.',
    );
  }

  Future<void> _createWindowsTask(String name, String schedule) async {
    final action =
        '"${Platform.resolvedExecutable}" $_backgroundArgument';
    final result = await Process.run('schtasks.exe', [
      '/Create',
      '/SC',
      schedule,
      if (schedule == 'HOURLY') ...['/MO', '1'],
      '/TN',
      name,
      '/TR',
      action,
      '/IT',
      '/F',
    ]);
    if (result.exitCode != 0) {
      throw StateError(
        'Could not register the Windows wallpaper task: '
        '${result.stderr.toString().trim()}',
      );
    }
  }

  Future<void> _deleteWindowsTask(String name) async {
    final query = await Process.run('schtasks.exe', ['/Query', '/TN', name]);
    if (query.exitCode != 0) {
      throw StateError(
        'Could not inspect the Windows wallpaper task: '
        '${query.stderr.toString().trim()}',
      );
    }

    final result = await Process.run(
      'schtasks.exe',
      ['/Delete', '/TN', name, '/F'],
    );
    if (result.exitCode != 0) {
      throw StateError(
        'Could not remove the Windows wallpaper task: '
        '${result.stderr.toString().trim()}',
      );
    }
  }
}
