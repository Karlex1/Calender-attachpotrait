import 'dart:ffi';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:ffi/ffi.dart';
import 'package:path_provider/path_provider.dart';
import 'package:wallpaper/wallpaper.dart' as android_wallpaper;

import '../models/calendar_event.dart';
import 'auth_service.dart';
import 'calendar_api.dart';
import 'wallpaper_preferences.dart';
import 'wallpaper_renderer.dart';

abstract interface class WallpaperRefreshService {
  Future<List<CalendarEvent>> refresh();
}

class WallpaperUpdateException implements Exception {
  const WallpaperUpdateException(this.message);

  final String message;

  @override
  String toString() => message;
}

class WallpaperUpdater implements WallpaperRefreshService {
  WallpaperUpdater({
    required CalendarAuthService authService,
    required CalendarEventsService eventsService,
    required WallpaperPreferencesService preferences,
    CalendarWallpaperRenderer? renderer,
  })  : _authService = authService,
        _eventsService = eventsService,
        _preferences = preferences,
        _renderer = renderer ?? CalendarWallpaperRenderer();

  final CalendarAuthService _authService;
  final CalendarEventsService _eventsService;
  final WallpaperPreferencesService _preferences;
  final CalendarWallpaperRenderer _renderer;

  @override
  Future<List<CalendarEvent>> refresh() async {
    final idToken = await _authService.getFirebaseIdToken();
    if (idToken == null) {
      throw const WallpaperUpdateException(
        'Sign in before updating the calendar wallpaper.',
      );
    }

    final events = await _eventsService.fetchEvents(idToken);
    final settings = await _preferences.load();
    final size = await _wallpaperSize();
    final image = await _renderer.render(
      events: events,
      month: DateTime.now(),
      size: size,
      showEventTitles: settings.showEventTitles,
    );
    final directory = await getApplicationSupportDirectory();
    final imageFile = File(
      '${directory.path}${Platform.pathSeparator}sunday-calendar-wallpaper.png',
    );
    await imageFile.writeAsBytes(image, flush: true);

    if (Platform.isAndroid) {
      await android_wallpaper.Wallpaper.setFromBytes(
        image,
        target: _androidTarget(settings.target),
        imageName: 'sunday-calendar-wallpaper',
        fileExtension: android_wallpaper.ImageFormat.png,
        width: size.width,
        height: size.height,
        options: android_wallpaper.RequestSizeOptions.resizeFit,
        location: android_wallpaper.DownloadLocation.applicationDirectory,
      );
    } else if (Platform.isWindows) {
      _setWindowsWallpaper(imageFile.path);
    } else {
      throw const WallpaperUpdateException(
        'Wallpaper updates are supported on Android and Windows.',
      );
    }

    await _preferences.recordSuccess(DateTime.now());
    return events;
  }

  Future<ui.Size> _wallpaperSize() async {
    if (Platform.isAndroid) {
      final size = await android_wallpaper.Wallpaper.recommendedWallpaperSize();
      if (size.width > 0 && size.height > 0) {
        return ui.Size(size.width.toDouble(), size.height.toDouble());
      }
      throw const WallpaperUpdateException(
        'Android could not determine the recommended wallpaper size.',
      );
    }

    if (Platform.isWindows) {
      final user32 = DynamicLibrary.open('user32.dll');
      final getSystemMetrics = user32.lookupFunction<
          Int32 Function(Int32),
          int Function(int)>('GetSystemMetrics');
      const screenWidth = 0;
      const screenHeight = 1;
      final width = getSystemMetrics(screenWidth);
      final height = getSystemMetrics(screenHeight);
      if (width > 0 && height > 0) {
        return ui.Size(width.toDouble(), height.toDouble());
      }
      throw const WallpaperUpdateException(
        'Windows could not determine the display size.',
      );
    }

    throw const WallpaperUpdateException(
      'Wallpaper updates are supported on Android and Windows.',
    );
  }

  android_wallpaper.WallpaperTarget _androidTarget(
    CalendarWallpaperTarget target,
  ) =>
      switch (target) {
        CalendarWallpaperTarget.home => android_wallpaper.WallpaperTarget.home,
        CalendarWallpaperTarget.lock => android_wallpaper.WallpaperTarget.lock,
        CalendarWallpaperTarget.both => android_wallpaper.WallpaperTarget.both,
      };

  void _setWindowsWallpaper(String imagePath) {
    final user32 = DynamicLibrary.open('user32.dll');
    final setParameters = user32.lookupFunction<
        Int32 Function(Uint32, Uint32, Pointer<Void>, Uint32),
        int Function(int, int, Pointer<Void>, int)>('SystemParametersInfoW');
    final nativePath = imagePath.toNativeUtf16();
    try {
      const setDesktopWallpaper = 0x0014;
      const updateProfile = 0x0001;
      const notifyChange = 0x0002;
      final succeeded = setParameters(
        setDesktopWallpaper,
        0,
        nativePath.cast<Void>(),
        updateProfile | notifyChange,
      );
      if (succeeded == 0) {
        throw const WallpaperUpdateException(
          'Windows could not apply the generated wallpaper.',
        );
      }
    } finally {
      malloc.free(nativePath);
    }
  }
}
