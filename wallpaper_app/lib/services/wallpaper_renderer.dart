import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/painting.dart';

import '../models/calendar_event.dart';

class CalendarWallpaperRenderer {
  Future<Uint8List> render({
    required List<CalendarEvent> events,
    required DateTime month,
    required ui.Size size,
    required bool showEventTitles,
  }) async {
    final width = size.width;
    final height = size.height;
    if (width <= 0 || height <= 0) {
      throw ArgumentError.value(size, 'size', 'Must have positive dimensions.');
    }

    final recorder = ui.PictureRecorder();
    final canvas = ui.Canvas(recorder);
    final bounds = ui.Rect.fromLTWH(0, 0, width, height);
    canvas.drawRect(bounds, ui.Paint()..color = const ui.Color(0xFFF5F3EE));

    final margin = width * 0.075;
    final contentWidth = width - margin * 2;
    _drawText(
      canvas,
      _monthName(month.month),
      ui.Offset(margin, height * 0.075),
      maxWidth: contentWidth,
      fontSize: width * 0.075,
      color: const ui.Color(0xFF29332C),
      fontWeight: ui.FontWeight.w700,
    );
    _drawText(
      canvas,
      '${month.year}  ·  A FRESH PAGE',
      ui.Offset(margin, height * 0.155),
      maxWidth: contentWidth,
      fontSize: width * 0.025,
      color: const ui.Color(0xFF728D79),
      letterSpacing: 1.2,
    );

    final paperTop = height * 0.215;
    final paperBottom = height * 0.86;
    final paper = ui.Rect.fromLTWH(
      margin * 0.55,
      paperTop,
      width - margin * 1.1,
      paperBottom - paperTop,
    );
    canvas.drawRRect(
      ui.RRect.fromRectAndRadius(paper, ui.Radius.circular(width * 0.025)),
      ui.Paint()..color = const ui.Color(0xFFFFFEFC),
    );

    const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    final cellWidth = paper.width / 7;
    final weekdayY = paper.top + paper.height * 0.045;
    for (var index = 0; index < weekdays.length; index += 1) {
      _drawText(
        canvas,
        weekdays[index],
        ui.Offset(paper.left + cellWidth * index, weekdayY),
        maxWidth: cellWidth,
        fontSize: width * 0.021,
        color: const ui.Color(0xFF858A84),
        alignment: ui.TextAlign.center,
      );
    }

    final firstOfMonth = DateTime(month.year, month.month, 1);
    final gridStart = firstOfMonth.subtract(
      Duration(days: firstOfMonth.weekday % 7),
    );
    final gridTop = paper.top + paper.height * 0.13;
    final rowHeight = paper.height * 0.13;
    final today = DateTime.now();
    final eventsByDate = <String, List<CalendarEvent>>{};
    for (final event in events) {
      eventsByDate.putIfAbsent(event.date, () => []).add(event);
    }

    for (var index = 0; index < 42; index += 1) {
      final date = gridStart.add(Duration(days: index));
      final row = index ~/ 7;
      final column = index % 7;
      final left = paper.left + cellWidth * column;
      final top = gridTop + rowHeight * row;
      final dateKey = _dateKey(date);
      final dayEvents = eventsByDate[dateKey] ?? const <CalendarEvent>[];
      final dayNumber = ui.Rect.fromLTWH(
        left + cellWidth * 0.34,
        top,
        cellWidth * 0.32,
        rowHeight * 0.32,
      );

      if (_isSameDay(date, today)) {
        canvas.drawCircle(
          dayNumber.center,
          width * 0.024,
          ui.Paint()..color = const ui.Color(0xFFE6EEE7),
        );
      }

      _drawText(
        canvas,
        '${date.day}',
        dayNumber.topLeft,
        maxWidth: dayNumber.width,
        fontSize: width * 0.023,
        color: date.month == month.month
            ? const ui.Color(0xFF343A35)
            : const ui.Color(0xFFB7B9B5),
        fontWeight: _isSameDay(date, today)
            ? ui.FontWeight.w700
            : ui.FontWeight.w400,
        alignment: ui.TextAlign.center,
      );

      if (dayEvents.isNotEmpty) {
        final markerY = top + rowHeight * 0.48;
        canvas.drawCircle(
          ui.Offset(left + cellWidth / 2, markerY),
          width * 0.006,
          ui.Paint()..color = _eventColor(dayEvents.first.color),
        );
        if (showEventTitles) {
          _drawText(
            canvas,
            dayEvents.first.title,
            ui.Offset(left + cellWidth * 0.06, markerY + width * 0.012),
            maxWidth: cellWidth * 0.88,
            fontSize: width * 0.012,
            color: const ui.Color(0xFF5C625D),
            alignment: ui.TextAlign.center,
          );
        }
      }
    }

    _drawText(
      canvas,
      'TAKE IT ONE DAY AT A TIME',
      ui.Offset(paper.left, paper.bottom - paper.height * 0.055),
      maxWidth: paper.width,
      fontSize: width * 0.018,
      color: const ui.Color(0xFF858A84),
      alignment: ui.TextAlign.center,
      letterSpacing: 1,
    );

    final picture = recorder.endRecording();
    final image = await picture.toImage(width.round(), height.round());
    final png = await image.toByteData(format: ui.ImageByteFormat.png);
    image.dispose();
    picture.dispose();
    if (png == null) {
      throw StateError('The calendar wallpaper image could not be encoded.');
    }
    return png.buffer.asUint8List();
  }

  static void _drawText(
    ui.Canvas canvas,
    String text,
    ui.Offset offset, {
    required double maxWidth,
    required double fontSize,
    required ui.Color color,
    ui.FontWeight fontWeight = ui.FontWeight.w400,
    ui.TextAlign alignment = ui.TextAlign.left,
    double letterSpacing = 0,
  }) {
    final painter = TextPainter(
      text: TextSpan(
        text: text,
        style: TextStyle(
          color: color,
          fontSize: fontSize,
          fontWeight: fontWeight,
          letterSpacing: letterSpacing,
        ),
      ),
      textDirection: ui.TextDirection.ltr,
      textAlign: alignment,
      maxLines: 1,
      ellipsis: '…',
    )..layout(maxWidth: maxWidth);
    painter.paint(canvas, offset);
  }

  static ui.Color _eventColor(String color) => switch (color) {
    'lilac' => const ui.Color(0xFF9B83BD),
    'peach' => const ui.Color(0xFFD98F72),
    _ => const ui.Color(0xFF728D79),
  };

  static bool _isSameDay(DateTime left, DateTime right) =>
      left.year == right.year &&
      left.month == right.month &&
      left.day == right.day;

  static String _monthName(int month) => const [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ][month - 1];

  static String _dateKey(DateTime date) {
    final year = date.year.toString().padLeft(4, '0');
    final month = date.month.toString().padLeft(2, '0');
    final day = date.day.toString().padLeft(2, '0');
    return '$year-$month-$day';
  }
}
