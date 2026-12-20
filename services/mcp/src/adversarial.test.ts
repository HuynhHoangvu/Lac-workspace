import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { server } from './server.js';

process.env.MCP_AUTH_TOKEN = 'test-token';

async function request(port: number, options: http.RequestOptions, body: string | null = null): Promise<{
  status: number;
  headers: http.IncomingHttpHeaders;
  rawBody: string;
  json: any;
  error?: string;
}> {
  return new Promise((resolve) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        ...options,
        headers: { Authorization: 'Bearer test-token', ...options.headers }
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          let json = null;
          try {
            json = JSON.parse(data);
          } catch (_) {}
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
            rawBody: data,
            json
          });
        });
      }
    );

    req.on('error', (err) => {
      resolve({ status: 0, headers: {}, rawBody: '', json: null, error: err.message });
    });

    if (body !== null) {
      req.write(body);
    }
    req.end();
  });
}

test('Adversarial: Malformed payloads & Syntax errors', async (t) => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as { port: number }).port;

  try {
    await t.test('Empty body returns HTTP 400 with -32700', async () => {
      const res = await request(port, { path: '/mcp', method: 'POST' }, '');
      assert.equal(res.status, 400);
      assert.equal(res.json?.error?.code, -32700);
    });

    await t.test('Whitespace-only body returns HTTP 400 with -32700', async () => {
      const res = await request(port, { path: '/mcp', method: 'POST' }, '   \n\t  ');
      assert.equal(res.status, 400);
      assert.equal(res.json?.error?.code, -32700);
    });

    await t.test('Unterminated JSON returns HTTP 400 with -32700', async () => {
      const res = await request(port, { path: '/mcp', method: 'POST' }, '{"jsonrpc": "2.0", "id": 1');
      assert.equal(res.status, 400);
      assert.equal(res.json?.error?.code, -32700);
    });

    await t.test('Unquoted property keys returns HTTP 400 with -32700', async () => {
      const res = await request(port, { path: '/mcp', method: 'POST' }, '{jsonrpc: "2.0", id: 1}');
      assert.equal(res.status, 400);
      assert.equal(res.json?.error?.code, -32700);
    });

    await t.test('Trailing garbage returns HTTP 400 with -32700', async () => {
      const res = await request(port, { path: '/mcp', method: 'POST' }, '{"jsonrpc": "2.0", "id": 1, "method": "ping"} extra');
      assert.equal(res.status, 400);
      assert.equal(res.json?.error?.code, -32700);
    });

    await t.test('Primitive "null" body handled safely without crashing server', async () => {
      const res = await request(port, { path: '/mcp', method: 'POST' }, 'null');
      assert.equal(res.status, 400);
      assert.equal(res.json?.error?.code, -32700);
    });

    await t.test('Primitive boolean "true" returns HTTP 200 with -32600', async () => {
      const res = await request(port, { path: '/mcp', method: 'POST' }, 'true');
      assert.equal(res.status, 200);
      assert.equal(res.json?.error?.code, -32600);
    });

    await t.test('Primitive number "123" returns HTTP 200 with -32600', async () => {
      const res = await request(port, { path: '/mcp', method: 'POST' }, '123');
      assert.equal(res.status, 200);
      assert.equal(res.json?.error?.code, -32600);
    });

    await t.test('Primitive string returns HTTP 200 with -32600', async () => {
      const res = await request(port, { path: '/mcp', method: 'POST' }, '"hello"');
      assert.equal(res.status, 200);
      assert.equal(res.json?.error?.code, -32600);
    });

    await t.test('Empty array "[]" returns HTTP 200 with -32600', async () => {
      const res = await request(port, { path: '/mcp', method: 'POST' }, '[]');
      assert.equal(res.status, 200);
      assert.equal(res.json?.error?.code, -32600);
    });

    await t.test('Batch requests rejected with -32600 per MCP specification', async () => {
      const res = await request(
        port,
        { path: '/mcp', method: 'POST' },
        JSON.stringify([
          { jsonrpc: '2.0', id: 1, method: 'ping' },
          { jsonrpc: '2.0', id: 2, method: 'ping' }
        ])
      );
      assert.equal(res.status, 200);
      assert.equal(res.json?.error?.code, -32600);
    });

    await t.test('Payload > 10MB triggers connection reset and server survives', async () => {
      const bigBuffer = 'x'.repeat(10.5 * 1024 * 1024);
      const res = await request(port, { path: '/mcp', method: 'POST' }, bigBuffer);
      assert.ok(res.error || res.rawBody === '');

      // Verify server is still responding to valid requests
      const pingRes = await request(port, { path: '/mcp', method: 'POST' }, JSON.stringify({ jsonrpc: '2.0', id: 99, method: 'ping' }));
      assert.equal(pingRes.status, 200);
      assert.equal(pingRes.json?.id, 99);
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Adversarial: Invalid methods & schema robustness', async (t) => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as { port: number }).port;

  try {
    await t.test('Unknown method returns -32601 Method not found', async () => {
      const res = await request(port, { path: '/mcp', method: 'POST' }, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'unknown_func' }));
      assert.equal(res.status, 200);
      assert.equal(res.json?.error?.code, -32601);
      assert.ok(res.json?.error?.message.includes('Method not found'));
    });

    await t.test('Empty string method returns -32601', async () => {
      const res = await request(port, { path: '/mcp', method: 'POST' }, JSON.stringify({ jsonrpc: '2.0', id: 2, method: '' }));
      assert.equal(res.status, 200);
      assert.equal(res.json?.error?.code, -32601);
    });

    await t.test('Numeric method returns -32601', async () => {
      const res = await request(port, { path: '/mcp', method: 'POST' }, JSON.stringify({ jsonrpc: '2.0', id: 3, method: 123 }));
      assert.equal(res.status, 200);
      assert.equal(res.json?.error?.code, -32601);
    });

    await t.test('Missing method field returns -32601', async () => {
      const res = await request(port, { path: '/mcp', method: 'POST' }, JSON.stringify({ jsonrpc: '2.0', id: 4 }));
      assert.equal(res.status, 200);
      assert.equal(res.json?.error?.code, -32601);
    });

    await t.test('Prototype pollution methods rejected safely', async () => {
      const res = await request(port, { path: '/mcp', method: 'POST' }, JSON.stringify({ jsonrpc: '2.0', id: 5, method: '__proto__' }));
      assert.equal(res.json?.error?.code, -32601);
    });

    await t.test('Method case sensitivity (PING rejected)', async () => {
      const res = await request(port, { path: '/mcp', method: 'POST' }, JSON.stringify({ jsonrpc: '2.0', id: 6, method: 'PING' }));
      assert.equal(res.json?.error?.code, -32601);
    });

    await t.test('tools/call with unknown tool returns -32601 Tool not found', async () => {
      const res = await request(
        port,
        { path: '/mcp', method: 'POST' },
        JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'nonexistent' } })
      );
      assert.equal(res.status, 200);
      assert.equal(res.json?.error?.code, -32601);
      assert.ok(res.json?.error?.message.includes('Tool not found'));
    });

    await t.test('tools/call with missing params safely returns -32601 without throw', async () => {
      const res = await request(port, { path: '/mcp', method: 'POST' }, JSON.stringify({ jsonrpc: '2.0', id: 8, method: 'tools/call' }));
      assert.equal(res.status, 200);
      assert.equal(res.json?.error?.code, -32601);
    });

    await t.test('tools/call with array params safely returns -32601 without throw', async () => {
      const res = await request(port, { path: '/mcp', method: 'POST' }, JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: [] }));
      assert.equal(res.status, 200);
      assert.equal(res.json?.error?.code, -32601);
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Adversarial: ID member handling & edge cases', async (t) => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as { port: number }).port;

  try {
    await t.test('Explicit id: null returns id: null', async () => {
      const res = await request(port, { path: '/mcp', method: 'POST' }, JSON.stringify({ jsonrpc: '2.0', id: null, method: 'ping' }));
      assert.equal(res.status, 200);
      assert.equal(res.json?.id, null);
    });

    await t.test('Numeric id: 0 preserved correctly (falsy number check)', async () => {
      const res = await request(port, { path: '/mcp', method: 'POST' }, JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'ping' }));
      assert.equal(res.status, 200);
      assert.equal(res.json?.id, 0);
    });

    await t.test('Empty string id: "" preserved correctly (falsy string check)', async () => {
      const res = await request(port, { path: '/mcp', method: 'POST' }, JSON.stringify({ jsonrpc: '2.0', id: '', method: 'ping' }));
      assert.equal(res.status, 200);
      assert.equal(res.json?.id, '');
    });

    await t.test('Negative integer id: -42 preserved', async () => {
      const res = await request(port, { path: '/mcp', method: 'POST' }, JSON.stringify({ jsonrpc: '2.0', id: -42, method: 'ping' }));
      assert.equal(res.status, 200);
      assert.equal(res.json?.id, -42);
    });

    await t.test('Float id: 3.14159 preserved', async () => {
      const res = await request(port, { path: '/mcp', method: 'POST' }, JSON.stringify({ jsonrpc: '2.0', id: 3.14159, method: 'ping' }));
      assert.equal(res.status, 200);
      assert.equal(res.json?.id, 3.14159);
    });

    await t.test('String ULID id preserved', async () => {
      const res = await request(
        port,
        { path: '/mcp', method: 'POST' },
        JSON.stringify({ jsonrpc: '2.0', id: '01J8ABCDEFGHJKMNPQRSTVWXYZ', method: 'ping' })
      );
      assert.equal(res.status, 200);
      assert.equal(res.json?.id, '01J8ABCDEFGHJKMNPQRSTVWXYZ');
    });

    await t.test('Boolean id: true passed through into response', async () => {
      const res = await request(port, { path: '/mcp', method: 'POST' }, JSON.stringify({ jsonrpc: '2.0', id: true, method: 'ping' }));
      assert.equal(res.status, 200);
      assert.equal(res.json?.id, true);
    });

    await t.test('Omitted id (notification) receives response with id: null', async () => {
      const res = await request(
        port,
        { path: '/mcp', method: 'POST' },
        JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })
      );
      assert.equal(res.status, 200);
      assert.equal(res.json?.id, null);
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Adversarial: HTTP Verbs and Routing stress', async (t) => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as { port: number }).port;

  try {
    await t.test('GET /mcp returns 404', async () => {
      const res = await request(port, { path: '/mcp', method: 'GET' });
      assert.equal(res.status, 404);
    });

    await t.test('PUT /mcp returns 404', async () => {
      const res = await request(port, { path: '/mcp', method: 'PUT' }, '{}');
      assert.equal(res.status, 404);
    });

    await t.test('DELETE /mcp returns 404', async () => {
      const res = await request(port, { path: '/mcp', method: 'DELETE' });
      assert.equal(res.status, 404);
    });

    await t.test('OPTIONS /mcp returns 404 (No CORS preflight handler)', async () => {
      const res = await request(port, { path: '/mcp', method: 'OPTIONS' });
      assert.equal(res.status, 404);
    });

    await t.test('POST / (root path) acts as alias for /mcp', async () => {
      const res = await request(port, { path: '/', method: 'POST' }, JSON.stringify({ jsonrpc: '2.0', id: 99, method: 'ping' }));
      assert.equal(res.status, 200);
      assert.equal(res.json?.id, 99);
    });

    await t.test('GET / returns 404', async () => {
      const res = await request(port, { path: '/', method: 'GET' });
      assert.equal(res.status, 404);
    });

    await t.test('POST /health returns 404', async () => {
      const res = await request(port, { path: '/health', method: 'POST' }, '{}');
      assert.equal(res.status, 404);
    });

    await t.test('HEAD /health returns 404', async () => {
      const res = await request(port, { path: '/health', method: 'HEAD' });
      assert.equal(res.status, 404);
    });

    await t.test('GET /health with query params returns 200 OK', async () => {
      const res = await request(port, { path: '/health?probe=1', method: 'GET' });
      assert.equal(res.status, 200);
      assert.equal(res.json?.status, 'ok');
    });

    await t.test('POST /mcp/ (trailing slash) returns 404', async () => {
      const res = await request(port, { path: '/mcp/', method: 'POST' }, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }));
      assert.equal(res.status, 404);
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
