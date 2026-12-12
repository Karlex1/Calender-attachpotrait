import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter_test/flutter_test.dart';
import 'package:sunday_companion/models/calendar_event.dart';
import 'package:sunday_companion/services/wallpaper_renderer.dart';

void main() {
  test('renders a PNG wallpaper at the requested dimensions', () async {
    final png = await CalendarWallpaperRenderer().render(
      events: const [],
      month: DateTime(2026, 6),
      size: const ui.Size(480, 800),
      showEventTitles: false,
    );

    expect(png, isA<Uint8List>());
    expect(png.take(8).toList(), [137, 80, 78, 71, 13, 10, 26, 10]);
    final codec = await ui.instantiateImageCodec(png);
    final frame = await codec.getNextFrame();
    expect(frame.image.width, 480);
    expect(frame.image.height, 800);
    frame.image.dispose();
    codec.dispose();
  });

  test('event titles are excluded unless explicitly enabled', () async {
    final event = CalendarEvent(
      id: 'private-event',
      title: 'Private appointment',
      date: '2026-06-15',
      time: '09:00',
      color: 'green',
    );
    final renderer = CalendarWallpaperRenderer();
    final hiddenTitles = await renderer.render(
      events: [event],
      month: DateTime(2026, 6),
      size: const ui.Size(480, 800),
      showEventTitles: false,
    );
    final visibleTitles = await renderer.render(
      events: [event],
      month: DateTime(2026, 6),
      size: const ui.Size(480, 800),
      showEventTitles: true,
    );

    expect(visibleTitles, isNot(equals(hiddenTitles)));
  });
}
