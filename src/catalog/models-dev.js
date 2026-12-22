'use strict';

const MODELS_DEV_URL = 'https://models.dev/api.json';

const LABELS = {
  none: 'None',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra High',
  max: 'Max',
};

function effortEntries(reasoningOptions) {
  if (!reasoningOptions) return [];
  const list = Array.isArray(reasoningOptions) ? reasoningOptions : [reasoningOptions];
  return list.filter((item) => item && item.type === 'effort' && Array.isArray(item.values));
}

function effortTiers(modelEntry) {
  const tiers = [];
  const seen = new Set();
  for (const entry of effortEntries(modelEntry && modelEntry.reasoning_options)) {
    for (const value of entry.values) {
      const id = String(value || '').trim().toLowerCase();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      tiers.push({
        id,
        label: LABELS[id] || id.charAt(0).toUpperCase() + id.slice(1),
        value: id,
      });
    }
  }
  return tiers;
}

function findModel(catalog, providerId, modelId) {
  const provider = catalog && catalog[providerId];
  if (!provider || !provider.models) return null;
  if (provider.models[modelId]) return provider.models[modelId];
  // Some catalogs use provider-prefixed ids.
  for (const [id, entry] of Object.entries(provider.models)) {
    if (id.endsWith(`/${modelId}`) || id.endsWith(`:${modelId}`) || id === modelId) return entry;
  }
  return null;
}

function enrichModel(model, catalog) {
  if (!model || !model.provider || !catalog) return null;
  const provider = model.providerConfig;
  const providerId = provider && (provider.modelsDevProvider || provider.id);
  if (!providerId) return null;
  const entry = findModel(catalog, providerId, model.model);
  if (!entry) return null;
  const tiers = effortTiers(entry);
  if (!tiers.length) return null;
  const previousDefault = model.effort && model.effort.default;
  const defaultId = tiers.some((tier) => tier.id === previousDefault)
    ? previousDefault
    : (tiers.some((tier) => tier.id === 'high') ? 'high' : tiers[0].id);
  return {
    ...model,
    effort: {
      tiers,
      default: defaultId,
      requestField: (model.effort && model.effort.requestField) || 'reasoning_effort',
    },
  };
}

async function fetchModelsDev(fetchImpl = fetch, options = {}) {
  const res = await fetchImpl(MODELS_DEV_URL, {
    headers: { 'user-agent': 'anycursor/0.7', accept: 'application/json' },
    redirect: 'error',
    signal: options.signal || AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`models.dev ${res.status} ${res.statusText}`);
  return res.json();
}


/**
 * Normalise a models.dev entry into the fields the dashboard can apply.
 * @param {object} entry
 */
function describe(entry) {
  if (!entry) return null;
  const limit = entry.limit || {};
  const cost = entry.cost || {};
  const inputs = (entry.modalities && entry.modalities.input) || [];
  const tiers = effortTiers(entry);
  const options = Array.isArray(entry.reasoning_options) ? entry.reasoning_options : (entry.reasoning_options ? [entry.reasoning_options] : []);
  const reasoningMode = tiers.length ? 'effort' : (options.some((o) => o && o.type === 'toggle') ? 'toggle' : (entry.reasoning ? 'flag' : 'none'));
  const pricingKnown = entry.cost != null && typeof entry.cost === 'object';
  const pricing = {
    input: Number(cost.input) || 0,
    output: Number(cost.output) || 0,
    cacheRead: Number(cost.cache_read) || 0,
    cacheWrite: Number(cost.cache_write) || 0,
  };
  const pricingZero = pricingKnown
    && [pricing.input, pricing.output, pricing.cacheRead, pricing.cacheWrite].every((value) => value <= 0);
  const freeName = /(?:^|[^a-z0-9])free(?:$|[^a-z0-9])/i.test(`${entry.id || ''} ${entry.name || ''}`);
  return {
    id: entry.id || '',
    name: entry.name || entry.id || '',
    description: entry.description || '',
    family: entry.family || '',
    canonicalId: entry.canonical_model_id || '',
    releaseDate: entry.release_date || entry.last_updated || '',
    lastUpdated: entry.last_updated || entry.release_date || '',
    contextWindow: Number(limit.context) || 0,
    maxOutput: Number(limit.output) || 0,
    pricing,
    pricingKnown,
    free: freeName || pricingZero,
    capabilities: {
      tools: entry.tool_call === true,
      vision: entry.attachment === true || inputs.includes('image'),
      reasoning: entry.reasoning === true,
      streaming: true,
      cache: cost.cache_read != null || cost.cache_write != null,
    },
    reasoningMode,
    effortTiers: tiers,
    effortDefault: tiers.some((tier) => tier.id === 'high')
      ? 'high'
      : (tiers.length ? tiers[0].id : ''),
  };
}

function providerCandidates(providerName, providerConfig) {
  const config = providerConfig || {};
  let host = '';
  let port = '';
  try {
    const endpoint = new URL(String(config.baseUrl || config.endpoint || ''));
    host = endpoint.hostname.toLowerCase();
    port = endpoint.port;
  } catch (_) { /* non-URL endpoints have no host hints */ }

  const hostMatches = (domain) => host === domain || host.endsWith(`.${domain}`);

  // Provider ids used by models.dev, inferred from the endpoint when the
  // configured id is missing or stale. Compare parsed hostnames, never
  // substrings of the raw URL: `evil-ollama.com` is not `ollama.com`.
  const hostIds = [];
  if (hostMatches('ollama.com')) hostIds.push('ollama-cloud');
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1'
      || host === '[::1]' || port === '11434') {
    hostIds.push('ollama');
  }
  for (const [domain, id] of [
    ['openrouter.ai', 'openrouter'], ['opencode.ai', 'opencode'], ['openai.com', 'openai'],
    ['anthropic.com', 'anthropic'], ['googleapis.com', 'google'], ['deepseek.com', 'deepseek'],
    ['mistral.ai', 'mistral'], ['groq.com', 'groq'],
  ]) {
    if (hostMatches(domain)) hostIds.push(id);
  }
  return [...new Set([config.modelsDevProvider, config.credential, ...hostIds, providerName].filter(Boolean).map(String))];
}

function searchCatalog(catalog, modelId) {
  const wanted = String(modelId || '').toLowerCase();
  if (!wanted) return null;
  let partial = null;
  for (const [providerId, provider] of Object.entries(catalog || {})) {
    for (const [id, entry] of Object.entries((provider && provider.models) || {})) {
      const lower = String(id).toLowerCase();
      if (lower === wanted) return { providerId, entry };
      if (!partial && (lower.endsWith(`:${wanted}`) || lower.endsWith(`/${wanted}`))) partial = { providerId, entry };
    }
  }
  return partial;
}

function metadataFor(catalog, providerId, entry) {
  return { providerId, source: 'models.dev', meta: describe(entry) };
}

/**
 * Look up one model id on models.dev. Provider-specific entries win, then the
 * same id under any provider. Accepts extra aliases (for canonical ids).
 */
function lookupMetadata(catalog, providerName, provider, modelIds) {
  const ids = [...new Set((Array.isArray(modelIds) ? modelIds : [modelIds]).filter(Boolean).map(String))];
  if (!ids.length) return null;
  for (const providerId of providerCandidates(providerName, provider)) {
    for (const id of ids) {
      const entry = findModel(catalog, providerId, id);
      if (entry) return metadataFor(catalog, providerId, entry);
    }
  }
  for (const id of ids) {
    const found = searchCatalog(catalog, id);
    if (found) return metadataFor(catalog, found.providerId, found.entry);
  }
  return null;
}

function enrichConfig(config, catalog) {
  const models = config.models.map((model) => {
    const provider = config.providers[model.provider] || {};
    const enriched = enrichModel({ ...model, providerConfig: provider }, catalog);
    return enriched || model;
  });
  return { ...config, models };
}

module.exports = {
  MODELS_DEV_URL,
  LABELS,
  effortTiers,
  findModel,
  enrichModel,
  enrichConfig,
  describe,
  fetchModelsDev,
  providerCandidates,
  searchCatalog,
  lookupMetadata,
};
