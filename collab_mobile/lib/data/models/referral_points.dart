import '../../core/utils/json.dart';

/// One line of the user's referral points (GET ecommerce/referral-points/).
class ReferralPointEntry {
  const ReferralPointEntry({
    required this.id,
    required this.friend,
    required this.kind,
    required this.status,
    required this.points,
    required this.createdAt,
  });

  factory ReferralPointEntry.fromJson(Map<String, dynamic> j) => ReferralPointEntry(
        id: asString(j['id']),
        friend: asString(j['friend']),
        kind: asString(j['kind']),
        status: asString(j['status']),
        points: asDouble(j['points']),
        createdAt: asDate(j['confirmed_at']) ?? asDate(j['created_at']),
      );

  final String id;
  final String friend;
  final String kind; // own_first_order | first_order | order | reversal
  final String status; // pending | confirmed
  final double points;
  final DateTime? createdAt;

  bool get isPending => status == 'pending';

  String get label => switch (kind) {
        'own_first_order' => 'Your first order',
        'first_order' => '$friend · first order',
        'reversal' => '$friend · order returned',
        _ => '$friend · order',
      };
}

/// The user's referral points in the current round. Points are a score for gifts, not money.
class ReferralPoints {
  const ReferralPoints({required this.round, required this.points, required this.pending, required this.entries});

  factory ReferralPoints.fromJson(dynamic json) {
    final j = asMap(json);
    return ReferralPoints(
      round: asInt(asMap(j['round'])['number'], 1),
      points: asDouble(j['points']),
      pending: asDouble(j['pending']),
      entries: asMapList(j['entries']).map(ReferralPointEntry.fromJson).toList(),
    );
  }

  static const empty = ReferralPoints(round: 1, points: 0, pending: 0, entries: []);

  final int round;
  final double points;
  final double pending;
  final List<ReferralPointEntry> entries;
}
