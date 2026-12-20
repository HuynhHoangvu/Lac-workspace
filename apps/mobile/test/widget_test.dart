import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:lac_mobile/core/auth_store.dart';
import 'package:lac_mobile/core/theme.dart';
import 'package:lac_mobile/features/auth/login_screen.dart';
import 'package:provider/provider.dart';

void main() {
  testWidgets('LoginScreen renders LẠC cover-lift branding and form', (tester) async {
    final store = AuthStore();
    await tester.pumpWidget(
      ChangeNotifierProvider<AuthStore>.value(
        value: store,
        child: MaterialApp(
          theme: LacTheme.light(),
          home: const LoginScreen(),
        ),
      ),
    );

    await tester.pump(const Duration(milliseconds: 1200));

    expect(find.text('L Ạ C'), findsOneWidget);
    expect(find.text('Đăng nhập vào LẠC'), findsOneWidget);
  });
}
