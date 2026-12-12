import 'dart:io';

import 'package:flutter/material.dart';

import 'config/app_config.dart';
import 'models/calendar_event.dart';
import 'services/auth_service.dart';
import 'services/calendar_api.dart';
import 'services/wallpaper_preferences.dart';
import 'services/wallpaper_scheduler.dart';
import 'services/wallpaper_updater.dart';

Future<void> main(List<String> args) async {
  WidgetsFlutterBinding.ensureInitialized();
  final config = AppConfig.fromEnvironment();
  final preferences = WallpaperPreferences();
  final authService = FirebaseGoogleAuth(config: config);
  final eventsService = CalendarApi(endpoint: config.calendarApiUrl);
  final wallpaperUpdater = WallpaperUpdater(
    authService: authService,
    eventsService: eventsService,
    preferences: preferences,
  );
  final wallpaperScheduler = WallpaperScheduler(preferences: preferences);

  if (Platform.isWindows && args.contains('--wallpaper-background')) {
    if ((await preferences.load()).automaticUpdates) {
      try {
        await wallpaperUpdater.refresh();
      } catch (error) {
        await preferences.recordFailure(error);
        stderr.writeln('Automatic wallpaper refresh failed: $error');
        exitCode = 1;
      }
    }
    return;
  }

  await wallpaperScheduler.initialize();
  runApp(
    SundayCompanionApp(
      authService: authService,
      eventsService: eventsService,
      wallpaperPreferences: preferences,
      wallpaperScheduler: wallpaperScheduler,
      wallpaperUpdater: wallpaperUpdater,
    ),
  );
}

class SundayCompanionApp extends StatelessWidget {
  const SundayCompanionApp({
    required this.authService,
    required this.eventsService,
    required this.wallpaperPreferences,
    required this.wallpaperScheduler,
    required this.wallpaperUpdater,
    super.key,
  });

  final CalendarAuthService authService;
  final CalendarEventsService eventsService;
  final WallpaperPreferencesService wallpaperPreferences;
  final WallpaperScheduleService wallpaperScheduler;
  final WallpaperRefreshService wallpaperUpdater;

  @override
  Widget build(BuildContext context) {
    const seedColor = Color(0xFF728D79);

    return MaterialApp(
      title: 'Sunday',
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: seedColor),
        scaffoldBackgroundColor: const Color(0xFFF5F3EE),
        useMaterial3: true,
      ),
      home: CalendarHomePage(
        authService: authService,
        eventsService: eventsService,
        wallpaperPreferences: wallpaperPreferences,
        wallpaperScheduler: wallpaperScheduler,
        wallpaperUpdater: wallpaperUpdater,
      ),
    );
  }
}

class CalendarHomePage extends StatefulWidget {
  const CalendarHomePage({
    required this.authService,
    required this.eventsService,
    required this.wallpaperPreferences,
    required this.wallpaperScheduler,
    required this.wallpaperUpdater,
    super.key,
  });

  final CalendarAuthService authService;
  final CalendarEventsService eventsService;
  final WallpaperPreferencesService wallpaperPreferences;
  final WallpaperScheduleService wallpaperScheduler;
  final WallpaperRefreshService wallpaperUpdater;

  @override
  State<CalendarHomePage> createState() => _CalendarHomePageState();
}

class _CalendarHomePageState extends State<CalendarHomePage> {
  DateTime _displayedMonth = DateTime(DateTime.now().year, DateTime.now().month);
  List<CalendarEvent> _events = const [];
  String? _error;
  bool _signedIn = false;
  bool _busy = false;
  WallpaperSettings _wallpaperSettings = const WallpaperSettings(
    automaticUpdates: false,
    showEventTitles: false,
    target: CalendarWallpaperTarget.home,
    lastUpdated: null,
    lastError: null,
  );

  @override
  void initState() {
    super.initState();
    _restoreSession();
  }

  Future<void> _restoreSession() async {
    try {
      final settings = await widget.wallpaperPreferences.load();
      final token = await widget.authService.getFirebaseIdToken();
      if (!mounted) return;
      setState(() => _wallpaperSettings = settings);
      if (token != null) {
        final events = await widget.eventsService.fetchEvents(token);
        if (!mounted) return;
        setState(() {
          _signedIn = true;
          _events = events;
        });
        if (settings.automaticUpdates) {
          await _refreshWallpaper();
        }
      } else if (settings.automaticUpdates) {
        await widget.wallpaperScheduler.setEnabled(false);
        final updatedSettings = await widget.wallpaperPreferences.load();
        if (mounted) setState(() => _wallpaperSettings = updatedSettings);
      }
    } catch (error) {
      if (!mounted) return;
      setState(() => _error = _messageFor(error));
    }
  }

  Future<void> _signIn() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.authService.signInWithGoogle();
      final token = await widget.authService.getFirebaseIdToken();
      if (token == null) {
        throw const CalendarAuthException(
          'Sign-in completed without a Firebase session.',
        );
      }
      final events = await widget.eventsService.fetchEvents(token);
      if (!mounted) return;
      setState(() {
        _signedIn = true;
        _events = events;
      });
      if (_wallpaperSettings.automaticUpdates) {
        await _refreshWallpaper();
      }
    } catch (error) {
      if (!mounted) return;
      setState(() => _error = _messageFor(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _signOut() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      if (_wallpaperSettings.automaticUpdates) {
        await widget.wallpaperScheduler.setEnabled(false);
      }
      await widget.authService.signOut();
      final settings = await widget.wallpaperPreferences.load();
      if (!mounted) return;
      setState(() {
        _signedIn = false;
        _events = const [];
        _wallpaperSettings = settings;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() => _error = _messageFor(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _refreshEvents() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final token = await widget.authService.getFirebaseIdToken();
      if (token == null) {
        if (_wallpaperSettings.automaticUpdates) {
          await widget.wallpaperScheduler.setEnabled(false);
          final settings = await widget.wallpaperPreferences.load();
          if (mounted) setState(() => _wallpaperSettings = settings);
        }
        if (!mounted) return;
        setState(() {
          _signedIn = false;
          _events = const [];
          _error = 'Your sign-in expired. Sign in again to sync your calendar.';
        });
        return;
      }
      final events = await widget.eventsService.fetchEvents(token);
      if (!mounted) return;
      setState(() {
        _signedIn = true;
        _events = events;
      });
      if (_wallpaperSettings.automaticUpdates) {
        await _refreshWallpaper();
      }
    } catch (error) {
      if (!mounted) return;
      setState(() => _error = _messageFor(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _refreshWallpaper() async {
    try {
      final events = await widget.wallpaperUpdater.refresh();
      final settings = await widget.wallpaperPreferences.load();
      if (!mounted) return;
      setState(() {
        _events = events;
        _wallpaperSettings = settings;
      });
    } catch (error) {
      await widget.wallpaperPreferences.recordFailure(error);
      final settings = await widget.wallpaperPreferences.load();
      if (!mounted) return;
      setState(() {
        _wallpaperSettings = settings;
        _error = _messageFor(error);
      });
    }
  }

  Future<void> _updateWallpaperNow() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    await _refreshWallpaper();
    if (mounted) setState(() => _busy = false);
  }

  Future<void> _setAutomaticUpdates(bool enabled) async {
    if (enabled && !_signedIn) {
      setState(() => _error = 'Sign in before enabling automatic updates.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.wallpaperScheduler.setEnabled(enabled);
      final settings = await widget.wallpaperPreferences.load();
      if (mounted) setState(() => _wallpaperSettings = settings);
      if (enabled) await _refreshWallpaper();
    } catch (error) {
      if (!mounted) return;
      setState(() => _error = _messageFor(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _setShowEventTitles(bool enabled) async {
    try {
      await widget.wallpaperPreferences.setShowEventTitles(enabled);
      final settings = await widget.wallpaperPreferences.load();
      if (!mounted) return;
      setState(() => _wallpaperSettings = settings);
      if (settings.automaticUpdates) await _updateWallpaperNow();
    } catch (error) {
      if (mounted) setState(() => _error = _messageFor(error));
    }
  }

  Future<void> _setWallpaperTarget(CalendarWallpaperTarget? target) async {
    if (target == null) return;
    try {
      await widget.wallpaperPreferences.setTarget(target);
      final settings = await widget.wallpaperPreferences.load();
      if (!mounted) return;
      setState(() => _wallpaperSettings = settings);
      if (settings.automaticUpdates) await _updateWallpaperNow();
    } catch (error) {
      if (mounted) setState(() => _error = _messageFor(error));
    }
  }

  String _messageFor(Object error) {
    if (error is CalendarAuthException) return error.message;
    if (error is CalendarApiException) return error.message;
    if (error is WallpaperUpdateException) return error.message;
    if (error is StateError) return error.message.toString();
    if (error is UnsupportedError) {
      return error.message ?? 'This platform is not supported.';
    }
    return error.toString();
  }

  void _changeMonth(int amount) {
    setState(() {
      _displayedMonth = DateTime(
        _displayedMonth.year,
        _displayedMonth.month + amount,
      );
    });
  }

  @override
  Widget build(BuildContext context) {
    final monthName =
        MaterialLocalizations.of(context).formatMonthYear(_displayedMonth);

    return Scaffold(
      appBar: AppBar(
        title: const Text(
          'sunday.',
          style: TextStyle(fontWeight: FontWeight.w700),
        ),
        backgroundColor: Theme.of(context).scaffoldBackgroundColor,
        actions: [
          if (_signedIn)
            IconButton(
              tooltip: 'Refresh calendar',
              onPressed: _busy ? null : _refreshEvents,
              icon: const Icon(Icons.refresh),
            ),
          Padding(
            padding: const EdgeInsets.only(right: 12),
            child: TextButton.icon(
              onPressed: _busy ? null : (_signedIn ? _signOut : _signIn),
              icon: Icon(_signedIn ? Icons.logout : Icons.login),
              label: Text(_signedIn ? 'Sign out' : 'Sign in with Google'),
            ),
          ),
        ],
      ),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 880),
          child: ListView(
            padding: const EdgeInsets.all(24),
            children: [
              Text(
                'YOUR TIME, WELL SPENT',
                style: Theme.of(context).textTheme.labelLarge?.copyWith(
                      letterSpacing: 1.4,
                      color: const Color(0xFF728D79),
                    ),
              ),
              const SizedBox(height: 8),
              Text(
                'A calmer calendar for your wallpaper.',
                style: Theme.of(context).textTheme.headlineSmall,
              ),
              if (_busy) ...[
                const SizedBox(height: 16),
                const LinearProgressIndicator(),
              ],
              if (_error != null) ...[
                const SizedBox(height: 16),
                _ErrorNotice(message: _error!),
              ],
              const SizedBox(height: 24),
              _buildCalendarCard(context, monthName),
              const SizedBox(height: 16),
              _buildUpcomingCard(context),
              const SizedBox(height: 16),
              _buildWallpaperCard(context),
              const SizedBox(height: 16),
              _SetupNotice(signedIn: _signedIn),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildCalendarCard(BuildContext context, String monthName) {
    final firstOfMonth = DateTime(_displayedMonth.year, _displayedMonth.month);
    final gridStart = firstOfMonth.subtract(
      Duration(days: firstOfMonth.weekday % 7),
    );

    return Card(
      color: const Color(0xFFFFFEFC),
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    monthName,
                    style: Theme.of(context).textTheme.titleLarge,
                  ),
                ),
                IconButton(
                  tooltip: 'Previous month',
                  onPressed: () => _changeMonth(-1),
                  icon: const Icon(Icons.chevron_left),
                ),
                IconButton(
                  tooltip: 'Next month',
                  onPressed: () => _changeMonth(1),
                  icon: const Icon(Icons.chevron_right),
                ),
              ],
            ),
            const SizedBox(height: 12),
            const Row(
              children: [
                _WeekdayLabel('Sun'),
                _WeekdayLabel('Mon'),
                _WeekdayLabel('Tue'),
                _WeekdayLabel('Wed'),
                _WeekdayLabel('Thu'),
                _WeekdayLabel('Fri'),
                _WeekdayLabel('Sat'),
              ],
            ),
            const SizedBox(height: 8),
            GridView.builder(
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              itemCount: 42,
              gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                crossAxisCount: 7,
                childAspectRatio: 1.2,
              ),
              itemBuilder: (context, index) {
                final date = gridStart.add(Duration(days: index));
                final key = _dateKey(date);
                final dayEvents =
                    _events.where((event) => event.date == key).toList();
                final inMonth = date.month == _displayedMonth.month;
                final isToday = DateUtils.isSameDay(date, DateTime.now());
                return Center(
                  child: Container(
                    width: 32,
                    height: 32,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: isToday
                          ? const Color(0xFFE6EEE7)
                          : Colors.transparent,
                      shape: BoxShape.circle,
                    ),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Text(
                          '${date.day}',
                          style: TextStyle(
                            color: inMonth
                                ? const Color(0xFF343A35)
                                : const Color(0xFFB7B9B5),
                            fontSize: 12,
                            fontWeight:
                                isToday ? FontWeight.w700 : FontWeight.normal,
                          ),
                        ),
                        if (dayEvents.isNotEmpty)
                          Container(
                            width: 4,
                            height: 4,
                            decoration: BoxDecoration(
                              color: _eventColor(dayEvents.first.color),
                              shape: BoxShape.circle,
                            ),
                          ),
                      ],
                    ),
                  ),
                );
              },
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildUpcomingCard(BuildContext context) {
    final today = _dateKey(DateTime.now());
    final upcoming = _events
        .where((event) => event.date.compareTo(today) >= 0)
        .take(4)
        .toList();

    return Card(
      color: const Color(0xFFFFFEFC),
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'UP NEXT',
              style: Theme.of(context).textTheme.labelLarge?.copyWith(
                    letterSpacing: 1.2,
                    color: const Color(0xFF728D79),
                  ),
            ),
            const SizedBox(height: 12),
            if (!_signedIn)
              const Text('Sign in to load your synced events.')
            else if (upcoming.isEmpty)
              const Text('Nothing on the calendar just yet.')
            else
              for (final event in upcoming)
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  leading: CircleAvatar(
                    radius: 5,
                    backgroundColor: _eventColor(event.color),
                  ),
                  title: Text(event.title),
                  subtitle: Text('${event.date} · ${event.time}'),
                ),
          ],
        ),
      ),
    );
  }

  Widget _buildWallpaperCard(BuildContext context) {
    final lastUpdated = _wallpaperSettings.lastUpdated;
    return Card(
      color: const Color(0xFFFFFEFC),
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'WALLPAPER',
              style: Theme.of(context).textTheme.labelLarge?.copyWith(
                    letterSpacing: 1.2,
                    color: const Color(0xFF728D79),
                  ),
            ),
            const SizedBox(height: 8),
            const Text(
              'Create a calendar wallpaper and keep it in sync with your events.',
            ),
            const SizedBox(height: 8),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Automatic updates'),
              subtitle: Text(
                Platform.isAndroid
                    ? 'Android may defer background updates to save battery.'
                    : 'Refresh at sign-in and about once an hour.',
              ),
              value: _wallpaperSettings.automaticUpdates,
              onChanged: _busy || !_signedIn ? null : _setAutomaticUpdates,
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Show event titles'),
              subtitle: const Text(
                'Off by default so private event names stay off your wallpaper.',
              ),
              value: _wallpaperSettings.showEventTitles,
              onChanged: _busy ? null : _setShowEventTitles,
            ),
            if (Platform.isAndroid)
              DropdownButtonFormField<CalendarWallpaperTarget>(
                value: _wallpaperSettings.target,
                decoration: const InputDecoration(labelText: 'Apply to'),
                items: const [
                  DropdownMenuItem(
                    value: CalendarWallpaperTarget.home,
                    child: Text('Home screen'),
                  ),
                  DropdownMenuItem(
                    value: CalendarWallpaperTarget.lock,
                    child: Text('Lock screen'),
                  ),
                  DropdownMenuItem(
                    value: CalendarWallpaperTarget.both,
                    child: Text('Both screens'),
                  ),
                ],
                onChanged: _busy ? null : _setWallpaperTarget,
              ),
            if (lastUpdated != null) ...[
              const SizedBox(height: 12),
              Text(
                'Last set: ${lastUpdated.toLocal().toString().substring(0, 16)}',
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ],
            if (_wallpaperSettings.lastError != null) ...[
              const SizedBox(height: 8),
              Text(
                'Last update failed: ${_wallpaperSettings.lastError}',
                style: Theme.of(context)
                    .textTheme
                    .bodySmall
                    ?.copyWith(color: Theme.of(context).colorScheme.error),
              ),
            ],
            const SizedBox(height: 8),
            FilledButton.icon(
              onPressed:
                  _busy || !_signedIn ? null : _updateWallpaperNow,
              icon: const Icon(Icons.wallpaper),
              label: const Text('Set wallpaper now'),
            ),
          ],
        ),
      ),
    );
  }

  static Color _eventColor(String color) => switch (color) {
        'lilac' => const Color(0xFF9B83BD),
        'peach' => const Color(0xFFD98F72),
        _ => const Color(0xFF728D79),
      };

  static String _dateKey(DateTime date) {
    final year = date.year.toString().padLeft(4, '0');
    final month = date.month.toString().padLeft(2, '0');
    final day = date.day.toString().padLeft(2, '0');
    return '$year-$month-$day';
  }
}

class _WeekdayLabel extends StatelessWidget {
  const _WeekdayLabel(this.label);

  final String label;

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Center(
        child: Text(
          label,
          style: Theme.of(context).textTheme.labelSmall?.copyWith(
                color: const Color(0xFF858A84),
              ),
        ),
      ),
    );
  }
}

class _SetupNotice extends StatelessWidget {
  const _SetupNotice({required this.signedIn});

  final bool signedIn;

  @override
  Widget build(BuildContext context) {
    return Card(
      color: const Color(0xFFE9EFE9),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Icon(Icons.sync, color: Color(0xFF526D59)),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                signedIn
                    ? 'Your calendar is synced. Choose “Set wallpaper now” '
                        'to apply it, or enable automatic updates.'
                    : 'Sign in with the Google account used by Sunday to load '
                        'your Firebase calendar.',
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ErrorNotice extends StatelessWidget {
  const _ErrorNotice({required this.message});

  final String message;

  @override
  Widget build(BuildContext context) {
    return Card(
      color: const Color(0xFFFFE8E4),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Text(message),
      ),
    );
  }
}
