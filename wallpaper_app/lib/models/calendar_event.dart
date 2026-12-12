class CalendarEvent {
  const CalendarEvent({
    required this.id,
    required this.title,
    required this.date,
    required this.time,
    required this.color,
  });

  factory CalendarEvent.fromJson(Map<String, dynamic> json) {
    final id = json['id'];
    final title = json['title'];
    final date = json['date'];
    final time = json['time'];
    final color = json['color'];

    if (id is! String ||
        title is! String ||
        title.isEmpty ||
        date is! String ||
        !_datePattern.hasMatch(date) ||
        time is! String ||
        !_timePattern.hasMatch(time) ||
        color is! String ||
        !_colors.contains(color)) {
      throw const FormatException('Calendar event has invalid fields.');
    }

    final parsedDate = DateTime.tryParse(date);
    if (parsedDate == null || _dateKey(parsedDate) != date) {
      throw const FormatException('Calendar event has an invalid date.');
    }

    return CalendarEvent(
      id: id,
      title: title,
      date: date,
      time: time,
      color: color,
    );
  }

  static final _datePattern = RegExp(r'^\d{4}-\d{2}-\d{2}$');
  static final _timePattern = RegExp(r'^(?:[01]\d|2[0-3]):[0-5]\d$');
  static const _colors = {'green', 'lilac', 'peach'};

  final String id;
  final String title;
  final String date;
  final String time;
  final String color;

  static String _dateKey(DateTime date) {
    final year = date.year.toString().padLeft(4, '0');
    final month = date.month.toString().padLeft(2, '0');
    final day = date.day.toString().padLeft(2, '0');
    return '$year-$month-$day';
  }
}
