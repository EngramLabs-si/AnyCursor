'use strict';

const modelsDev = require('./models-dev');

const DEFAULT_TIMEOUT_MS = 15000;

function firstString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function positiveNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function positiveInt(value) {
  const number = positiveNumber(value);
  return number ? Math.floor(number) : 0;
}

function capabilityFlag(value) {
  if (typeof value === 'boolean') return value;
  if (value && typeof value === 'object' && typeof value.supported === 'boolean') return value.supported;
  return undefined;
}

function tierId(item) {
  if (typeof item === 'string' || typeof item === 'number') return String(item).trim();
  if (!item || typeof item !== 'object') return '';
  return firstString(item.id, item.value, item.name, item.level, item.effort);
}

function addTiers(out, seen, source) {
  if (!source) return;
  if (typeof source === 'object' && !Array.isArray(source) && source.type === 'effort' && Array.isArray(source.values)) {
    addTiers(out, seen, source.values);
    return;
  }
  if (Array.isArray(source)) {
    for (const item of source) addTiers(out, seen, item);
    return;
  }
  if (source && typeof source === 'object' && Array.isArray(source.values)) {
    addTiers(out, seen, source.values);
    return;
  }
  const id = tierId(source).toLowerCase();
  if (!id || seen.has(id)) return;
  // Toggle entries describe on/off reasoning, not named effort levels.
  if (source && typeof source === 'object' && source.type === 'toggle') return;
  seen.add(id);
  out.push({
    id,
    label: modelsDev.LABELS[id] || id.charAt(0).toUpperCase() + id.slice(1),
    value: id,
  });
}

function extractTiers(raw) {
  const out = [];
  const seen = new Set();
  const capabilities = raw.capabilities && typeof raw.capabilities === 'object' ? raw.capabilities : {};
  const reasoning = capabilities.reasoning;
  for (const source of [
    reasoning && typeof reasoning === 'object' ? reasoning.effort : undefined,
    reasoning && typeof reasoning === 'object' ? reasoning.efforts : undefined,
    raw.reasoning_effort,
    raw.reasoning_efforts,
    raw.supported_reasoning_levels,
    raw.reasoning_levels,
    raw.reasoning_options,
    raw.capabilities && raw.capabilities.reasoning_effort,
    raw.thinking && typeof raw.thinking === 'object' ? raw.thinking.effort : undefined,
  ]) {
    addTiers(out, seen, source);
  }
  return out;
}

function extractCapabilities(raw, tiers) {
  const caps = raw.capabilities && typeof raw.capabilities === 'object' ? raw.capabilities : {};
  const modalities = raw.modalities && Array.isArray(raw.modalities.input)
    ? raw.modalities.input
    : (Array.isArray(raw.input_modalities) ? raw.input_modalities : []);
  const tools = capabilityFlag(caps.tools) ?? (typeof raw.tools === 'boolean' ? raw.tools : undefined)
    ?? (typeof raw.tool_call === 'boolean' ? raw.tool_call : undefined)
    ?? (typeof raw.supports_tool_use === 'boolean' ? raw.supports_tool_use : undefined);
  const explicitReasoning = capabilityFlag(caps.reasoning)
    ?? (typeof raw.reasoning === 'boolean' ? raw.reasoning : undefined)
    ?? (typeof raw.supports_reasoning === 'boolean' ? raw.supports_reasoning : undefined)
    ?? (typeof raw.thinking === 'boolean' ? raw.thinking : undefined);
  const reasoning = explicitReasoning !== undefined ? explicitReasoning : (tiers.length ? true : undefined);
  const visionFlag = capabilityFlag(caps.vision)
    ?? (typeof raw.vision === 'boolean' ? raw.vision : undefined)
    ?? (typeof raw.attachment === 'boolean' ? raw.attachment : undefined);
  const vision = visionFlag !== undefined
    ? visionFlag
    : (modalities.length ? modalities.some((item) => /^image(\/|$)/i.test(String(item || ''))) : undefined);
  const cost = raw.cost && typeof raw.cost === 'object' ? raw.cost : {};
  const costPresent = raw.cost != null || raw.pricing != null;
  const cacheFlag = capabilityFlag(caps.cache);
  const cache = cacheFlag !== undefined
    ? cacheFlag
    : (costPresent ? Boolean(cost.cache_read != null || cost.cache_write != null || cost.cacheRead != null || cost.cacheWrite != null
      || (cost.text && cost.text.input && cost.text.input.cache)) : undefined);
  const streamingFlag = capabilityFlag(caps.streaming)
    ?? (typeof raw.streaming === 'boolean' ? raw.streaming : undefined)
    ?? (typeof raw.supports_streaming === 'boolean' ? raw.supports_streaming : undefined);
  const out = {};
  if (tools !== undefined) out.tools = tools;
  if (vision !== undefined) out.vision = vision;
  if (reasoning !== undefined) out.reasoning = reasoning;
  if (streamingFlag !== undefined) out.streaming = streamingFlag;
  if (cache !== undefined) out.cache = cache;
  return out;
}

function extractPricing(raw) {
  const cost = raw.cost && typeof raw.cost === 'object' ? raw.cost : {};
  const pricing = raw.pricing && typeof raw.pricing === 'object' ? raw.pricing : {};
  const text = cost.text && typeof cost.text === 'object' ? cost.text : {};
  const numericCost = typeof raw.cost === 'number' ? raw.cost : (typeof raw.price === 'number' ? raw.price : 0);
  const input = positiveNumber(text.input && text.input.price)
    || positiveNumber(cost.input && typeof cost.input === 'object' ? cost.input.price : cost.input)
    || positiveNumber(pricing.input)
    || positiveNumber(numericCost);
  const output = positiveNumber(text.output && text.output.price)
    || positiveNumber(cost.output && typeof cost.output === 'object' ? cost.output.price : cost.output)
    || positiveNumber(pricing.output)
    || (typeof raw.cost === 'number' ? positiveNumber(raw.cost) : 0);
  const cacheRead = positiveNumber(text.input && text.input.cache && text.input.cache.read)
    || positiveNumber(cost.cache_read) || positiveNumber(cost.cacheRead) || positiveNumber(pricing.cacheRead);
  const cacheWrite = positiveNumber(cost.cache_write) || positiveNumber(cost.cacheWrite) || positiveNumber(pricing.cacheWrite);
  return { input, output, cacheRead, cacheWrite };
}

function normalizeUpstreamModel(raw, api) {
  if (!raw || typeof raw !== 'object') return null;
  let id = firstString(raw.id, raw.model, raw.name, raw.slug);
  if (!id) return null;
  if (api === 'google') id = id.replace(/^models\//, '');
  const name = firstString(raw.name, raw.display_name, raw.displayName, raw.title, id);
  const description = firstString(raw.description, raw.desc, raw.summary);
  const contextWindow = positiveInt(
    (raw.limit && raw.limit.context)
    ?? raw.context_length ?? raw.contextLength ?? raw.context_window ?? raw.contextWindow
    ?? raw.max_context_length ?? raw.max_input_tokens ?? raw.inputTokenLimit
    ?? (raw.capabilities && raw.capabilities.context_length)
    ?? (raw.top_provider && raw.top_provider.context_length),
  );
  const maxOutput = positiveInt(
    (raw.limit && raw.limit.output)
    ?? raw.max_output_tokens ?? raw.maxOutput ?? raw.maxOutputTokens ?? raw.outputTokenLimit
    ?? (raw.capabilities && raw.capabilities.max_output_tokens)
    ?? (raw.top_provider && raw.top_provider.max_completion_tokens),
  );
  const canonicalId = firstString(raw.canonical_id, raw.canonicalId, raw.canonical);
  const family = firstString(raw.family, raw.model_family);
  const tiers = extractTiers(raw);
  const pricing = extractPricing(raw);
  const pricingKnown = raw.cost != null
    || raw.pricing != null
    || raw.price != null
    || raw.input_price != null
    || raw.output_price != null;
  const pricingZero = pricingKnown
    && [pricing.input, pricing.output, pricing.cacheRead, pricing.cacheWrite].every((value) => value <= 0);
  const explicitFree = raw.free === true || raw.is_free === true || raw.isFree === true
    || (raw.pricing && typeof raw.pricing === 'object' && raw.pricing.free === true)
    || raw.cost === 0 || raw.price === 0;
  const freeName = /(?:^|[^a-z0-9])free(?:$|[^a-z0-9])/i.test(`${id} ${name} ${canonicalId}`);
  return {
    id,
    name,
    description,
    canonicalId,
    family,
    releaseDate: firstString(raw.release_date, raw.releaseDate, typeof raw.created === 'string' ? raw.created : ''),
    lastUpdated: firstString(raw.last_updated, raw.lastUpdated),
    contextWindow,
    maxOutput,
    effortTiers: tiers,
    capabilities: extractCapabilities(raw, tiers),
    pricing,
    pricingKnown,
    free: explicitFree || freeName || pricingZero,
  };
}

function effortDefault(tiers) {
  if (!Array.isArray(tiers) || !tiers.length) return '';
  if (tiers.some((tier) => tier.id === 'high')) return 'high';
  return tiers[0].id;
}

function mergeModelMeta(upstream, devMeta) {
  const dev = devMeta || {};
  const devCapabilities = dev.capabilities || {};
  const capabilities = { ...(upstream.capabilities || {}) };
  for (const [key, value] of Object.entries(devCapabilities)) {
    if (capabilities[key] === undefined && value !== undefined) capabilities[key] = value;
  }
  const tiers = upstream.effortTiers && upstream.effortTiers.length
    ? upstream.effortTiers
    : (Array.isArray(dev.effortTiers) ? dev.effortTiers : []);
  const pricing = upstream.pricing && Object.values(upstream.pricing).some((value) => positiveNumber(value) > 0)
    ? upstream.pricing
    : (dev.pricing || upstream.pricing || { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
  const free = upstream.free === true || (upstream.pricingKnown !== true && dev.free === true);
  const upstreamName = upstream.name && upstream.name !== upstream.id ? upstream.name : '';
  const name = upstreamName || dev.name || upstream.name || upstream.id;
  const source = [];
  if (upstream.name || upstream.contextWindow || upstream.maxOutput || (upstream.effortTiers || []).length) source.push('upstream');
  if (dev.name || dev.contextWindow || dev.maxOutput || (dev.effortTiers || []).length) source.push('models.dev');
  const canonicalId = upstream.canonicalId || dev.canonicalId || '';
  const lab = canonicalId.includes('/')
    ? canonicalId.split('/')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '')
    : '';
  return {
    id: upstream.id,
    name,
    description: upstream.description || dev.description || '',
    canonicalId,
    lab,
    family: upstream.family || dev.family || '',
    releaseDate: upstream.releaseDate || dev.releaseDate || '',
    lastUpdated: upstream.lastUpdated || dev.lastUpdated || '',
    contextWindow: upstream.contextWindow || dev.contextWindow || 0,
    maxOutput: upstream.maxOutput || dev.maxOutput || 0,
    effortTiers: tiers,
    effortDefault: effortDefault(tiers),
    capabilities,
    pricing,
    pricingKnown: upstream.pricingKnown === true || dev.pricingKnown === true,
    free,
    source: source.join('+') || 'upstream',
  };
}

function buildModelsRequest(provider, apiKey) {
  const p = provider || {};
  const type = p.type || 'openai-compatible';
  const base = String(p.baseUrl || p.endpoint || '').replace(/\/+$/, '');
  const headers = { accept: 'application/json', ...(p.headers || {}) };
  const lower = new Set(Object.keys(headers).map((key) => key.toLowerCase()));
  const addQuery = (target) => {
    for (const [key, value] of Object.entries(p.query || {})) {
      if (value !== undefined && value !== null && value !== '') target.searchParams.set(key, String(value));
    }
  };

  if (type === 'openai-compatible') {
    if (!base) return { error: 'provider has no baseUrl' };
    if (apiKey && !lower.has('authorization')) headers.authorization = `Bearer ${apiKey}`;
    const url = new URL(`${base}/models`);
    addQuery(url);
    return { url: url.toString(), headers, api: type, endpoint: `${base}/models` };
  }
  if (type === 'anthropic') {
    if (!base) return { error: 'provider has no baseUrl' };
    const root = /\/v1$/i.test(base) ? base : `${base}/v1`;
    if (apiKey && !lower.has('x-api-key') && !lower.has('authorization')) headers['x-api-key'] = apiKey;
    if (!lower.has('anthropic-version')) headers['anthropic-version'] = p.version || '2023-06-01';
    const url = new URL(`${root}/models`);
    url.searchParams.set('limit', '1000');
    addQuery(url);
    return { url: url.toString(), headers, api: type, endpoint: `${root}/models` };
  }
  if (type === 'google') {
    if (!base) return { error: 'provider has no baseUrl' };
    const root = /\/v1(beta)?$/i.test(base) ? base : `${base}/v1beta`;
    if (apiKey && !lower.has('x-goog-api-key') && !lower.has('x-api-key')) headers['x-goog-api-key'] = apiKey;
    const url = new URL(`${root}/models`);
    url.searchParams.set('pageSize', '1000');
    addQuery(url);
    return { url: url.toString(), headers, api: type, endpoint: `${root}/models` };
  }
  return { error: `model listing is not supported for provider type "${type}"` };
}

function parseModelList(json) {
  if (Array.isArray(json)) return json;
  if (!json || typeof json !== 'object') return [];
  if (Array.isArray(json.data)) return json.data;
  if (Array.isArray(json.models)) return json.models;
  if (json.data && typeof json.data === 'object') {
    if (Array.isArray(json.data.data)) return json.data.data;
    if (Array.isArray(json.data.models)) return json.data.models;
  }
  if (json.models && typeof json.models === 'object' && !Array.isArray(json.models)) {
    return Object.entries(json.models).map(([id, entry]) => (
      entry && typeof entry === 'object' ? { id, ...entry } : { id }
    ));
  }
  return [];
}

async function fetchProviderModels(providerName, provider, apiKey, options = {}) {
  const request = buildModelsRequest(provider, apiKey);
  if (request.error) {
    return { ok: false, error: request.error, models: [], endpoint: '' };
  }
  const fetchImpl = options.fetchImpl || fetch;
  const timeout = options.timeoutMs || DEFAULT_TIMEOUT_MS;
  const signal = options.signal || AbortSignal.timeout(timeout);
  let res;
  try {
    res = await fetchImpl(request.url, {
      headers: request.headers,
      redirect: 'error',
      signal,
    });
  } catch (error) {
    return { ok: false, error: `request failed: ${error && error.message ? error.message : error}`, models: [], endpoint: request.endpoint };
  }
  if (!res.ok) {
    return { ok: false, error: `upstream returned HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`, models: [], endpoint: request.endpoint };
  }
  let json;
  try {
    json = await res.json();
  } catch (error) {
    return { ok: false, error: `upstream returned invalid JSON: ${error && error.message ? error.message : error}`, models: [], endpoint: request.endpoint };
  }
  const seen = new Set();
  const models = [];
  for (const raw of parseModelList(json)) {
    const model = normalizeUpstreamModel(raw, request.api);
    if (!model || seen.has(model.id.toLowerCase())) continue;
    seen.add(model.id.toLowerCase());
    models.push(model);
  }
  models.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { ok: true, models, endpoint: request.endpoint, api: request.api, providerName };
}

function enrichProviderModels(models, catalog, providerName, provider) {
  return models.map((model) => {
    // Prefer the upstream id, then its canonical id (for example
    // "deepseek/deepseek-v4.1-flash-1214") when models.dev indexes it there.
    const canonical = model.canonicalId ? [model.canonicalId, ...model.canonicalId.split(/[/:]/)] : [];
    let lookup = null;
    if (catalog) {
      lookup = modelsDev.lookupMetadata(catalog, providerName, provider, [model.id, ...canonical]);
    }
    const meta = mergeModelMeta(model, lookup && lookup.meta);
    meta.providerId = (lookup && lookup.providerId) || '';
    return meta;
  });
}

module.exports = {
  normalizeUpstreamModel,
  mergeModelMeta,
  buildModelsRequest,
  parseModelList,
  fetchProviderModels,
  enrichProviderModels,
  extractTiers,
};
