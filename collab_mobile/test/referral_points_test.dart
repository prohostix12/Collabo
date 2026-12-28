import 'package:collabo/data/models/referral_points.dart';
import 'package:collabo/data/models/store_settings.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('ReferralPoints parses the live /referral-points/ shape', () {
    final p = ReferralPoints.fromJson({
      'round': {'number': 2, 'started_at': '2026-12-28T06:26:33Z'},
      'points': '420.00',
      'pending': '60.00',
      'entries': [
        {'id': 3, 'friend': 'You', 'kind': 'own_first_order', 'status': 'confirmed', 'points': '120.00', 'created_at': '2026-12-28T07:00:00Z', 'confirmed_at': '2026-12-29T07:00:00Z', 'round': 2},
        {'id': 4, 'friend': 'Meera', 'kind': 'first_order', 'status': 'confirmed', 'points': '240.00', 'created_at': '2026-12-28T07:00:00Z', 'confirmed_at': null, 'round': 2},
        {'id': 5, 'friend': 'Meera', 'kind': 'order', 'status': 'pending', 'points': '60.00', 'created_at': '2026-12-28T08:00:00Z', 'round': null},
        {'id': 6, 'friend': 'Sam', 'kind': 'reversal', 'status': 'confirmed', 'points': '-120.00', 'created_at': '2026-12-28T09:00:00Z', 'round': 2},
      ],
    });
    expect((p.round, p.points, p.pending, p.entries.length), (2, 420.0, 60.0, 4));
    expect(p.entries.map((e) => e.label).toList(),
        ['Your first order', 'Meera · first order', 'Meera · order', 'Sam · order returned']);
    expect(p.entries[0].createdAt!.toUtc(), DateTime.utc(2026, 12, 29, 7)); // shown in local time
    expect(p.entries[2].isPending, isTrue);
    expect(p.entries[3].points, -120.0);
  });

  test('ReferralPoints tolerates an empty or missing response', () {
    final p = ReferralPoints.fromJson(null);
    expect((p.round, p.points, p.pending), (1, 0.0, 0.0));
    expect(p.entries, isEmpty);
  });

  test('StoreSettings reads the referral points rules, with defaults', () {
    final s = StoreSettings.fromJson({
      'referral_points_first_order_rate': '20.00',
      'referral_points_rate': '12.50',
      'referral_points_own_first_order_rate': '10.00',
      'referral_points_min_order': '500.00',
    });
    expect((s.referralFirstOrderRate, s.referralOrderRate, s.referralOwnFirstOrderRate, s.referralMinOrder), (20.0, 12.5, 10.0, 500.0));
    final d = StoreSettings.fromJson({});
    expect((d.referralFirstOrderRate, d.referralOrderRate, d.referralOwnFirstOrderRate, d.referralMinOrder), (20.0, 10.0, 10.0, 500.0));
  });
}
