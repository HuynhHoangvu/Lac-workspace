import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { MCP_TOOLS, executeTool } from './tools.js';

const PORT = parseInt(process.env.PORT || '3001', 10);
const HOST = process.env.HOST || '0.0.0.0';
const API_URL = process.env.API_URL || 'http://api:8080/api/v1';
const LAK_BOT_TOKEN = process.env.LAK_BOT_TOKEN || '';

interface JsonRpcRequest {
  jsonrpc: string;
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

async function handleJsonRpc(reqBody: JsonRpcRequest): Promise<JsonRpcResponse> {
  const id = reqBody.id ?? null;

  if (reqBody.jsonrpc !== '2.0') {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32600, message: 'Invalid Request: jsonrpc must be "2.0"' }
    };
  }

  switch (reqBody.method) {
    case 'initialize':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: {
            tools: {
              listChanged: false
            }
          },
          serverInfo: {
            name: 'lac-mcp-server',
            version: '1.0.0'
          }
        }
      };

    case 'notifications/initialized':
      return {
        jsonrpc: '2.0',
        id,
        result: {}
      };

    case 'ping':
      return {
        jsonrpc: '2.0',
        id,
        result: {}
      };

    case 'tools/list':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools: MCP_TOOLS
        }
      };

    case 'tools/call': {
      const toolName = (reqBody.params?.name as string) || '';
      const toolArgs = (reqBody.params?.arguments as Record<string, unknown>) || {};
      const foundTool = MCP_TOOLS.find((t) => t.name === toolName);

      if (!foundTool) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Tool not found: ${toolName}` }
        };
      }

      const result = await executeTool(toolName, toolArgs, { apiUrl: API_URL, botToken: LAK_BOT_TOKEN });

      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text: result.text
            }
          ],
          isError: result.isError
        }
      };
    }

    default:
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${reqBody.method}` }
      };
  }
}

// Fail closed: with no MCP_AUTH_TOKEN configured every /mcp call is rejected.
function authorized(req: http.IncomingMessage): boolean {
  const want = process.env.MCP_AUTH_TOKEN || '';
  const got = (req.headers.authorization || '').replace(/^Bearer /, '');
  if (!want || got.length !== want.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

const server = http.createServer((req, res) => {
  const url = req.url?.split('?')[0] || '/';
  const method = req.method?.toUpperCase();

  // Health and readiness endpoints
  if (method === 'GET' && url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok' }));
    return;
  }

  if (method === 'GET' && url === '/ready') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ready' }));
    return;
  }

  // JSON-RPC 2.0 endpoints: POST /mcp or POST /
  if (method === 'POST' && (url === '/mcp' || url === '/')) {
    if (!authorized(req)) {
      res.writeHead(401, { 'Content-Type': 'application/json', 'WWW-Authenticate': 'Bearer' });
      res.end(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Missing or invalid bearer token' } }));
      return;
    }
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 10 * 1024 * 1024) {
        req.destroy();
      }
    });

    req.on('end', () => {
      (async () => {
        try {
          const parsed = JSON.parse(body) as JsonRpcRequest;
          const response = await handleJsonRpc(parsed);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(response));
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id: null,
              error: { code: -32700, message: 'Parse error: invalid JSON' }
            })
          );
        }
      })();
    });
    return;
  }

  // Fallback 404
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Not found' } }));
});

export { server, handleJsonRpc, MCP_TOOLS };

const isTest = process.env.NODE_ENV === 'test' || process.argv.some((arg) => arg.includes('test'));

if (!isTest) {
  server.listen(PORT, HOST, () => {
    console.log(`Lạc MCP Server listening on http://${HOST}:${PORT}`);
    console.log(`Configured API_URL: ${API_URL}`);
  });
}

process.on('SIGTERM', () => {
  server.close(() => {
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  server.close(() => {
    process.exit(0);
  });
});
