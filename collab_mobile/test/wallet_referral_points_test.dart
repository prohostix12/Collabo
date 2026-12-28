import 'package:collabo/core/storage/token_storage.dart';
import 'package:collabo/core/providers.dart';
import 'package:collabo/core/theme/app_theme.dart';
import 'package:collabo/data/models/referral_points.dart';
import 'package:collabo/data/models/store_settings.dart';
import 'package:collabo/data/models/wallet.dart';
import 'package:collabo/features/account/account_providers.dart';
import 'package:collabo/features/account/wallet_screen.dart';
import 'package:collabo/features/catalog/catalog_providers.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

final _points = ReferralPoints.fromJson({
  'round': {'number': 2},
  'points': '420.00',
  'pending': '60.00',
  'entries': [
    {'id': 1, 'friend': 'You', 'kind': 'own_first_order', 'status': 'confirmed', 'points': '120.00'},
    {'id': 2, 'friend': 'Meera Krishnamoorthy Venkataraman', 'kind': 'first_order', 'status': 'confirmed', 'points': '240.00'},
    {'id': 3, 'friend': 'Meera', 'kind': 'order', 'status': 'pending', 'points': '60.00'},
    {'id': 4, 'friend': 'Sam', 'kind': 'reversal', 'status': 'confirmed', 'points': '-120.00'},
  ],
});

Widget _harness({required double width, double textScale = 1}) => ProviderScope(
      overrides: [
        tokenStorageProvider.overrideWithValue(TokenStorage()),
        walletProvider.overrideWith((ref) async => Wallet.empty),
        referralPointsProvider.overrideWith((ref) async => _points),
        storeSettingsProvider.overrideWith((ref) async => StoreSettings.fromJson({'referral_points_rate': '12.50'})),
      ],
      child: MediaQuery(
        data: MediaQueryData(size: Size(width, 2000), textScaler: TextScaler.linear(textScale)),
        child: MaterialApp(theme: AppTheme.light(), home: const WalletScreen()),
      ),
    );

void main() {
  for (final (width, scale) in [(360.0, 1.0), (360.0, 1.3), (768.0, 1.0)]) {
    testWidgets('Wallet shows referral points at ${width.toInt()}px, text x$scale', (tester) async {
      tester.view.physicalSize = Size(width, 2000);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(_harness(width: width, textScale: scale));
      await tester.pumpAndSettle();
      expect(find.text('Referral points · Round 2'), findsOneWidget);
      expect(find.text('420.00'), findsOneWidget);
      expect(find.text('+60.00 pending delivery'), findsOneWidget);
      expect(find.text('Your first order'), findsOneWidget);
      expect(find.text('Meera · order · pending'), findsOneWidget);
      expect(find.text('Sam · order returned'), findsOneWidget);
      expect(find.text('-120.00'), findsOneWidget);
      expect(find.textContaining('12.5% of later orders'), findsOneWidget);
      expect(tester.takeException(), isNull); // no overflow
    });
  }
}
