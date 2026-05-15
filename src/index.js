import { Hono } from 'hono';
import { cors } from 'hono/cors';

const app = new Hono({ strict: false }).basePath('/api-response-cost-analyzer');
app.use('*', cors());

// ─── Pricing Models ─────────────────────────────────────────
const MODEL_PRICING = {
  'gpt-4': { inputCost: 0.03, outputCost: 0.06, displayName: 'GPT-4' },
  'gpt-4o': { inputCost: 0.005, outputCost: 0.015, displayName: 'GPT-4o' },
  'gpt-3.5-turbo': { inputCost: 0.0005, outputCost: 0.0015, displayName: 'GPT-3.5 Turbo' },
  'claude-3-opus': { inputCost: 0.015, outputCost: 0.075, displayName: 'Claude 3 Opus' },
  'claude-3.5-sonnet': { inputCost: 0.003, outputCost: 0.015, displayName: 'Claude 3.5 Sonnet' },
  'gemini-1.5-pro': { inputCost: 0.00125, outputCost: 0.005, displayName: 'Gemini 1.5 Pro' },
  'gemini-2.0-flash': { inputCost: 0.000075, outputCost: 0.0003, displayName: 'Gemini 2.0 Flash' },
};

// ─── Utility Functions ───────────────────────────────────────
function estimateTokens(content) {
  let contentStr = typeof content === 'string' ? content : JSON.stringify(content);
  return Math.ceil(contentStr.length / 3.8);
}

function calculateTokenCost(tokens, inputTokens, model) {
  const pricing = MODEL_PRICING[model] || MODEL_PRICING['gpt-4'];
  const inputCost = (inputTokens / 1000) * pricing.inputCost;
  const outputCost = ((tokens - inputTokens) / 1000) * pricing.outputCost;
  return {
    inputTokens,
    outputTokens: tokens - inputTokens,
    inputCost: parseFloat(inputCost.toFixed(6)),
    outputCost: parseFloat(outputCost.toFixed(6)),
    totalCost: parseFloat((inputCost + outputCost).toFixed(6)),
  };
}

function analyzeResponse(content) {
  const contentStr = typeof content === 'string' ? content : JSON.stringify(content);
  const bytes = new Blob([contentStr]).size;
  const lines = contentStr.split('\n').length;
  const words = contentStr.split(/\s+/).length;
  const tokens = estimateTokens(contentStr);

  return {
    size: { bytes, kilobytes: (bytes / 1024).toFixed(2) },
    structure: { lines, words, estimatedTokens: tokens },
    contentType: typeof content === 'string' ? 'text' : 'json',
  };
}

function getOptimizationSuggestions(analysis, tokens) {
  const suggestions = [];

  if (tokens > 50000) suggestions.push('Consider paginating large responses');
  if (analysis.structure.lines > 1000) suggestions.push('Response exceeds 1000 lines; consider streaming');

  const jsonSize = typeof analysis === 'string' ? 0 : JSON.stringify(analysis).length;
  if (jsonSize > bytes / 2) suggestions.push('JSON overhead is significant; consider protocol buffers');

  return suggestions;
}

// ─── Info & Health ──────────────────────────────────────────
app.get('/', (c) => {
  return c.json({
    name: 'API Response Cost Analyzer',
    version: '1.0.0',
    description: 'Real-time API response cost analysis for GPT-4, Claude, Gemini, and other models',
    endpoints: {
      analyze: 'POST /api/v1/analyze',
      estimate: 'POST /api/v1/estimate',
      compare: 'POST /api/v1/compare',
      optimize: 'POST /api/v1/optimize',
      health: 'GET /health',
      mcp: 'POST /mcp',
    },
    models: Object.keys(MODEL_PRICING).map((k) => ({
      id: k,
      name: MODEL_PRICING[k].displayName,
    })),
  });
});

app.get('/health', (c) => {
  return c.json({ status: 'ok', service: 'api-response-cost-analyzer-worker', version: '1.0.0' });
});

app.get('/version', (c) => {
  return c.json({
    service: 'api-response-cost-analyzer-worker',
    version: '1.0.0',
    route: '/api-response-cost-analyzer',
    runtime: 'cloudflare-workers',
    endpoints_exposed: ['/', '/health', '/version', '/openapi.json', '/api/v1/*', '/mcp'],
    built_at: new Date().toISOString(),
  });
});

app.get('/openapi.json', (c) => {
  return c.json({
    openapi: '3.1.0',
    info: {
      title: 'API Response Cost Analyzer',
      version: '1.0.0',
      description: 'Real-time API response cost analysis and comparison',
      contact: { name: 'lazymac', url: 'https://api.lazy-mac.com/' },
      license: { name: 'MIT' },
    },
    servers: [{ url: 'https://api.lazy-mac.com/api-response-cost-analyzer' }],
    paths: {
      '/api/v1/analyze': { post: { summary: 'Analyze response size and token count' } },
      '/api/v1/estimate': { post: { summary: 'Estimate cost for specific model' } },
      '/api/v1/compare': { post: { summary: 'Compare costs across multiple models' } },
      '/api/v1/optimize': { post: { summary: 'Get payload optimization suggestions' } },
      '/health': { get: { summary: 'Health check' } },
      '/mcp': { post: { summary: 'MCP JSON-RPC 2.0 endpoint' } },
    },
  });
});

// ─── REST API v1 Routes ──────────────────────────────────────
app.post('/api/v1/analyze', async (c) => {
  try {
    const { content } = await c.req.json();
    if (!content) return c.json({ error: 'Missing content field' }, 400);

    const analysis = analyzeResponse(content);
    return c.json({
      analysis,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return c.json({ error: err.message }, 400);
  }
});

app.post('/api/v1/estimate', async (c) => {
  try {
    const { content, model = 'gpt-4', input_tokens } = await c.req.json();
    if (!content) return c.json({ error: 'Missing content field' }, 400);
    if (!MODEL_PRICING[model]) return c.json({ error: `Unknown model: ${model}` }, 400);

    const analysis = analyzeResponse(content);
    const tokens = analysis.structure.estimatedTokens;
    const inputTokens = input_tokens || Math.ceil(tokens * 0.3);

    const cost = calculateTokenCost(tokens, inputTokens, model);
    return c.json({
      model: MODEL_PRICING[model].displayName,
      analysis,
      cost,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return c.json({ error: err.message }, 400);
  }
});

app.post('/api/v1/compare', async (c) => {
  try {
    const { content, input_tokens, models } = await c.req.json();
    if (!content) return c.json({ error: 'Missing content field' }, 400);

    const analysis = analyzeResponse(content);
    const tokens = analysis.structure.estimatedTokens;
    const inputTokens = input_tokens || Math.ceil(tokens * 0.3);

    const modelsToCompare = models || Object.keys(MODEL_PRICING);
    const comparisons = modelsToCompare.map((model) => {
      if (!MODEL_PRICING[model]) return null;
      const cost = calculateTokenCost(tokens, inputTokens, model);
      return {
        model: MODEL_PRICING[model].displayName,
        ...cost,
      };
    }).filter(Boolean);

    const cheapest = comparisons.reduce((a, b) => (a.totalCost < b.totalCost ? a : b));
    const expensive = comparisons.reduce((a, b) => (a.totalCost > b.totalCost ? a : b));

    return c.json({
      analysis,
      comparisons: comparisons.sort((a, b) => a.totalCost - b.totalCost),
      summary: {
        cheapest: cheapest.model,
        expensive: expensive.model,
        savings: parseFloat((expensive.totalCost - cheapest.totalCost).toFixed(6)),
      },
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return c.json({ error: err.message }, 400);
  }
});

app.post('/api/v1/optimize', async (c) => {
  try {
    const { content } = await c.req.json();
    if (!content) return c.json({ error: 'Missing content field' }, 400);

    const analysis = analyzeResponse(content);
    const tokens = analysis.structure.estimatedTokens;

    const suggestions = getOptimizationSuggestions(analysis, tokens);
    const baselineModel = 'gpt-4';
    const baselineCost = calculateTokenCost(tokens, Math.ceil(tokens * 0.3), baselineModel);

    const optimizedTokens = Math.ceil(tokens * 0.7);
    const optimizedCost = calculateTokenCost(optimizedTokens, Math.ceil(optimizedTokens * 0.3), baselineModel);
    const potentialSavings = parseFloat((baselineCost.totalCost - optimizedCost.totalCost).toFixed(6));

    return c.json({
      currentAnalysis: analysis,
      suggestions,
      projections: {
        current: {
          tokens,
          estimatedCost: baselineCost.totalCost,
        },
        optimized: {
          tokens: optimizedTokens,
          estimatedCost: optimizedCost.totalCost,
          reductionPercent: ((1 - optimizedTokens / tokens) * 100).toFixed(1),
        },
        potentialSavings,
      },
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return c.json({ error: err.message }, 400);
  }
});

// ─── MCP Endpoint (JSON-RPC 2.0) ───────────────────────────
const MCP_SERVER_INFO = {
  name: 'api-response-cost-analyzer-mcp',
  version: '1.0.0',
};

const MCP_TOOLS = [
  {
    name: 'analyze_response',
    description: 'Analyze API response content and estimate token count',
    inputSchema: {
      type: 'object',
      properties: {
        content: { type: ['string', 'object'], description: 'API response content' },
      },
      required: ['content'],
    },
  },
  {
    name: 'estimate_cost',
    description: 'Estimate API response cost for a specific LLM model',
    inputSchema: {
      type: 'object',
      properties: {
        content: { type: ['string', 'object'], description: 'API response content' },
        model: { type: 'string', description: 'Model ID (gpt-4, claude-3.5-sonnet, etc)' },
        input_tokens: { type: 'number', description: 'Optional input token count' },
      },
      required: ['content', 'model'],
    },
  },
  {
    name: 'compare_models',
    description: 'Compare API response costs across multiple LLM models',
    inputSchema: {
      type: 'object',
      properties: {
        content: { type: ['string', 'object'], description: 'API response content' },
        input_tokens: { type: 'number', description: 'Optional input token count' },
        models: { type: 'array', items: { type: 'string' }, description: 'Array of model IDs to compare' },
      },
      required: ['content'],
    },
  },
  {
    name: 'optimize_payload',
    description: 'Get optimization suggestions to reduce API response cost',
    inputSchema: {
      type: 'object',
      properties: {
        content: { type: ['string', 'object'], description: 'API response content' },
      },
      required: ['content'],
    },
  },
];

async function handleMcpToolCall(toolName, args) {
  switch (toolName) {
    case 'analyze_response': {
      const analysis = analyzeResponse(args.content);
      return {
        content: [{ type: 'text', text: JSON.stringify(analysis, null, 2) }],
      };
    }

    case 'estimate_cost': {
      const analysis = analyzeResponse(args.content);
      const tokens = analysis.structure.estimatedTokens;
      const inputTokens = args.input_tokens || Math.ceil(tokens * 0.3);
      const cost = calculateTokenCost(tokens, inputTokens, args.model);
      return {
        content: [{ type: 'text', text: JSON.stringify({ model: args.model, analysis, cost }, null, 2) }],
      };
    }

    case 'compare_models': {
      const analysis = analyzeResponse(args.content);
      const tokens = analysis.structure.estimatedTokens;
      const inputTokens = args.input_tokens || Math.ceil(tokens * 0.3);
      const modelsToCompare = args.models || Object.keys(MODEL_PRICING);
      const comparisons = modelsToCompare.map((model) => {
        if (!MODEL_PRICING[model]) return null;
        const cost = calculateTokenCost(tokens, inputTokens, model);
        return { model: MODEL_PRICING[model].displayName, ...cost };
      }).filter(Boolean);
      return {
        content: [{ type: 'text', text: JSON.stringify({ analysis, comparisons }, null, 2) }],
      };
    }

    case 'optimize_payload': {
      const analysis = analyzeResponse(args.content);
      const tokens = analysis.structure.estimatedTokens;
      const suggestions = getOptimizationSuggestions(analysis, tokens);
      return {
        content: [{ type: 'text', text: JSON.stringify({ analysis, suggestions }, null, 2) }],
      };
    }

    default:
      throw new Error(`Unknown tool: ${toolName}`);
  }
}

app.post('/mcp', async (c) => {
  try {
    const body = await c.req.json();
    const { method, id, params } = body;

    switch (method) {
      case 'initialize':
        return c.json({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: '2024-11-05',
            capabilities: { tools: { listChanged: false } },
            serverInfo: MCP_SERVER_INFO,
          },
        });

      case 'tools/list':
        return c.json({
          jsonrpc: '2.0',
          id,
          result: { tools: MCP_TOOLS },
        });

      case 'tools/call': {
        try {
          const result = await handleMcpToolCall(params.name, params.arguments || {});
          return c.json({ jsonrpc: '2.0', id, result });
        } catch (err) {
          return c.json({
            jsonrpc: '2.0',
            id,
            error: { code: -32603, message: err.message },
          });
        }
      }

      default:
        return c.json({
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method not found: ${method}` },
        });
    }
  } catch (err) {
    return c.json({
      jsonrpc: '2.0',
      error: { code: -32700, message: 'Parse error' },
    }, 400);
  }
});

export default app;
