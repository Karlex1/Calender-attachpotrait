import 'dart:convert';

import 'package:http/http.dart' as http;

import '../models/calendar_event.dart';

abstract interface class CalendarEventsService {
  Future<List<CalendarEvent>> fetchEvents(String firebaseIdToken);
}

class CalendarApiException implements Exception {
  const CalendarApiException(this.message);

  final String message;

  @override
  String toString() => message;
}

class CalendarApi implements CalendarEventsService {
  CalendarApi({
    required String endpoint,
    http.Client? client,
  })  : _endpoint = Uri.parse(endpoint),
        _client = client ?? http.Client();

  final Uri _endpoint;
  final http.Client _client;

  @override
  Future<List<CalendarEvent>> fetchEvents(String firebaseIdToken) async {
    final response = await _client
        .get(
          _endpoint,
          headers: {'Authorization': 'Bearer $firebaseIdToken'},
        )
        .timeout(const Duration(seconds: 20));

    if (response.statusCode == 401) {
      throw const CalendarApiException(
        'Your sign-in expired. Sign in again to sync the calendar.',
      );
    }
    if (response.statusCode != 200) {
      throw CalendarApiException(
        'Calendar sync failed (${response.statusCode}). Try again later.',
      );
    }

    final payload = jsonDecode(response.body);
    if (payload is! Map<String, dynamic> || payload['events'] is! List) {
      throw const CalendarApiException('Calendar service returned invalid data.');
    }

    try {
      return (payload['events'] as List)
          .map((event) {
            if (event is! Map<String, dynamic>) {
              throw const FormatException('Event is not an object.');
            }
            return CalendarEvent.fromJson(event);
          })
          .toList()
        ..sort(
          (left, right) =>
              '${left.date}T${left.time}'.compareTo('${right.date}T${right.time}'),
        );
    } on FormatException {
      throw const CalendarApiException(
        'Calendar service returned an invalid event.',
      );
    }
  }
}
