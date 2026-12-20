import 'dart:async';
import 'package:dio/dio.dart';
import 'config.dart';

class ApiException implements Exception {
  final int statusCode;
  final String code;
  final String message;

  ApiException(this.statusCode, this.code, this.message);

  @override
  String toString() => message;
}

typedef TokenPair = ({String accessToken, String refreshToken});

class ApiClient {
  ApiClient({
    required String? Function() getAccessToken,
    required String? Function() getWorkspaceId,
    required Future<TokenPair?> Function() onRefreshToken,
    required Future<void> Function() onAuthFailure,
  })  : _getAccessToken = getAccessToken,
        _getWorkspaceId = getWorkspaceId,
        _onRefreshToken = onRefreshToken,
        _onAuthFailure = onAuthFailure {
    _dio = Dio(
      BaseOptions(
        baseUrl: '${LacConfig.apiBaseUrl}/api/v1',
        connectTimeout: const Duration(seconds: 15),
        receiveTimeout: const Duration(seconds: 30),
        headers: {'Content-Type': 'application/json'},
      ),
    );

    _dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          final token = _getAccessToken();
          if (token != null && token.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer $token';
          }
          final wsId = _getWorkspaceId();
          if (wsId != null && wsId.isNotEmpty) {
            options.headers['X-Workspace-Id'] = wsId;
          }
          handler.next(options);
        },
        onError: (err, handler) async {
          final status = err.response?.statusCode ?? 0;
          final isAuthEndpoint = err.requestOptions.path.startsWith('/auth/token') ||
              err.requestOptions.path.startsWith('/auth/refresh');
          if (status == 401 &&
              !isAuthEndpoint &&
              err.requestOptions.extra['_retried'] != true) {
            final refreshed = await _refreshSafely();
            if (refreshed != null) {
              final opts = err.requestOptions;
              opts.extra['_retried'] = true;
              opts.headers['Authorization'] = 'Bearer ${refreshed.accessToken}';
              try {
                final retryRes = await _dio.fetch(opts);
                return handler.resolve(retryRes);
              } on DioException catch (retryErr) {
                return handler.next(retryErr);
              }
            } else {
              await _onAuthFailure();
            }
          }
          handler.next(err);
        },
      ),
    );
  }

  late final Dio _dio;
  final String? Function() _getAccessToken;
  final String? Function() _getWorkspaceId;
  final Future<TokenPair?> Function() _onRefreshToken;
  final Future<void> Function() _onAuthFailure;

  Future<TokenPair?>? _refreshLock;

  Future<TokenPair?> _refreshSafely() async {
    _refreshLock ??= _onRefreshToken().whenComplete(() {
      _refreshLock = null;
    });
    return _refreshLock;
  }

  Future<T> get<T>(
    String path, {
    Map<String, dynamic>? query,
  }) async {
    return _run(() => _dio.get(path, queryParameters: query));
  }

  Future<T> post<T>(
    String path, {
    dynamic data,
  }) async {
    return _run(() => _dio.post(path, data: data));
  }

  Future<T> patch<T>(
    String path, {
    dynamic data,
  }) async {
    return _run(() => _dio.patch(path, data: data));
  }

  Future<void> delete(String path) async {
    await _run<dynamic>(() => _dio.delete(path));
  }

  Future<T> _run<T>(Future<Response<dynamic>> Function() call) async {
    try {
      final res = await call();
      if (res.statusCode == 204 || res.data == null) {
        return null as T;
      }
      final body = res.data;
      if (body is Map<String, dynamic>) {
        if (body.containsKey('error')) {
          final err = body['error'] as Map<String, dynamic>? ?? {};
          throw ApiException(
            res.statusCode ?? 400,
            err['code']?.toString() ?? 'ERROR',
            err['message']?.toString() ?? 'Yêu cầu thất bại',
          );
        }
        if (body.containsKey('data')) {
          return body['data'] as T;
        }
      }
      return body as T;
    } on DioException catch (e) {
      final status = e.response?.statusCode ?? 0;
      final data = e.response?.data;
      if (data is Map<String, dynamic> && data['error'] is Map<String, dynamic>) {
        final err = data['error'] as Map<String, dynamic>;
        throw ApiException(
          status,
          err['code']?.toString() ?? 'HTTP_$status',
          err['message']?.toString() ?? 'Lỗi máy chủ ($status)',
        );
      }
      throw ApiException(
        status,
        'NETWORK',
        e.message ?? 'Không thể kết nối tới máy chủ LẠC',
      );
    }
  }
}
