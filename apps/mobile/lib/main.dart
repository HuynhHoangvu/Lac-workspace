import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'core/auth_store.dart';
import 'core/theme.dart';
import 'features/auth/login_screen.dart';
import 'features/shell/main_shell.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  final store = AuthStore()..bootstrap();
  runApp(LacApp(authStore: store));
}

class LacApp extends StatelessWidget {
  final AuthStore authStore;

  const LacApp({super.key, required this.authStore});

  @override
  Widget build(BuildContext context) {
    return ChangeNotifierProvider<AuthStore>.value(
      value: authStore,
      child: MaterialApp(
        title: 'LẠC Workspace',
        debugShowCheckedModeBanner: false,
        theme: LacTheme.light(),
        home: const _AuthGate(),
      ),
    );
  }
}

class _AuthGate extends StatelessWidget {
  const _AuthGate();

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthStore>();
    return AnimatedSwitcher(
      duration: LacMotion.normal,
      switchInCurve: LacMotion.easeOut,
      child: auth.initializing
          ? const Scaffold(
              key: ValueKey('splash'),
              backgroundColor: LacColors.black,
              body: Center(
                child: Text(
                  'L Ạ C',
                  style: TextStyle(
                    color: Colors.white,
                    fontSize: 30,
                    fontWeight: FontWeight.w500,
                    letterSpacing: 8,
                  ),
                ),
              ),
            )
          : auth.isAuthenticated
              ? const MainShell(key: ValueKey('shell'))
              : const LoginScreen(key: ValueKey('login')),
    );
  }
}
