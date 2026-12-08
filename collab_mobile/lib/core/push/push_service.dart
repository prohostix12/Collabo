import 'dart:async';
import 'dart:io' show Platform;

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/scheduler.dart' show SchedulerBinding;
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../network/api_client.dart';
import '../providers.dart';

/// Android channel the server targets (push/fcm.py → channel_id).
const _channel = AndroidNotificationChannel(
  'collabo_updates',
  'Orders & offers',
  description: 'Order updates, back-in-stock alerts and offers from Collabo',
  importance: Importance.high,
);

/// Mobile push notifications via Firebase Cloud Messaging.
///
/// * Firebase starts only if the platform config file is bundled
///   (android/app/google-services.json, ios/Runner/GoogleService-Info.plist);
///   without it every method here is a harmless no-op.
/// * The phone's token is sent to the server after login and removed on logout.
/// * Every message carries `data.route` — the screen to open when tapped.
class PushService {
  PushService(this._api);

  final ApiClient _api;
  static bool _firebaseReady = false;

  final _local = FlutterLocalNotificationsPlugin();
  GoRouter? _router;
  String? _registeredToken;
  StreamSubscription<String>? _tokenSub;
  bool _started = false;

  /// Call once from main() before runApp.
  static Future<void> initFirebase() async {
    try {
      await Firebase.initializeApp();
      _firebaseReady = true;
    } catch (e) {
      // No google-services.json / GoogleService-Info.plist yet — run without push.
      debugPrint('Push disabled: Firebase not configured ($e)');
    }
  }

  bool get isAvailable => _firebaseReady;

  /// Wires up notification display and tap handling. Safe to call repeatedly.
  Future<void> start(GoRouter router) async {
    _router = router;
    if (!_firebaseReady || _started) return;
    _started = true;

    await _local.initialize(
      settings: const InitializationSettings(
        android: AndroidInitializationSettings('@mipmap/ic_launcher'),
        iOS: DarwinInitializationSettings(
          // Permission is asked after login (see register), not on first launch.
          requestAlertPermission: false,
          requestBadgePermission: false,
          requestSoundPermission: false,
        ),
      ),
      onDidReceiveNotificationResponse: (r) => _open(r.payload),
    );
    await _local
        .resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()
        ?.createNotificationChannel(_channel);

    final fm = FirebaseMessaging.instance;
    // iOS shows banners itself while the app is open; Android needs a local notification.
    await fm.setForegroundNotificationPresentationOptions(alert: true, badge: true, sound: true);
    FirebaseMessaging.onMessage.listen(_showForeground);
    FirebaseMessaging.onMessageOpenedApp.listen((m) => _open(m.data['route'] as String?));
    final initial = await fm.getInitialMessage();     // app was launched by tapping a push
    if (initial != null) _open(initial.data['route'] as String?);
  }

  /// After login: ask permission (Android 13+/iOS) and register this phone.
  Future<void> register() async {
    if (!_firebaseReady) return;
    try {
      final fm = FirebaseMessaging.instance;
      final settings = await fm.requestPermission(alert: true, badge: true, sound: true);
      if (settings.authorizationStatus == AuthorizationStatus.denied) return;
      // Classic FCM registration tokens: what the server's HTTP v1 sender
      // (backend/push/fcm.py, message.token) targets. Firebase now also offers
      // register()/onRegistered (installation-ID direct send); switch both
      // sides together if we ever move to that.
      // ignore: deprecated_member_use
      final token = await fm.getToken();
      if (token != null) await _send(token);
      // ignore: deprecated_member_use
      _tokenSub ??= fm.onTokenRefresh.listen((t) => _send(t));
    } catch (e) {
      debugPrint('Push register failed: $e');
    }
  }

  /// Before logout (while still authenticated): stop pushes to this phone.
  Future<void> unregister() async {
    await _tokenSub?.cancel();
    _tokenSub = null;
    final token = _registeredToken;
    _registeredToken = null;
    if (!_firebaseReady || token == null) return;
    try {
      await _api.delete('/push/devices/', data: {'token': token});
    } catch (_) {
      // Best effort — the server also drops tokens Firebase reports as dead.
    }
  }

  Future<void> _send(String token) async {
    try {
      await _api.post('/push/devices/', data: {
        'token': token,
        'platform': Platform.isIOS ? 'ios' : 'android',
      });
      _registeredToken = token;
    } catch (e) {
      debugPrint('Push token upload failed: $e');
    }
  }

  void _showForeground(RemoteMessage m) {
    final n = m.notification;
    if (n == null || !Platform.isAndroid) return;
    _local.show(
      id: m.hashCode & 0x7fffffff,
      title: n.title,
      body: n.body,
      payload: m.data['route'] as String?,
      notificationDetails: NotificationDetails(
        android: AndroidNotificationDetails(
          _channel.id,
          _channel.name,
          channelDescription: _channel.description,
          importance: Importance.high,
          priority: Priority.high,
          styleInformation: n.body != null ? BigTextStyleInformation(n.body!) : null,
        ),
      ),
    );
  }

  void _open(String? route) {
    final router = _router;
    if (router == null || route == null || !route.startsWith('/') || route == '/') {
      router?.go('/');
      return;
    }
    // Let the first frame settle when the app was cold-started from a push.
    SchedulerBinding.instance.addPostFrameCallback((_) => router.push(route));
  }
}

final pushServiceProvider = Provider<PushService>((ref) => PushService(ref.watch(apiClientProvider)));
