import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:http/http.dart' as http;
import 'package:url_launcher/url_launcher.dart';

import '../config/app_config.dart';

abstract interface class CalendarAuthService {
  Future<String?> getFirebaseIdToken();
  Future<void> signInWithGoogle();
  Future<void> signOut();
}

class CalendarAuthException implements Exception {
  const CalendarAuthException(this.message);

  final String message;

  @override
  String toString() => message;
}

class FirebaseGoogleAuth implements CalendarAuthService {
  FirebaseGoogleAuth({
    required AppConfig config,
    http.Client? client,
    FlutterSecureStorage? secureStorage,
  }) : _config = config,
       _client = client ?? http.Client(),
       _secureStorage = secureStorage ?? const FlutterSecureStorage();

  static const _refreshTokenKey = 'sunday.firebase.refreshToken';

  final AppConfig _config;
  final http.Client _client;
  final FlutterSecureStorage _secureStorage;
  bool _googleSignInInitialized = false;

  @override
  Future<void> signInWithGoogle() async {
    _requireFirebaseApiKey();
    final googleIdToken = switch (defaultTargetPlatform) {
      TargetPlatform.android => await _signInOnAndroid(),
      TargetPlatform.windows => await _signInOnWindows(),
      _ => throw const CalendarAuthException(
        'Google sign-in is supported on Android and Windows.',
      ),
    };
    await _exchangeGoogleTokenForFirebaseSession(googleIdToken);
  }

  @override
  Future<String?> getFirebaseIdToken() async {
    _requireFirebaseApiKey();
    final refreshToken = await _secureStorage.read(key: _refreshTokenKey);
    if (refreshToken == null) return null;

    final response = await _client
        .post(
          Uri.https('securetoken.googleapis.com', '/v1/token', {
            'key': _config.firebaseApiKey,
          }),
          headers: {'Content-Type': 'application/x-www-form-urlencoded'},
          body: {'grant_type': 'refresh_token', 'refresh_token': refreshToken},
        )
        .timeout(const Duration(seconds: 20));
    final payload = _decodeResponse(response);
    if (response.statusCode != 200) {
      if (_errorCode(payload) == 'TOKEN_EXPIRED' ||
          _errorCode(payload) == 'INVALID_REFRESH_TOKEN') {
        await _secureStorage.delete(key: _refreshTokenKey);
        return null;
      }
      throw CalendarAuthException(_firebaseErrorMessage(payload));
    }

    final idToken = payload['id_token'];
    final rotatedRefreshToken = payload['refresh_token'];
    if (idToken is! String || rotatedRefreshToken is! String) {
      throw const CalendarAuthException(
        'Firebase returned an invalid sign-in session.',
      );
    }
    await _secureStorage.write(
      key: _refreshTokenKey,
      value: rotatedRefreshToken,
    );
    return idToken;
  }

  @override
  Future<void> signOut() async {
    await _secureStorage.delete(key: _refreshTokenKey);
    if (defaultTargetPlatform == TargetPlatform.android &&
        _googleSignInInitialized) {
      await GoogleSignIn.instance.signOut();
    }
  }

  Future<String> _signInOnAndroid() async {
    if (_config.googleWebClientId.isEmpty) {
      throw const CalendarAuthException(
        'Configure SUNDAY_GOOGLE_WEB_CLIENT_ID for Android sign-in.',
      );
    }
    if (!_googleSignInInitialized) {
      await GoogleSignIn.instance.initialize(
        serverClientId: _config.googleWebClientId,
      );
      _googleSignInInitialized = true;
    }

    final account = await GoogleSignIn.instance.authenticate();
    final idToken = account.authentication.idToken;
    if (idToken == null || idToken.isEmpty) {
      throw const CalendarAuthException(
        'Google did not return an ID token. Check the Android OAuth setup.',
      );
    }
    return idToken;
  }

  Future<String> _signInOnWindows() async {
    final clientId = _config.googleDesktopClientId;
    if (clientId.isEmpty) {
      throw const CalendarAuthException(
        'Configure SUNDAY_GOOGLE_DESKTOP_CLIENT_ID for Windows sign-in.',
      );
    }

    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    final redirectUri = Uri(
      scheme: 'http',
      host: '127.0.0.1',
      port: server.port,
    );
    final state = _randomUrlSafe(24);
    final verifier = _randomUrlSafe(32);
    final challenge = base64Url
        .encode(sha256.convert(utf8.encode(verifier)).bytes)
        .replaceAll('=', '');
    final authorizationCode = Completer<String>();

    final subscription = server.listen((request) async {
      if (request.method != 'GET') {
        request.response.statusCode = HttpStatus.methodNotAllowed;
        await request.response.close();
        return;
      }
      if (request.uri.path != '/') {
        request.response.statusCode = HttpStatus.notFound;
        await request.response.close();
        return;
      }

      final callbackState = request.uri.queryParameters['state'];
      final code = request.uri.queryParameters['code'];
      request.response.headers.contentType = ContentType.html;
      if (callbackState != state || code == null || code.isEmpty) {
        request.response.statusCode = HttpStatus.badRequest;
        request.response.write(
          'Sign-in was not completed. You may close this tab.',
        );
        await request.response.close();
        if (!authorizationCode.isCompleted) {
          authorizationCode.completeError(
            const CalendarAuthException('Google sign-in was not completed.'),
          );
        }
        return;
      }

      request.response.write(
        'Sunday sign-in complete. You may close this tab.',
      );
      await request.response.close();
      if (!authorizationCode.isCompleted) {
        authorizationCode.complete(code);
      }
    });

    try {
      final authorizationUri =
          Uri.https('accounts.google.com', '/o/oauth2/v2/auth', {
            'client_id': clientId,
            'redirect_uri': redirectUri.toString(),
            'response_type': 'code',
            'scope': 'openid email profile',
            'state': state,
            'code_challenge': challenge,
            'code_challenge_method': 'S256',
            'prompt': 'select_account',
          });
      if (!await launchUrl(
        authorizationUri,
        mode: LaunchMode.externalApplication,
      )) {
        throw const CalendarAuthException(
          'Could not open the system browser for Google sign-in.',
        );
      }

      final code = await authorizationCode.future.timeout(
        const Duration(minutes: 3),
        onTimeout: () => throw const CalendarAuthException(
          'Google sign-in timed out. Please try again.',
        ),
      );
      return await _exchangeCodeForGoogleIdToken(
        code: code,
        clientId: clientId,
        redirectUri: redirectUri,
        verifier: verifier,
      );
    } finally {
      await subscription.cancel();
      await server.close(force: true);
    }
  }

  Future<String> _exchangeCodeForGoogleIdToken({
    required String code,
    required String clientId,
    required Uri redirectUri,
    required String verifier,
  }) async {
    final response = await _client
        .post(
          Uri.https('oauth2.googleapis.com', '/token'),
          headers: {'Content-Type': 'application/x-www-form-urlencoded'},
          body: {
            'code': code,
            'client_id': clientId,
            'code_verifier': verifier,
            'grant_type': 'authorization_code',
            'redirect_uri': redirectUri.toString(),
          },
        )
        .timeout(const Duration(seconds: 20));
    final payload = _decodeResponse(response);
    if (response.statusCode != 200) {
      throw CalendarAuthException(
        _oauthErrorMessage(payload, 'Google sign-in failed.'),
      );
    }
    final idToken = payload['id_token'];
    if (idToken is! String || idToken.isEmpty) {
      throw const CalendarAuthException('Google did not return an ID token.');
    }
    return idToken;
  }

  Future<void> _exchangeGoogleTokenForFirebaseSession(
    String googleIdToken,
  ) async {
    final postBody = Uri(
      queryParameters: {'id_token': googleIdToken, 'providerId': 'google.com'},
    ).query;
    final response = await _client
        .post(
          Uri.https(
            'identitytoolkit.googleapis.com',
            '/v1/accounts:signInWithIdp',
            {'key': _config.firebaseApiKey},
          ),
          headers: {'Content-Type': 'application/json'},
          body: jsonEncode({
            'postBody': postBody,
            'requestUri': 'https://${_config.firebaseAuthDomain}',
            'returnSecureToken': true,
          }),
        )
        .timeout(const Duration(seconds: 20));
    final payload = _decodeResponse(response);
    if (response.statusCode != 200) {
      throw CalendarAuthException(_firebaseErrorMessage(payload));
    }
    final refreshToken = payload['refreshToken'];
    if (refreshToken is! String || refreshToken.isEmpty) {
      throw const CalendarAuthException(
        'Firebase did not return a refresh token.',
      );
    }
    await _secureStorage.write(key: _refreshTokenKey, value: refreshToken);
  }

  void _requireFirebaseApiKey() {
    if (_config.firebaseApiKey.isEmpty) {
      throw const CalendarAuthException(
        'Configure SUNDAY_FIREBASE_API_KEY from firebase-config.js.',
      );
    }
  }

  Map<String, dynamic> _decodeResponse(http.Response response) {
    final decoded = jsonDecode(response.body);
    if (decoded is! Map<String, dynamic>) {
      throw const CalendarAuthException(
        'Authentication returned invalid data.',
      );
    }
    return decoded;
  }

  String? _errorCode(Map<String, dynamic> payload) {
    final error = payload['error'];
    if (error is Map<String, dynamic>) {
      final message = error['message'];
      if (message is String) return message.split(' ').first;
    }
    return null;
  }

  String _firebaseErrorMessage(Map<String, dynamic> payload) {
    final code = _errorCode(payload);
    return switch (code) {
      'CONFIGURATION_NOT_FOUND' =>
        'Set up Firebase Authentication for this project in the Firebase Console.',
      'OPERATION_NOT_ALLOWED' =>
        'Enable Google as a Firebase Authentication provider.',
      'API_KEY_INVALID' =>
        'The Firebase API key is invalid. Check firebase-config.js.',
      _ => 'Firebase sign-in failed${code == null ? '.' : ' ($code).'}',
    };
  }

  String _oauthErrorMessage(Map<String, dynamic> payload, String fallback) {
    final error = payload['error'];
    if (error is String && error.isNotEmpty) {
      return '$fallback ($error).';
    }
    return fallback;
  }

  String _randomUrlSafe(int byteCount) {
    final random = Random.secure();
    final bytes = List<int>.generate(byteCount, (_) => random.nextInt(256));
    return base64Url.encode(bytes).replaceAll('=', '');
  }
}
