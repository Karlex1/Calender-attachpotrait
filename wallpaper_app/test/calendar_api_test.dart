import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sunday_companion/services/calendar_api.dart';

void main() {
  test('sends the Firebase token and parses calendar events', () async {
    final client = MockClient((request) async {
      expect(request.headers['Authorization'], 'Bearer firebase-id-token');
      return http.Response(
        jsonEncode({
          'events': [
            {
              'id': 'walk',
              'title': 'A little walk',
              'date': '2026-11-30',
              'time': '09:15',
              'color': 'green',
            },
          ],
        }),
        200,
      );
    });

    final api = CalendarApi(
      endpoint: 'https://calendar.example.test/getCalendarEvents',
      client: client,
    );
    final events = await api.fetchEvents('firebase-id-token');

    expect(events, hasLength(1));
    expect(events.single.title, 'A little walk');
  });

  test('reports unauthenticated API responses clearly', () async {
    final api = CalendarApi(
      endpoint: 'https://calendar.example.test/getCalendarEvents',
      client: MockClient(
        (_) async => http.Response('{"error":"unauthorized"}', 401),
      ),
    );

    await expectLater(
      api.fetchEvents('expired-token'),
      throwsA(
        isA<CalendarApiException>().having(
          (error) => error.message,
          'message',
          contains('sign-in expired'),
        ),
      ),
    );
  });
}
