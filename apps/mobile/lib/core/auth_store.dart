import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'api_client.dart';

class UserProfile {
  final String id;
  final String email;
  final String displayName;
  final String? avatarUrl;
  final bool emailVerified;

  UserProfile({
    required this.id,
    required this.email,
    required this.displayName,
    this.avatarUrl,
    required this.emailVerified,
  });

  factory UserProfile.fromJson(Map<String, dynamic> json) => UserProfile(
        id: json['id']?.toString() ?? '',
        email: json['email']?.toString() ?? '',
        displayName: json['display_name']?.toString() ?? 'Thành viên LẠC',
        avatarUrl: json['avatar_url']?.toString(),
        emailVerified: json['email_verified'] == true,
      );
}

class Workspace {
  final String id;
  final String name;
  final String slug;
  final String status;
  final String myRole;

  Workspace({
    required this.id,
    required this.name,
    required this.slug,
    required this.status,
    required this.myRole,
  });

  factory Workspace.fromJson(Map<String, dynamic> json) => Workspace(
        id: json['id']?.toString() ?? '',
        name: json['name']?.toString() ?? 'Không gian làm việc',
        slug: json['slug']?.toString() ?? '',
        status: json['status']?.toString() ?? 'active',
        myRole: json['my_role']?.toString() ?? 'MEMBER',
      );
}

class AuthStore extends ChangeNotifier {
  static const _kAccessKey = 'lac_access_token';
  static const _kRefreshKey = 'lac_refresh_token';
  static const _kWorkspaceKey = 'lac_active_workspace';

  final FlutterSecureStorage _secure = const FlutterSecureStorage();
  late final ApiClient api;

  String? _accessToken;
  String? _refreshToken;
  String? _activeWorkspaceId;
  UserProfile? _me;
  List<Workspace> _workspaces = [];
  Map<String, bool> _enabledProducts = {};
  bool _initializing = true;

  AuthStore() {
    api = ApiClient(
      getAccessToken: () => _accessToken,
      getWorkspaceId: () => _activeWorkspaceId,
      onRefreshToken: _performRefresh,
      onAuthFailure: _clearSession,
    );
  }

  bool get initializing => _initializing;
  bool get isAuthenticated => _me != null && _accessToken != null;
  String? get accessToken => _accessToken;
  String? get activeWorkspaceId => _activeWorkspaceId;
  UserProfile? get me => _me;
  List<Workspace> get workspaces => _workspaces;

  Workspace? get activeWorkspace {
    for (final w in _workspaces) {
      if (w.id == _activeWorkspaceId) return w;
    }
    return _workspaces.isNotEmpty ? _workspaces.first : null;
  }

  bool isProductEnabled(String key) {
    if (_enabledProducts.isEmpty) return true;
    return _enabledProducts[key] ?? true;
  }

  Future<void> bootstrap() async {
    _initializing = true;
    notifyListeners();
    try {
      _accessToken = await _secure.read(key: _kAccessKey);
      _refreshToken = await _secure.read(key: _kRefreshKey);
      final prefs = await SharedPreferences.getInstance();
      _activeWorkspaceId = prefs.getString(_kWorkspaceKey);

      if (_accessToken != null && _accessToken!.isNotEmpty) {
        await loadSessionData();
      }
    } catch (_) {
      await _clearSession();
    } finally {
      _initializing = false;
      notifyListeners();
    }
  }

  Future<void> login(String email, String password) async {
    final label = kIsWeb
        ? 'LẠC Web Mobile'
        : Platform.isAndroid
            ? 'Android Mobile'
            : Platform.isIOS
                ? 'iOS Mobile'
                : 'Mobile Client';

    final res = await api.post<Map<String, dynamic>>(
      '/auth/token',
      data: {
        'email': email.trim(),
        'password': password,
        'device_label': label,
      },
    );

    _accessToken = res['access_token']?.toString();
    _refreshToken = res['refresh_token']?.toString();
    if (_accessToken == null || _accessToken!.isEmpty) {
      throw ApiException(401, 'AUTH_FAILED', 'Không nhận được token đăng nhập');
    }

    await _secure.write(key: _kAccessKey, value: _accessToken);
    if (_refreshToken != null) {
      await _secure.write(key: _kRefreshKey, value: _refreshToken);
    }

    await loadSessionData();
    notifyListeners();
  }

  Future<void> loadSessionData() async {
    final meJson = await api.get<Map<String, dynamic>>('/me');
    _me = UserProfile.fromJson(meJson);

    final wsList = await api.get<List<dynamic>>('/workspaces');
    _workspaces = wsList
        .whereType<Map<String, dynamic>>()
        .map(Workspace.fromJson)
        .toList();

    if (_workspaces.isNotEmpty &&
        (_activeWorkspaceId == null ||
            !_workspaces.any((w) => w.id == _activeWorkspaceId))) {
      await setActiveWorkspace(_workspaces.first.id);
    } else if (_activeWorkspaceId != null) {
      await _loadFeatures();
    }
  }

  Future<void> setActiveWorkspace(String wsId) async {
    _activeWorkspaceId = wsId;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_kWorkspaceKey, wsId);
    await _loadFeatures();
    notifyListeners();
  }

  Future<void> _loadFeatures() async {
    if (_activeWorkspaceId == null) return;
    try {
      final feat = await api.get<Map<String, dynamic>>('/admin/features');
      final products = feat['products'];
      if (products is Map<String, dynamic>) {
        _enabledProducts = products.map((k, v) => MapEntry(k, v == true));
      }
    } catch (_) {
      // Fallback to all enabled if features endpoint unavailable
    }
  }

  Future<TokenPair?> _performRefresh() async {
    if (_refreshToken == null || _refreshToken!.isEmpty) return null;
    try {
      final res = await api.post<Map<String, dynamic>>(
        '/auth/refresh',
        data: {'refresh_token': _refreshToken},
      );
      final nextAccess = res['access_token']?.toString() ?? '';
      final nextRefresh = res['refresh_token']?.toString() ?? '';
      if (nextAccess.isEmpty) return null;

      _accessToken = nextAccess;
      _refreshToken = nextRefresh.isNotEmpty ? nextRefresh : _refreshToken;
      await _secure.write(key: _kAccessKey, value: _accessToken);
      if (_refreshToken != null) {
        await _secure.write(key: _kRefreshKey, value: _refreshToken);
      }
      return (accessToken: _accessToken!, refreshToken: _refreshToken ?? '');
    } catch (_) {
      return null;
    }
  }

  Future<void> updateDisplayName(String displayName) async {
    final res = await api.patch<Map<String, dynamic>>(
      '/me',
      data: {'display_name': displayName.trim()},
    );
    _me = UserProfile.fromJson(res);
    notifyListeners();
  }

  Future<void> logout() async {
    try {
      await api.post<dynamic>('/auth/token/revoke', data: {});
    } catch (_) {
      // Best-effort server revoke
    }
    await _clearSession();
  }

  Future<void> _clearSession() async {
    _accessToken = null;
    _refreshToken = null;
    _me = null;
    _workspaces = [];
    _enabledProducts = {};
    await _secure.delete(key: _kAccessKey);
    await _secure.delete(key: _kRefreshKey);
    notifyListeners();
  }
}
