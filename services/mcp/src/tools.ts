// Definitions and execution logic for the 9 Lạc MCP tools (Milestone 6).
// Each tool proxies to the real Core API Gateway (services/api) over HTTP,
// authenticating as the platform bot via `Authorization: Bearer <LAK_BOT_TOKEN>`.

export interface McpToolDef {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export interface ToolContext {
  apiUrl: string;
  botToken: string;
}

export interface ToolCallResult {
  isError: boolean;
  text: string;
}

export const MCP_TOOLS: McpToolDef[] = [
  {
    name: 'search_docs',
    description: 'Full-text search across Docs & Wiki pages in Lạc Workspace (PostgreSQL tsvector search).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search keywords' },
        limit: { type: 'number', description: 'Max items to return (default 10)' }
      },
      required: ['query']
    }
  },
  {
    name: 'read_doc',
    description: 'Fetch a single document (page) by its ID, including title and metadata.',
    inputSchema: {
      type: 'object',
      properties: {
        document_id: { type: 'string', description: 'Document ULID' }
      },
      required: ['document_id']
    }
  },
  {
    name: 'send_chat_message',
    description: 'Send a chat message into a conversation or channel in Lạc Messenger.',
    inputSchema: {
      type: 'object',
      properties: {
        conversation_id: { type: 'string', description: 'Target conversation or channel ULID' },
        content: { type: 'string', description: 'Message markdown content' },
        parent_message_id: { type: 'string', description: 'Optional parent message ULID for threaded replies' }
      },
      required: ['conversation_id', 'content']
    }
  },
  {
    name: 'list_chat_messages',
    description: 'List recent messages in a conversation or channel.',
    inputSchema: {
      type: 'object',
      properties: {
        conversation_id: { type: 'string', description: 'Target conversation or channel ULID' },
        limit: { type: 'number', description: 'Max messages to return (default 50)' }
      },
      required: ['conversation_id']
    }
  },
  {
    name: 'query_base_records',
    description: 'Query Smart Base records through a view (applies the view\'s saved filter + sort).',
    inputSchema: {
      type: 'object',
      properties: {
        view_id: { type: 'string', description: 'Smart Base View ULID' },
        limit: { type: 'number', description: 'Max records to return (default 200)' }
      },
      required: ['view_id']
    }
  },
  {
    name: 'create_base_record',
    description: 'Insert a new record/row into a Lạc Smart Base table.',
    inputSchema: {
      type: 'object',
      properties: {
        table_id: { type: 'string', description: 'Smart Base Table ULID' },
        fields: { type: 'object', description: 'Field values mapping' }
      },
      required: ['table_id', 'fields']
    }
  },
  {
    name: 'get_table_schema',
    description: 'Fetch the field/column schema of a Smart Base table.',
    inputSchema: {
      type: 'object',
      properties: {
        table_id: { type: 'string', description: 'Smart Base Table ULID' }
      },
      required: ['table_id']
    }
  },
  {
    name: 'schedule_meeting',
    description: 'Create and schedule a new LiveKit video/audio meeting room.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Meeting title' },
        start_time: { type: 'string', description: 'ISO 8601 meeting start timestamp' }
      },
      required: ['title']
    }
  },
  {
    name: 'list_meetings',
    description: 'List scheduled and past LiveKit meeting rooms.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Max meetings to return (default 50)' }
      }
    }
  }
];

function buildUrl(apiUrl: string, path: string, query?: Record<string, string | number | undefined>): string {
  const url = new URL(path.replace(/^\//, ''), apiUrl.endsWith('/') ? apiUrl : `${apiUrl}/`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

async function callApi(
  ctx: ToolContext,
  path: string,
  init: { method?: string; query?: Record<string, string | number | undefined>; body?: unknown } = {}
): Promise<unknown> {
  const url = buildUrl(ctx.apiUrl, path, init.query);
  const res = await fetch(url, {
    method: init.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(ctx.botToken ? { Authorization: `Bearer ${ctx.botToken}` } : {})
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined
  });

  const rawText = await res.text();
  let parsed: unknown = null;
  try {
    parsed = rawText ? JSON.parse(rawText) : null;
  } catch {
    parsed = rawText;
  }

  if (!res.ok) {
    const message =
      parsed && typeof parsed === 'object' && parsed !== null && 'error' in parsed
        ? JSON.stringify((parsed as { error: unknown }).error)
        : `HTTP ${res.status}`;
    throw new Error(`API request failed (${res.status}): ${message}`);
  }

  // Envelope is { data, meta } per API convention.
  if (parsed && typeof parsed === 'object' && parsed !== null && 'data' in parsed) {
    return (parsed as { data: unknown }).data;
  }
  return parsed;
}

export async function executeTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ToolContext
): Promise<ToolCallResult> {
  try {
    let data: unknown;

    switch (name) {
      case 'search_docs': {
        const query = String(args.query ?? '');
        const limit = typeof args.limit === 'number' ? args.limit : 10;
        const hits = await callApi(ctx, '/search', { query: { q: query } });
        const list = Array.isArray(hits) ? hits.slice(0, limit) : hits;
        data = { results: list };
        break;
      }

      case 'read_doc': {
        const documentId = String(args.document_id ?? '');
        data = await callApi(ctx, `/documents/${encodeURIComponent(documentId)}`);
        break;
      }

      case 'send_chat_message': {
        const conversationId = String(args.conversation_id ?? '');
        const body: Record<string, unknown> = { content: args.content };
        if (args.parent_message_id) body.parent_message_id = args.parent_message_id;
        data = await callApi(ctx, `/conversations/${encodeURIComponent(conversationId)}/messages`, {
          method: 'POST',
          body
        });
        break;
      }

      case 'list_chat_messages': {
        const conversationId = String(args.conversation_id ?? '');
        const limit = typeof args.limit === 'number' ? args.limit : 50;
        data = await callApi(ctx, `/conversations/${encodeURIComponent(conversationId)}/messages`, {
          query: { limit }
        });
        break;
      }

      case 'query_base_records': {
        const viewId = String(args.view_id ?? '');
        const limit = typeof args.limit === 'number' ? args.limit : 200;
        data = await callApi(ctx, `/views/${encodeURIComponent(viewId)}/records`, { query: { limit } });
        break;
      }

      case 'create_base_record': {
        const tableId = String(args.table_id ?? '');
        data = await callApi(ctx, `/tables/${encodeURIComponent(tableId)}/records`, {
          method: 'POST',
          body: { data: args.fields ?? {} }
        });
        break;
      }

      case 'get_table_schema': {
        const tableId = String(args.table_id ?? '');
        data = await callApi(ctx, `/tables/${encodeURIComponent(tableId)}/fields`);
        break;
      }

      case 'schedule_meeting': {
        const body: Record<string, unknown> = { title: args.title };
        if (args.start_time) body.start_time = args.start_time;
        data = await callApi(ctx, '/meetings', { method: 'POST', body });
        break;
      }

      case 'list_meetings': {
        const limit = typeof args.limit === 'number' ? args.limit : 50;
        data = await callApi(ctx, '/meetings', { query: { limit } });
        break;
      }

      default:
        return { isError: true, text: `Unknown tool: ${name}` };
    }

    return { isError: false, text: JSON.stringify({ status: 'success', tool: name, data }) };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      isError: true,
      text: JSON.stringify({ status: 'error', tool: name, message })
    };
  }
}
