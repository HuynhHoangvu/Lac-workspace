import test from 'node:test';
import assert from 'node:assert/strict';
import { server, handleJsonRpc } from './server.js';

process.env.MCP_AUTH_TOKEN = 'test-token';

test('JSON-RPC initialize returns serverInfo and capabilities', async () => {
  const res = await handleJsonRpc({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize'
  });

  assert.equal(res.jsonrpc, '2.0');
  assert.equal(res.id, 1);
  assert.ok(res.result);
  const result = res.result as {
    protocolVersion: string;
    capabilities: Record<string, unknown>;
    serverInfo: { name: string; version: string };
  };
  assert.equal(result.protocolVersion, '2024-11-05');
  assert.equal(result.serverInfo.name, 'lac-mcp-server');
  assert.ok(result.capabilities.tools);
});

test('JSON-RPC tools/list returns all 9 MCP tools', async () => {
  const res = await handleJsonRpc({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/list'
  });

  assert.equal(res.jsonrpc, '2.0');
  assert.equal(res.id, 2);
  const result = res.result as { tools: Array<{ name: string }> };
  assert.ok(Array.isArray(result.tools));
  assert.equal(result.tools.length, 9);

  const toolNames = result.tools.map((t) => t.name);
  assert.ok(toolNames.includes('search_docs'));
  assert.ok(toolNames.includes('read_doc'));
  assert.ok(toolNames.includes('send_chat_message'));
  assert.ok(toolNames.includes('list_chat_messages'));
  assert.ok(toolNames.includes('query_base_records'));
  assert.ok(toolNames.includes('create_base_record'));
  assert.ok(toolNames.includes('get_table_schema'));
  assert.ok(toolNames.includes('schedule_meeting'));
  assert.ok(toolNames.includes('list_meetings'));
});

test('JSON-RPC tools/call handles existing tool call gracefully (no live backend in test env)', async () => {
  const res = await handleJsonRpc({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: {
      name: 'search_docs',
      arguments: { query: 'roadmap' }
    }
  });

  assert.equal(res.jsonrpc, '2.0');
  assert.equal(res.id, 3);
  const result = res.result as { content: Array<{ type: string; text: string }>; isError: boolean };
  // No real API server is reachable in the unit test environment, so the tool
  // call is expected to fail at the network layer -- what matters is that it
  // fails *gracefully* (structured JSON error, no throw) rather than crashing.
  assert.equal(typeof result.isError, 'boolean');
  const parsed = JSON.parse(result.content[0].text);
  assert.equal(parsed.tool, 'search_docs');
});

test('JSON-RPC tools/call with unknown tool returns -32601', async () => {
  const res = await handleJsonRpc({
    jsonrpc: '2.0',
    id: 5,
    method: 'tools/call',
    params: { name: 'does_not_exist', arguments: {} }
  });
  assert.equal(res.error?.code, -32601);
});

test('JSON-RPC unknown method returns -32601', async () => {
  const res = await handleJsonRpc({
    jsonrpc: '2.0',
    id: 4,
    method: 'unknown_action'
  });

  assert.equal(res.jsonrpc, '2.0');
  assert.equal(res.id, 4);
  assert.equal(res.error?.code, -32601);
});

test('HTTP GET /health and /ready endpoints', async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const port = addr.port;

  try {
    // Health probe
    const healthRes = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json() as { status: string };
    assert.equal(healthJson.status, 'ok');

    // Ready probe
    const readyRes = await fetch(`http://127.0.0.1:${port}/ready`);
    assert.equal(readyRes.status, 200);
    const readyJson = await readyRes.json() as { status: string };
    assert.equal(readyJson.status, 'ready');

    // POST /mcp rejects missing and wrong tokens
    for (const auth of [undefined, 'Bearer wrong-token']) {
      const denied = await fetch(`http://127.0.0.1:${port}/mcp`, {
        method: 'POST',
        headers: auth ? { Authorization: auth } : {},
        body: '{}'
      });
      assert.equal(denied.status, 401);
    }

    // POST /mcp endpoint
    const mcpRes = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test-token' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/list'
      })
    });
    assert.equal(mcpRes.status, 200);
    const mcpJson = await mcpRes.json() as { jsonrpc: string; id: number; result: { tools: unknown[] } };
    assert.equal(mcpJson.jsonrpc, '2.0');
    assert.equal(mcpJson.id, 10);
    assert.equal(mcpJson.result.tools.length, 9);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
