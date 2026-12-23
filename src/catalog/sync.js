'use strict';

const fs = require('fs');
const path = require('path');
const modelsDev = require('./models-dev');
const upstream = require('./upstream-models');

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (_) {
    return fallback;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(temp, file);
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

const LAB_COLORS = {
  openai: '#10a37f',
  anthropic: '#d97757',
  google: '#4285f4',
  deepseek: '#4d6bfe',
  zhipuai: '#2f6fed',
  reflection: '#ff4f00',
  minimax: '#e5487a',
  moonshotai: '#4f6bed',
  alibaba: '#ff6a00',
  meta: '#0866ff',
  xai: '#1f2937',
  xiaomi: '#ff6900',
  tencent: '#0052d9',
  stepfun: '#7c5cff',
  subquadratic: '#9333ea',
  mistral: '#fa520f',
  nvidia: '#76b900',
  amazon: '#ff9900',
  typesafe: '#3178c6',
  meituan: '#d99a00',
  thinkingmachines: '#111827',
};
const LAB_FALLBACK_COLORS = ['#e0473e', '#2f6fed', '#0e9f6e', '#d97706', '#7c3aed', '#db2777', '#0891b2', '#ea580c'];
const LOBE_ICONS_VERSION = '1.107.0';
// Real multi-color brand marks from the MIT-licensed @lobehub/icons set.
const LAB_LOBE_ICONS = {
  openai: 'openai',
  anthropic: 'claude-color',
  google: 'gemini-color',
  deepseek: 'deepseek-color',
  zhipuai: 'zhipu-color',
  reflection: 'reflection-color',
  minimax: 'minimax-color',
  moonshotai: 'kimi-color',
  alibaba: 'qwen-color',
  meta: 'meta-color',
  xai: 'xai',
  xiaomi: 'xiaomimimo',
  tencent: 'tencent-color',
  stepfun: 'stepfun-color',
  meituan: 'longcat-color',
  mistral: 'mistral-color',
  nvidia: 'nvidia-color',
  amazon: 'bedrock-color',
  typesafe: 'typesafeai',
};

function labColor(lab) {
  const key = String(lab || '').toLowerCase();
  if (LAB_COLORS[key]) return LAB_COLORS[key];
  let hash = 0;
  for (const ch of key) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return LAB_FALLBACK_COLORS[hash % LAB_FALLBACK_COLORS.length];
}

function tintLogoSvg(svg, lab) {
  if (!svg) return '';
  const color = labColor(lab);
  return String(svg).replace(/currentColor/gi, color);
}

function iso(ms) {
  return new Date(ms).toISOString();
}

class CatalogStore {
  constructor(options = {}) {
    const dataDir = options.dataDir || path.join(process.cwd(), 'data');
    this.cacheDir = path.join(dataDir, 'cache');
    this.modelsDevFile = path.join(this.cacheDir, 'models-dev.json');
    this.providersFile = path.join(this.cacheDir, 'provider-models.json');
    this.logoDir = path.join(this.cacheDir, 'logos');
    this.fetchImpl = options.fetchImpl || fetch;
    this.timeoutMs = options.timeoutMs || 15000;
    this.now = options.now || (() => Date.now());
    this.logger = options.logger || (() => {});
    this.modelsDev = readJson(this.modelsDevFile, { syncedAt: '', attemptedAt: '', error: '', data: null });
    const providers = readJson(this.providersFile, { providers: {}, lastRun: null });
    if (providers && providers.version === 5 && providers.providers && typeof providers.providers === 'object') {
      this.providers = providers.providers;
      this.lastRun = providers.lastRun ? providers.lastRun : null;
    } else {
      // Older caches lack newer metadata such as the free flag; resync instead.
      this.providers = {};
      this.lastRun = null;
    }
    this.pendingModelsDev = null;
    this.pendingProviders = new Map();
  }

  saveModelsDev() {
    try {
      writeJson(this.modelsDevFile, {
        version: 1,
        syncedAt: this.modelsDev.syncedAt || '',
        attemptedAt: this.modelsDev.attemptedAt || '',
        error: this.modelsDev.error || '',
        data: this.modelsDev.data || null,
      });
    } catch (error) {
      this.logger(`catalog cache write failed: ${error.message}`);
    }
  }

  saveProviders() {
    try {
      writeJson(this.providersFile, {
        version: 5,
        providers: this.providers,
        lastRun: this.lastRun,
      });
    } catch (error) {
      this.logger(`catalog cache write failed: ${error.message}`);
    }
  }

  modelsDevSyncedAt() {
    return this.modelsDev.syncedAt || '';
  }

  modelsDevStale(intervalMs) {
    if (!this.modelsDev.data || !this.modelsDev.syncedAt) return true;
    const at = Date.parse(this.modelsDev.syncedAt);
    return !Number.isFinite(at) || this.now() - at >= intervalMs;
  }

  modelsDevData() {
    return this.modelsDev.data || null;
  }

  async refreshModelsDev(options = {}) {
    const force = options.force === true;
    const intervalMs = options.intervalMs || 6 * 60 * 60 * 1000;
    if (!force && !this.modelsDevStale(intervalMs)) {
      return { ok: true, data: this.modelsDev.data, syncedAt: this.modelsDev.syncedAt, error: '', fromCache: true };
    }
    if (this.pendingModelsDev) return this.pendingModelsDev;
    this.pendingModelsDev = (async () => {
      const attemptedAt = iso(this.now());
      try {
        const data = await modelsDev.fetchModelsDev(this.fetchImpl, { signal: AbortSignal.timeout(this.timeoutMs) });
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('models.dev returned an unexpected payload');
        const syncedAt = iso(this.now());
        this.modelsDev = { syncedAt, attemptedAt, error: '', data };
        this.saveModelsDev();
        return { ok: true, data, syncedAt, error: '', fromCache: false };
      } catch (error) {
        const message = String(error && error.message ? error.message : error);
        this.modelsDev = { ...this.modelsDev, attemptedAt, error: message };
        this.saveModelsDev();
        return { ok: false, data: this.modelsDev.data || null, syncedAt: this.modelsDev.syncedAt || '', error: message, fromCache: true };
      } finally {
        this.pendingModelsDev = null;
      }
    })();
    return this.pendingModelsDev;
  }

  providerEntry(name) {
    return this.providers[name] || null;
  }

  async syncProvider(providerName, provider, apiKey, options = {}) {
    const key = String(providerName || '');
    if (!key) return { ok: false, error: 'provider name is required', entry: null };
    if (this.pendingProviders.has(key)) return this.pendingProviders.get(key);
    const run = (async () => {
      const attemptedAt = iso(this.now());
      const previous = this.providers[key] || {};
      const existing = await this.refreshModelsDev({ force: options.forceModelsDev === true, intervalMs: options.modelsDevIntervalMs });
      const listed = await upstream.fetchProviderModels(key, provider, apiKey, {
        fetchImpl: this.fetchImpl,
        timeoutMs: this.timeoutMs,
      });
      if (!listed.ok) {
        const entry = {
          ...previous,
          attemptedAt,
          error: listed.error,
          endpoint: listed.endpoint || previous.endpoint || '',
        };
        this.providers[key] = entry;
        this.saveProviders();
        return { ok: false, error: listed.error, entry };
      }
      const models = upstream.enrichProviderModels(listed.models, existing.data || this.modelsDev.data, key, provider);
      const labs = [...new Set(models.map((model) => model.lab).filter(Boolean))];
      await Promise.all(labs.map((lab) => this.fetchLogo(lab)));
      const entry = {
        syncedAt: iso(this.now()),
        attemptedAt,
        error: '',
        endpoint: listed.endpoint,
        api: listed.api,
        modelCount: models.length,
        models,
      };
      this.providers[key] = entry;
      this.saveProviders();
      return { ok: true, error: '', entry, modelsDev: { ok: existing.ok, syncedAt: existing.syncedAt, error: existing.error } };
    })();
    this.pendingProviders.set(key, run);
    try {
      return await run;
    } finally {
      this.pendingProviders.delete(key);
    }
  }

  async syncProviders(config, resolveApiKey, options = {}) {
    const names = Array.isArray(options.names)
      ? options.names.map(String)
      : Object.keys((config && config.providers) || {});
    const combined = await this.refreshModelsDev({
      force: options.forceModelsDev === true,
      intervalMs: options.modelsDevIntervalMs,
    });
    const results = {};
    await Promise.all(names.map(async (name) => {
      const provider = config && config.providers ? config.providers[name] : null;
      if (!provider) return;
      results[name] = await this.syncProvider(name, provider, resolveApiKey ? resolveApiKey(provider) : '', {
        forceModelsDev: false,
        modelsDevIntervalMs: options.modelsDevIntervalMs,
      });
    }));
    return { modelsDev: combined, providers: results };
  }

  removeProvider(name) {
    if (!Object.prototype.hasOwnProperty.call(this.providers, name)) return false;
    delete this.providers[name];
    this.saveProviders();
    return true;
  }

  async fetchLogo(lab) {
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(String(lab || ''))) return false;
    const lobeFile = path.join(this.logoDir, `lobe-${lab}.svg`);
    const lobeSlug = LAB_LOBE_ICONS[lab];
    if (lobeSlug) {
      if (fs.existsSync(lobeFile)) return true;
      try {
        const url = `https://unpkg.com/@lobehub/icons-static-svg@${LOBE_ICONS_VERSION}/icons/${lobeSlug}.svg`;
        const res = await this.fetchImpl(url, {
          headers: { accept: 'image/svg+xml', 'user-agent': 'anycursor/0.7' },
          redirect: 'error',
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (res && res.ok && typeof res.text === 'function') {
          const svg = await res.text();
          if (/<svg[\s>]/i.test(svg) && svg.length <= 200000) {
            fs.mkdirSync(this.logoDir, { recursive: true });
            const temp = `${lobeFile}.${process.pid}.tmp`;
            fs.writeFileSync(temp, svg, 'utf8');
            fs.renameSync(temp, lobeFile);
            return true;
          }
        }
      } catch (_) {
        // fall back to the tinted models.dev lab mark
      }
    }
    const file = path.join(this.logoDir, `${lab}.svg`);
    if (fs.existsSync(file)) return true;
    try {
      const res = await this.fetchImpl(`https://models.dev/logos/labs/${encodeURIComponent(lab)}.svg`, {
        headers: { accept: 'image/svg+xml', 'user-agent': 'anycursor/0.7' },
        redirect: 'error',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!res || !res.ok || typeof res.text !== 'function') return false;
      const svg = await res.text();
      if (!/<svg[\s>]/i.test(svg) || svg.length > 200000) return false;
      fs.mkdirSync(this.logoDir, { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(temp, svg, 'utf8');
      fs.renameSync(temp, file);
      return true;
    } catch (_) {
      return false;
    }
  }

  readLogo(lab) {
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(String(lab || ''))) return null;
    try {
      return fs.readFileSync(path.join(this.logoDir, `${lab}.svg`), 'utf8');
    } catch (_) {
      return null;
    }
  }

  readIcon(lab) {
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(String(lab || ''))) return null;
    try {
      const svg = fs.readFileSync(path.join(this.logoDir, `lobe-${lab}.svg`), 'utf8');
      if (/<svg[\s>]/i.test(svg)) return { svg, tinted: false };
    } catch (_) { /* no color brand icon cached */ }
    const fallback = this.readLogo(lab);
    return fallback ? { svg: fallback, tinted: true } : null;
  }

  status() {
    const providers = {};
    for (const [name, entry] of Object.entries(this.providers)) {
      const models = Array.isArray(entry.models) ? entry.models : [];
      providers[name] = {
        syncedAt: entry.syncedAt || '',
        attemptedAt: entry.attemptedAt || '',
        error: entry.error || '',
        endpoint: entry.endpoint || '',
        modelCount: models.length,
      };
    }
    return {
      modelsDev: {
        syncedAt: this.modelsDev.syncedAt || '',
        attemptedAt: this.modelsDev.attemptedAt || '',
        error: this.modelsDev.error || '',
        providers: this.modelsDev.data ? Object.keys(this.modelsDev.data).length : 0,
      },
      providers,
      lastRun: this.lastRun,
    };
  }

  catalog() {
    const providers = {};
    for (const [name, entry] of Object.entries(this.providers)) {
      providers[name] = {
        syncedAt: entry.syncedAt || '',
        attemptedAt: entry.attemptedAt || '',
        error: entry.error || '',
        endpoint: entry.endpoint || '',
        models: Array.isArray(entry.models) ? entry.models : [],
      };
    }
    return { ...this.status(), providers };
  }
}

function normalizedId(value) {
  return String(value || '').trim().toLowerCase();
}

function baseModelKey(value) {
  let text = normalizedId(value);
  if (!text) return '';
  text = text.split('/').pop();
  text = text.replace(/[-_.]\d{4,}$/i, '');
  return text;
}

function metaForId(catalog, providerName, provider, modelId) {
  if (!catalog || !modelId) return null;
  const lookup = modelsDev.lookupMetadata(catalog, providerName, provider, [modelId]);
  return lookup && lookup.meta ? lookup.meta : null;
}

function latestKey(meta) {
  return String((meta && (meta.lastUpdated || meta.releaseDate)) || '');
}

/**
 * Pick a replacement when a configured model id is gone from the upstream
 * catalog. Only remaps on a confident match: one model in the same models.dev
 * family, or one model with the same base id after stripping a date suffix.
 */
function findReplacement(rawModel, providerEntry, modelsDevCatalog, providerName, provider) {
  const models = Array.isArray(providerEntry && providerEntry.models) ? providerEntry.models : [];
  const oldModel = String((rawModel && rawModel.model) || '').trim();
  if (!oldModel || !models.length) return null;
  const oldId = normalizedId(oldModel);
  const oldMeta = metaForId(modelsDevCatalog, providerName, provider, oldModel);
  const oldFamily = normalizedId((oldMeta && oldMeta.family) || '');
  const oldDate = latestKey(oldMeta);
  if (oldFamily) {
    const familyMatches = models.filter((candidate) => {
      if (normalizedId(candidate.id) === oldId) return false;
      const candidateMeta = metaForId(modelsDevCatalog, providerName, provider, candidate.id) || candidate;
      return normalizedId(candidateMeta.family) === oldFamily;
    });
    if (familyMatches.length === 1) return familyMatches[0];
    if (familyMatches.length > 1) {
      const dated = familyMatches.map((candidate) => {
        const meta = metaForId(modelsDevCatalog, providerName, provider, candidate.id) || candidate;
        return { candidate, date: latestKey(meta) };
      }).filter((item) => item.date && (!oldDate || item.date > oldDate));
      dated.sort((a, b) => b.date.localeCompare(a.date));
      if (dated.length && (dated.length === 1 || dated[0].date !== dated[1].date)) return dated[0].candidate;
    }
  }
  const oldBase = baseModelKey(oldModel);
  if (oldBase) {
    const baseMatches = models.filter((candidate) => {
      if (normalizedId(candidate.id) === oldId) return false;
      if (baseModelKey(candidate.id) === oldBase) return true;
      return baseModelKey(candidate.name) === baseModelKey(rawModel.displayName || rawModel.name || '') && baseModelKey(candidate.name) !== '';
    });
    if (baseMatches.length === 1) return baseMatches[0];
    if (baseMatches.length > 1) {
      const sorted = baseMatches.slice().sort((a, b) => latestKey(b).localeCompare(latestKey(a)));
      if (latestKey(sorted[0]) && latestKey(sorted[0]) !== latestKey(sorted[1])) return sorted[0];
    }
  }
  const canonicalMatches = models.filter((candidate) => {
    const canonical = normalizedId(candidate.canonicalId);
    return canonical && (canonical === oldId || canonical.endsWith(`/${oldId}`) || canonical.endsWith(`:${oldId}`)
      || oldId.endsWith(`/${normalizedId(candidate.id)}`) || oldId.endsWith(`:${normalizedId(candidate.id)}`));
  }).filter((candidate) => normalizedId(candidate.id) !== oldId);
  if (canonicalMatches.length === 1) return canonicalMatches[0];
  return null;
}

function setIfChanged(target, key, value, fields) {
  if (value === undefined || value === null) return;
  if (JSON.stringify(target[key]) === JSON.stringify(value)) return;
  target[key] = value;
  const name = key === 'displayName' ? 'name' : key;
  if (fields && !fields.includes(name)) fields.push(name);
}

function applyModelMeta(rawModel, meta, fields) {
  if (!meta) return;
  const metaName = meta.name && meta.name !== meta.id ? meta.name : '';
  if (metaName) {
    const previousDisplay = rawModel.displayName;
    const previousShort = rawModel.shortName;
    setIfChanged(rawModel, 'displayName', metaName, fields);
    const shortWasDefault = !previousShort || previousShort === previousDisplay
      || previousShort === rawModel.id || previousShort === rawModel.model;
    if (shortWasDefault) setIfChanged(rawModel, 'shortName', metaName, fields);
  } else if (!rawModel.displayName && meta.name) {
    setIfChanged(rawModel, 'displayName', meta.name, fields);
  }
  if (meta.contextWindow > 0) setIfChanged(rawModel, 'contextWindow', meta.contextWindow, fields);
  if (meta.maxOutput > 0) setIfChanged(rawModel, 'maxOutput', meta.maxOutput, fields);
  if (meta.family) {
    const vendorUnset = !rawModel.vendor || rawModel.vendor === rawModel.provider || rawModel.vendor === rawModel.providerLabel;
    if (vendorUnset) setIfChanged(rawModel, 'vendor', meta.family, fields);
  }
  if (meta.capabilities) {
    const nextCaps = { ...(rawModel.capabilities || {}) };
    for (const key of ['tools', 'vision', 'reasoning', 'streaming', 'cache']) {
      if (typeof meta.capabilities[key] === 'boolean') nextCaps[key] = meta.capabilities[key];
    }
    setIfChanged(rawModel, 'capabilities', nextCaps, fields);
  }
  const tiers = Array.isArray(meta.effortTiers) ? meta.effortTiers : [];
  if (tiers.length) {
    const previousDefault = rawModel.effort && rawModel.effort.default;
    const defaultId = tiers.some((tier) => tier.id === previousDefault)
      ? previousDefault
      : (tiers.some((tier) => tier.id === meta.effortDefault)
        ? meta.effortDefault
        : (tiers.some((tier) => tier.id === 'high') ? 'high' : tiers[0].id));
    const effort = {
      tiers: tiers.map((tier) => ({
        id: String(tier.id),
        label: String(tier.label || tier.id),
        value: tier.value === undefined ? String(tier.id) : tier.value,
      })),
      default: defaultId,
      requestField: (rawModel.effort && rawModel.effort.requestField) || 'reasoning_effort',
    };
    setIfChanged(rawModel, 'effort', effort, fields);
  } else if (meta.capabilities && meta.capabilities.reasoning === false && rawModel.effort) {
    delete rawModel.effort;
    if (fields && !fields.includes('effort')) fields.push('effort');
  }
  if (meta.pricing && Object.values(meta.pricing).some((value) => Number(value) > 0)) {
    setIfChanged(rawModel, 'pricing', {
      input: Number(meta.pricing.input) || 0,
      output: Number(meta.pricing.output) || 0,
      cacheRead: Number(meta.pricing.cacheRead) || 0,
      cacheWrite: Number(meta.pricing.cacheWrite) || 0,
    }, fields);
  }
}

/**
 * Update configured models from the cached upstream catalogs. Returns a new
 * raw config only when something changed; the caller decides how to save it.
 */
function reconcileModels(rawConfig, providerCatalogs, modelsDevCatalog, options = {}) {
  const next = clone(rawConfig || {});
  if (!Array.isArray(next.models)) return { changed: false, config: next, changes: [] };
  const changes = [];
  for (const rawModel of next.models) {
    if (!rawModel || typeof rawModel !== 'object') continue;
    const providerName = String(rawModel.provider || '');
    const entry = providerCatalogs && providerCatalogs[providerName];
    if (!entry || !Array.isArray(entry.models) || !entry.models.length) continue;
    const provider = (next.providers && next.providers[providerName]) || {};
    const oldModel = String(rawModel.model || '').trim();
    if (!oldModel) continue;
    const exact = entry.models.find((candidate) => normalizedId(candidate.id) === normalizedId(oldModel));
    if (exact) {
      const fields = [];
      applyModelMeta(rawModel, exact, fields);
      if (fields.length) {
        changes.push({ kind: 'updated', id: String(rawModel.id || oldModel), model: oldModel, fields });
      }
      continue;
    }
    const replacement = findReplacement(rawModel, entry, modelsDevCatalog, providerName, provider);
    if (replacement) {
      const fields = [];
      applyModelMeta(rawModel, replacement, fields);
      rawModel.model = replacement.id;
      const legacy = Array.isArray(rawModel.legacyIds) ? rawModel.legacyIds.slice() : [];
      if (oldModel !== replacement.id && oldModel !== rawModel.id && oldModel !== rawModel.cursorId && !legacy.includes(oldModel)) {
        legacy.push(oldModel);
      }
      if (legacy.length) rawModel.legacyIds = legacy;
      changes.push({
        kind: 'remapped',
        id: String(rawModel.id || oldModel),
        from: oldModel,
        to: replacement.id,
        fields,
      });
    } else {
      changes.push({ kind: 'missing', id: String(rawModel.id || oldModel), model: oldModel, provider: providerName });
    }
  }
  return {
    changed: changes.some((change) => change.kind === 'updated' || change.kind === 'remapped'),
    config: next,
    changes,
  };
}

module.exports = {
  CatalogStore,
  reconcileModels,
  findReplacement,
  baseModelKey,
  labColor,
  tintLogoSvg,
};
