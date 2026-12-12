import 'package:flutter_test/flutter_test.dart';
import 'package:sunday_companion/models/calendar_event.dart';

void main() {
  test('parses a Sunday calendar event', () {
    final event = CalendarEvent.fromJson({
      'id': 'walk',
      'title': 'A little walk',
      'date': '2026-11-30',
      'time': '09:15',
      'color': 'green',
    });

    expect(event.id, 'walk');
    expect(event.date, '2026-11-30');
  });

  test('rejects invalid date, time, and color values', () {
    expect(
      () => CalendarEvent.fromJson({
        'id': 'walk',
        'title': 'A little walk',
        'date': '2026-02-31',
        'time': '09:15',
        'color': 'green',
      }),
      throwsFormatException,
    );
  });
}
