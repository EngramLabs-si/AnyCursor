'use strict';

/**
 * OpenAI-compatible local gateway surface for Grok Build 3.34+ private
 * inference (CURSOR_PRIVATE_INFERENCE_* / config.toml). Inbound protocol
 * translation only: every request resolves to an AnyCursor model and is sent
 * through the existing provider adapters (OpenAI, Anthropic, Google, Azure,
 * Bedrock).
 */

const crypto = require('crypto');
const providers = require('../providers');

function id(prefix) {
  return `${prefix}_${crypto.randomBytes(12).toString('hex')}`;
}

function readJson(req, limit = 32 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('request body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch (_) {
        reject(Object.assign(new Error('invalid JSON body'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function logFailure(context, error) {
  const detail = error && error.stack ? error.stack : String(error);
  console.error(`[anycursor:v1] ${context}: ${detail}`);
}

function sendJson(res, status, value) {
  const body = Buffer.from(JSON.stringify(value), 'utf8');
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': body.length,
    'cache-control': 'no-store',
  });
  res.end(body);
}

function openSse(res) {
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
}

function sse(res, event, data) {
  if (res.writableEnded || res.destroyed) return;
  if (event) res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function findModel(registry, modelId) {
  if (!registry || !modelId) return null;
  const resolved = registry.resolve(String(modelId));
  return resolved && resolved.route === 'byok' ? resolved.model : null;
}

function providerExtras(config, model) {
  const provider = (config && config.providers && config.providers[model.provider]) || {};
  return {
    version: model.version || provider.version || '',
    deployment: model.deployment || provider.deployment || '',
    apiVersion: model.apiVersion || provider.apiVersion || '',
    baseOverride: model.api === 'openai-compatible' ? (provider.baseUrl || undefined) : undefined,
  };
}

function contentPartsToCanonical(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return content == null ? '' : String(content);
  const parts = [];
  for (const part of content) {
    if (typeof part === 'string') { parts.push({ type: 'text', text: part }); continue; }
    if (!part || typeof part !== 'object') continue;
    const type = String(part.type || '');
    if (type === 'input_text' || type === 'output_text' || type === 'text') {
      parts.push({ type: 'text', text: String(part.text || '') });
    } else if (type === 'input_image' || type === 'image_url') {
      let url = part.image_url;
      if (url && typeof url === 'object') url = url.url;
      if (typeof url === 'string' && url) parts.push({ type: 'image_url', image_url: { url } });
    } else if (type === 'refusal') {
      parts.push({ type: 'text', text: String(part.refusal || '') });
    }
  }
  if (parts.length && parts.every((p) => p.type === 'text')) {
    return parts.map((p) => p.text).join('');
  }
  return parts;
}

function responsesInputToMessages(body) {
  const messages = [];
  if (body.instructions) messages.push({ role: 'system', content: String(body.instructions) });
  const pushMessage = (role, content) => {
    const mapped = role === 'developer' ? 'system' : role;
    messages.push({ role: mapped || 'user', content: contentPartsToCanonical(content) });
  };
  if (typeof body.input === 'string') {
    pushMessage('user', body.input);
    return messages;
  }
  for (const item of Array.isArray(body.input) ? body.input : []) {
    if (!item) continue;
    if (typeof item === 'string') { pushMessage('user', item); continue; }
    const type = item.type;
    if (type === 'function_call') {
      const last = messages[messages.length - 1];
      const call = {
        id: item.call_id || item.id || id('call'),
        type: 'function',
        function: { name: item.name || 'tool', arguments: typeof item.arguments === 'string' ? item.arguments : JSON.stringify(item.arguments || {}) },
      };
      if (last && last.role === 'assistant' && Array.isArray(last.tool_calls) && last.content == null) {
        last.tool_calls.push(call);
      } else {
        messages.push({ role: 'assistant', content: null, tool_calls: [call] });
      }
      continue;
    }
    if (type === 'function_call_output') {
      const output = typeof item.output === 'string' ? item.output : JSON.stringify(item.output || '');
      messages.push({ role: 'tool', tool_call_id: item.call_id || '', content: output });
      continue;
    }
    if (type === 'reasoning' || type === 'item_reference') continue;
    if (item.role) {
      pushMessage(item.role, item.content);
      continue;
    }
    if (type === 'message' && item.role) {
      pushMessage(item.role, item.content);
    }
  }
  return messages;
}

function responsesToolsToCanonical(tools) {
  const out = [];
  for (const tool of Array.isArray(tools) ? tools : []) {
    if (!tool || typeof tool !== 'object') continue;
    if (tool.type && tool.type !== 'function') continue;
    const fn = tool.function || tool;
    if (!fn.name) continue;
    out.push({
      type: 'function',
      function: {
        name: fn.name,
        description: fn.description || '',
        parameters: fn.parameters || { type: 'object', properties: {} },
      },
    });
  }
  return out;
}

function normalizeToolCalls(result) {
  return ((result && result.toolCalls) || []).map((call, index) => ({
    id: call.id || id('call'),
    name: call.name || (call.function && call.function.name) || 'tool',
    arguments: typeof call.arguments === 'string'
      ? call.arguments
      : JSON.stringify(call.arguments !== undefined ? call.arguments : ((call.function && call.function.arguments) || {})),
    index,
  }));
}

function providerRequest(model, options, config, body) {
  const extras = providerExtras(config, model);
  const effort = (body.reasoning && body.reasoning.effort)
    || body.reasoning_effort
    || (model.effort ? model.effort.default : undefined);
  return {
    modelId: model.model,
    apiKey: (options && options.apiKey) || '',
    baseUrl: (options && options.baseUrl) || '',
    endpoint: (options && options.endpoint) || '',
    conversationId: body.conversation_id || body.previous_response_id || '',
    runId: id('run'),
    messages: body.messages,
    tools: body.tools || [],
    maxOutput: Number(body.max_output_tokens || body.max_tokens || model.maxOutput) || model.maxOutput,
    effort,
    reasoningEffortField: (model.effort && model.effort.requestField) || 'reasoning_effort',
    context: body.context,
    fast: body.fast === true,
    headers: (options && options.headers) || {},
    region: (options && options.region) || '',
    accessKeyId: (options && options.accessKeyId) || '',
    secretAccessKey: (options && options.secretAccessKey) || '',
    sessionToken: (options && options.sessionToken) || '',
    version: extras.version,
    deployment: extras.deployment,
    apiVersion: extras.apiVersion,
    baseOverride: extras.baseOverride,
  };
}

function modelList(registry) {
  const now = Math.floor(Date.now() / 1000);
  return ((registry && registry.models) || []).map((model) => ({
    id: model.id,
    object: 'model',
    created: now,
    owned_by: model.provider || 'anycursor',
    display_name: model.displayName,
    context_length: model.contextWindow,
    max_output_tokens: model.maxOutput,
    api_types: ['responses', 'chat_completions'],
    capabilities: {
      supports_tool_use: model.capabilities ? model.capabilities.tools === true : false,
      supports_streaming: true,
      supports_vision: model.capabilities ? model.capabilities.vision === true : false,
      supports_reasoning: model.capabilities ? model.capabilities.reasoning === true : false,
      output_modalities: ['text'],
    },
  }));
}

async function handleModels(req, res, ctx) {
  if (!ctx.allowed) return sendJson(res, 401, { error: { message: 'unauthorized', type: 'authentication_error' } });
  sendJson(res, 200, { object: 'list', data: modelList(ctx.registry) });
}

function responseObject(responseId, modelId, output, usage, status) {
  return {
    id: responseId,
    object: 'response',
    created_at: Math.floor(Date.now() / 1000),
    status: status || 'completed',
    model: modelId,
    output,
    usage,
    parallel_tool_calls: true,
    tool_choice: 'auto',
    tools: [],
  };
}

async function handleResponses(req, res, ctx) {
  if (!ctx.allowed) return sendJson(res, 401, { error: { message: 'unauthorized', type: 'authentication_error' } });
  const body = await readJson(req);
  const model = findModel(ctx.registry, body.model);
  if (!model) return sendJson(res, 404, { error: { message: `model "${body.model}" is not configured in AnyCursor`, type: 'invalid_request_error' } });
  const options = ctx.prepare(model);
  if (!options) return sendJson(res, 503, { error: { message: `provider for ${model.provider} is not configured`, type: 'server_error' } });
  const adapter = providers.getAdapter(model.api);
  const stream = body.stream === true;
  const responseId = id('resp');
  const messages = responsesInputToMessages(body);
  const tools = responsesToolsToCanonical(body.tools);
  const abort = new AbortController();
  req.on('close', () => { if (!res.writableEnded) abort.abort(); });
  const request = providerRequest(model, options, ctx.config, { ...body, messages, tools });

  if (!stream) {
    const result = await adapter.streamChat(request, async () => {}, abort.signal);
    const toolCalls = normalizeToolCalls(result);
    const text = (result && result.text) || '';
    const output = [];
    if (text) {
      output.push({
        id: id('msg'), type: 'message', status: 'completed', role: 'assistant',
        content: [{ type: 'output_text', text, annotations: [] }],
      });
    }
    for (const call of toolCalls) {
      output.push({ id: id('fc'), type: 'function_call', status: 'completed', call_id: call.id, name: call.name, arguments: call.arguments });
    }
    const tokensIn = Math.ceil(JSON.stringify(messages).length / 4);
    const tokensOut = Math.ceil((text.length + toolCalls.reduce((n, c) => n + c.arguments.length, 0)) / 4);
    const usage = { input_tokens: tokensIn, output_tokens: tokensOut, total_tokens: tokensIn + tokensOut };
    return sendJson(res, 200, responseObject(responseId, model.id, output, usage));
  }

  openSse(res);
  const usage = { input_tokens: 0, output_tokens: 0, total_tokens: 0 };
  sse(res, 'response.created', { type: 'response.created', response: responseObject(responseId, model.id, [], usage, 'in_progress') });
  let textItemAdded = false;
  let textItemId = null;
  let text = '';
  const toolResults = [];
  try {
    const result = await adapter.streamChat(request, async (event) => {
      if (!event || event.kind !== 'text' || !event.text) return;
      if (!textItemAdded) {
        textItemAdded = true;
        textItemId = id('msg');
        sse(res, 'response.output_item.added', {
          type: 'response.output_item.added', output_index: 0,
          item: { id: textItemId, type: 'message', status: 'in_progress', role: 'assistant', content: [] },
        });
        sse(res, 'response.content_part.added', {
          type: 'response.content_part.added', item_id: textItemId, output_index: 0, content_index: 0,
          part: { type: 'output_text', text: '', annotations: [] },
        });
      }
      text += event.text;
      sse(res, 'response.output_text.delta', {
        type: 'response.output_text.delta', item_id: textItemId, output_index: 0, content_index: 0, delta: event.text,
      });
    }, abort.signal);
    toolResults.push(...normalizeToolCalls(result));
    const output = [];
    if (textItemAdded) {
      sse(res, 'response.output_text.done', { type: 'response.output_text.done', item_id: textItemId, output_index: 0, content_index: 0, text });
      sse(res, 'response.content_part.done', {
        type: 'response.content_part.done', item_id: textItemId, output_index: 0, content_index: 0,
        part: { type: 'output_text', text, annotations: [] },
      });
      const msg = { id: textItemId, type: 'message', status: 'completed', role: 'assistant', content: [{ type: 'output_text', text, annotations: [] }] };
      sse(res, 'response.output_item.done', { type: 'response.output_item.done', output_index: 0, item: msg });
      output.push(msg);
    }
    let index = output.length;
    for (const call of toolResults) {
      const itemId = id('fc');
      sse(res, 'response.output_item.added', {
        type: 'response.output_item.added', output_index: index,
        item: { id: itemId, type: 'function_call', status: 'in_progress', call_id: call.id, name: call.name, arguments: '' },
      });
      sse(res, 'response.function_call_arguments.delta', {
        type: 'response.function_call_arguments.delta', item_id: itemId, output_index: index, delta: call.arguments,
      });
      sse(res, 'response.function_call_arguments.done', {
        type: 'response.function_call_arguments.done', item_id: itemId, output_index: index, arguments: call.arguments,
      });
      const item = { id: itemId, type: 'function_call', status: 'completed', call_id: call.id, name: call.name, arguments: call.arguments };
      sse(res, 'response.output_item.done', { type: 'response.output_item.done', output_index: index, item });
      output.push(item);
      index += 1;
    }
    usage.input_tokens = Math.ceil(JSON.stringify(messages).length / 4);
    usage.output_tokens = Math.ceil((text.length + toolResults.reduce((n, c) => n + c.arguments.length, 0)) / 4);
    usage.total_tokens = usage.input_tokens + usage.output_tokens;
    sse(res, 'response.completed', { type: 'response.completed', response: responseObject(responseId, model.id, output, usage) });
    res.end();
  } catch (error) {
    logFailure('responses stream failed', error);
    sse(res, 'response.failed', {
      type: 'response.failed',
      response: { ...responseObject(responseId, model.id, [], usage, 'failed'), error: { code: 'server_error', message: 'internal server error' } },
    });
    res.end();
  }
}

function chatMessagesToCanonical(messages) {
  return (Array.isArray(messages) ? messages : []).map((message) => {
    const out = { role: message.role || 'user', content: contentPartsToCanonical(message.content) };
    if (message.name) out.name = message.name;
    if (message.tool_call_id) out.tool_call_id = message.tool_call_id;
    if (Array.isArray(message.tool_calls)) out.tool_calls = message.tool_calls;
    return out;
  });
}

async function handleChatCompletions(req, res, ctx) {
  if (!ctx.allowed) return sendJson(res, 401, { error: { message: 'unauthorized', type: 'authentication_error' } });
  const body = await readJson(req);
  const model = findModel(ctx.registry, body.model);
  if (!model) return sendJson(res, 404, { error: { message: `model "${body.model}" is not configured in AnyCursor`, type: 'invalid_request_error' } });
  const options = ctx.prepare(model);
  if (!options) return sendJson(res, 503, { error: { message: `provider for ${model.provider} is not configured`, type: 'server_error' } });
  const adapter = providers.getAdapter(model.api);
  const messages = chatMessagesToCanonical(body.messages);
  const tools = (Array.isArray(body.tools) ? body.tools : []).map((tool) => {
    if (tool && tool.function) return tool;
    return { type: 'function', function: { name: tool.name, description: tool.description || '', parameters: tool.parameters || { type: 'object', properties: {} } } };
  }).filter((tool) => tool.function && tool.function.name);
  const abort = new AbortController();
  req.on('close', () => { if (!res.writableEnded) abort.abort(); });
  const request = providerRequest(model, options, ctx.config, {
    ...body,
    messages,
    tools,
    max_output_tokens: body.max_tokens,
  });
  const completionId = id('chatcmpl');
  const created = Math.floor(Date.now() / 1000);
  const stream = body.stream === true;
  if (!stream) {
    const result = await adapter.streamChat(request, async () => {}, abort.signal);
    const toolCalls = normalizeToolCalls(result);
    const text = (result && result.text) || '';
    const message = toolCalls.length
      ? { role: 'assistant', content: text || null, tool_calls: toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.arguments } })) }
      : { role: 'assistant', content: text };
    const tokensIn = Math.ceil(JSON.stringify(messages).length / 4);
    const tokensOut = Math.ceil((text.length + toolCalls.reduce((n, c) => n + c.arguments.length, 0)) / 4);
    return sendJson(res, 200, {
      id: completionId,
      object: 'chat.completion',
      created,
      model: model.id,
      choices: [{ index: 0, message, finish_reason: toolCalls.length ? 'tool_calls' : 'stop' }],
      usage: { prompt_tokens: tokensIn, completion_tokens: tokensOut, total_tokens: tokensIn + tokensOut },
    });
  }
  openSse(res);
  const chunk = (delta, finish) => sse(res, null, {
    id: completionId,
    object: 'chat.completion.chunk',
    created,
    model: model.id,
    choices: [{ index: 0, delta, finish_reason: finish || null }],
  });
  chunk({ role: 'assistant', content: '' });
  let text = '';
  try {
    const result = await adapter.streamChat(request, async (event) => {
      if (!event || event.kind !== 'text' || !event.text) return;
      text += event.text;
      chunk({ content: event.text });
    }, abort.signal);
    const toolCalls = normalizeToolCalls(result);
    for (let i = 0; i < toolCalls.length; i++) {
      const call = toolCalls[i];
      chunk({ tool_calls: [{ index: i, id: call.id, type: 'function', function: { name: call.name, arguments: call.arguments } }] });
    }
    chunk({}, toolCalls.length ? 'tool_calls' : 'stop');
    res.end();
  } catch (error) {
    logFailure('chat completions stream failed', error);
    sse(res, null, { error: { message: 'internal server error', type: 'server_error' } });
    res.end();
  }
  void text;
}

async function handle(req, res, ctx) {
  try {
    if (ctx.pathname === '/v1/models' || ctx.pathname === '/v1/responses' || ctx.pathname === '/v1/chat/completions') {
      console.log(`[anycursor:v1] ${req.method} ${ctx.pathname}`);
    }
    if (ctx.pathname === '/v1/models' && (req.method === 'GET' || req.method === 'HEAD')) {
      return await handleModels(req, res, ctx);
    }
    if (ctx.pathname === '/v1/responses' && req.method === 'POST') {
      return await handleResponses(req, res, ctx);
    }
    if (ctx.pathname === '/v1/chat/completions' && req.method === 'POST') {
      return await handleChatCompletions(req, res, ctx);
    }
    sendJson(res, 404, { error: { message: `unknown endpoint: ${req.method} ${ctx.pathname}`, type: 'invalid_request_error' } });
  } catch (error) {
    const status = error && error.status === 413 ? 413 : (error && error.status === 400 ? 400 : 500);
    const message = status === 413 ? 'request body too large' : (status === 400 ? 'invalid request body' : 'internal server error');
    if (status >= 500) logFailure('request failed', error);
    if (!res.headersSent) {
      sendJson(res, status, { error: { message, type: status >= 500 ? 'server_error' : 'invalid_request_error' } });
    } else {
      try { res.end(); } catch (_) { /* ignore */ }
    }
  }
  return true;
}

module.exports = {
  handle,
  responsesInputToMessages,
  responsesToolsToCanonical,
  modelList,
};
