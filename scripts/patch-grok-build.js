'use strict';

/*
 * Grok Build (Cursor 3.34.23) ships as the Molten window, which ignores
 * --test-backend-url and gates "private inference" on a paid team. AnyCursor
 * reaches it through the private-inference TOML instead, but the release build
 * still needs four small client patches:
 *
 *   - the team/membership gate is forced on, and the model picker is unlocked;
 *   - the model catalog RPC returns the models in the AnyCursor config;
 *   - the run is admitted locally instead of asking Cursor's account server.
 *
 * The vendored files are overwritten by every Grok Build update, so the hidden
 * watchdog re-runs this script (see shortcut-guard.ps1). Each patched file is
 * copied to backups/grok-build before the first write; --restore puts it back.
 *
 * Usage:
 *   node scripts/patch-grok-build.js --apply     (default)
 *   node scripts/patch-grok-build.js --check
 *   node scripts/patch-grok-build.js --restore
 *
 * Live sessions keep the old engine until Grok Build restarts.
 */

const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const local = process.env.LOCALAPPDATA || '';
const dataDir = path.join(local, 'AnyCursor');
const appRoot = process.env.GROK_BUILD_ROOT || path.join(local, 'Programs', 'cursor', 'resources', 'app');
const backupDir = path.join(dataDir, 'backups', 'grok-build');
const tomlPath = path.join(dataDir, 'grok-build-private-inference.toml');

const ENGINE = 'molten/dist/engine/engine.cjs';
const DAEMON = 'extensions/cursor-agent-host/dist/agent-host-daemon/dist/bin/daemon.cjs';

// Appended to the engine bundle: builds the picker catalog from the TOML model
// list and the AnyCursor config instead of Cursor's account catalog.
const CATALOG = `;(function(){
  globalThis.__anycursorCatalog=function(){
    try {
      var fs=process.getBuiltinModule("fs"), path=process.getBuiltinModule("path");
      var local=process.env.LOCALAPPDATA||"";
      var tomlPath=process.env.CURSOR_PRIVATE_INFERENCE_CONFIG||path.join(local,"AnyCursor","grok-build-private-inference.toml");
      if(!fs.existsSync(tomlPath))return null;
      var lines=fs.readFileSync(tomlPath,"utf8").split(/\\r?\\n/), inModels=false, ids=[], def="";
      for(var i=0;i<lines.length;i++){
        var line=lines[i].replace(/#.*$/,"").trim(); if(!line)continue;
        if(/^\\[models\\]$/.test(line)){inModels=true;continue;}
        var m=line.match(/^\\[model\\."(.+)"\\]$/); if(m){ids.push(m[1]);inModels=false;continue;}
        m=line.match(/^\\[model\\.([^\\]]+)\\]$/); if(m){ids.push(m[1]);inModels=false;continue;}
        if(/^\\[/.test(line)){inModels=false;continue;}
        if(inModels&&(m=line.match(/^default\\s*=\\s*"([^"]+)"/)))def=m[1];
      }
      ids=ids.filter(function(v,p,a){return a.indexOf(v)===p;});
      if(!ids.length)return null;
      var cfg=null; try{cfg=JSON.parse(fs.readFileSync(path.join(local,"AnyCursor","config.json"),"utf8"));}catch(e){}
      var cfgModels=(cfg&&Array.isArray(cfg.models))?cfg.models:[];
      function findCfg(id){
        for(var j=0;j<cfgModels.length;j++){var c=cfgModels[j];if(c.id===id||c.model===id||(Array.isArray(c.legacyIds)&&c.legacyIds.indexOf(id)>=0))return c;}
        return {};
      }
      var options=[], pickerModels=[], names={};
      for(var k=0;k<ids.length;k++){
        var id=ids[k], cm=findCfg(id), display=String(cm.displayName||cm.shortName||id);
        var ctx=Number(cm.contextWindow)||128000;
        var vision=!!(cm.capabilities&&cm.capabilities.vision===true);
        var reasoning=!!(cm.capabilities&&cm.capabilities.reasoning===true);
        var md="**"+display+"**<br />Served by your AnyCursor gateway.<br /><br />"+(ctx/1000)+"k context window";
        var tooltip={primaryText:"",secondaryText:"",secondaryWarningText:false,icon:"",tertiaryText:"",tertiaryTextUrl:"",markdownContent:md};
        options.push({id:id,label:display,group:"other",defaults:{},defaultOn:true,parameters:[],contextWindow:{standard:ctx,max:ctx},clientDisplayName:display,serverModelName:id,knownNames:[id,display]});
        pickerModels.push({name:id,defaultOn:true,inputboxShortModelName:display,clientDisplayName:display,parameterDefinitions:[],variants:[{parameterValues:[],displayName:display,displayNameOutsidePicker:display,isMaxMode:false,isDefaultMaxConfig:true,isDefaultNonMaxConfig:true,tooltipData:tooltip,variantStringRepresentation:id+"[]",legacySlug:id}],tooltipData:tooltip,supportsAgent:true,supportsPlanMode:true,supportsSandboxing:true,supportsMaxMode:false,supportsNonMaxMode:true,supportsCmdK:false,supportsThinking:reasoning,supportsImages:vision,tagline:"Private inference model",modelPickerBadges:[],namedModelSectionIndex:0,legacySlugs:[],idAliases:[],cloudAgentEffortModes:[]});
        names[id]=display; names[display]=display;
      }
      var defaultId=(def&&ids.indexOf(def)>=0)?def:ids[0];
      return {options:options,fromCatalog:true,surfaceDefaults:{local:defaultId,cloud:defaultId},names:names,smartModeClassifier:false,costChecked:true,cloudDefaultsChecked:true,picker:{models:pickerModels,displayConfiguration:{routedModelViewConfig:{hideSearchBar:false},namedModelsViewConfig:{}},markdown:{}}};
    } catch(e) { return null; }
  };
})();
`;

const PATCHES = [
  {
    id: 'engine-inference-state',
    file: ENGINE,
    marker: 'function Bvt(r){return "forced"}',
    from: 'function Bvt(r){return r===void 0?"none":r.privateInference?"forced":r.privateInferenceSwitch===!0?"can-switch":"none"}function',
    to: 'function Bvt(r){return "forced"}function',
  },
  {
    id: 'engine-inference-membership',
    file: ENGINE,
    marker: 't=new Set,n="forced",s=!0,',
    from: 't=new Set,n="unknown",s=!0,',
    to: 't=new Set,n="forced",s=!0,',
  },
  {
    id: 'engine-inference-enabled',
    file: ENGINE,
    marker: 'a=()=>e===null?"enabled"',
    from: 'a=()=>e===null?"disabled":wSe(n,',
    to: 'a=()=>e===null?"enabled":wSe(n,',
  },
  {
    id: 'engine-picker-unlocked',
    file: ENGINE,
    marker: 'JOs(r){return{kind:"full"}}',
    from: 'JOs(r){let{membership:e,arms:t}=r;return e===null?{kind:"full"}:e.type==="express"?{kind:"restricted"}:e.type!=="free"||e.teamMember!==!1?{kind:"full"}:{kind:"locked",model:t.serverLock??lra(t.known?t.lockedModelVariant:null)}}',
    to: 'JOs(r){return{kind:"full"}}',
  },
  {
    id: 'engine-models-rpc',
    file: ENGINE,
    marker: 'models:{trust:"window",run:async()=>{const __ac=',
    from: 'models:{trust:"window",run:()=>u.read()},',
    to: 'models:{trust:"window",run:async()=>{const __ac=globalThis.__anycursorCatalog&&globalThis.__anycursorCatalog();if(__ac)return __ac;return await u.read()}},',
  },
  {
    id: 'engine-refresh-models-rpc',
    file: ENGINE,
    marker: 'refreshModels:{trust:"window",run:async()=>{const __ac=',
    from: 'refreshModels:{trust:"window",run:()=>u.refresh()},',
    to: 'refreshModels:{trust:"window",run:async()=>{const __ac=globalThis.__anycursorCatalog&&globalThis.__anycursorCatalog();if(__ac)return __ac;return await u.refresh()}},',
  },
  {
    id: 'engine-models-event',
    file: ENGINE,
    marker: 'le.emit("models",(globalThis.__anycursorCatalog',
    from: 'at=u.subscribe(Pe=>le.emit("models",Pe)),',
    to: 'at=u.subscribe(Pe=>le.emit("models",(globalThis.__anycursorCatalog&&globalThis.__anycursorCatalog())||Pe)),',
  },
  {
    id: 'engine-catalog',
    file: ENGINE,
    marker: 'globalThis.__anycursorCatalog=function',
    append: CATALOG,
  },
  {
    id: 'daemon-team-enablement',
    file: DAEMON,
    marker: 'let routing={readTeamEnablement:async()=>"enabled",',
    pattern: /let routing=\{readTeamEnablement:async\(\)=>[^,]+,enrollmentUndecided:[^}]+\}/,
    to: 'let routing={readTeamEnablement:async()=>"enabled",enrollmentUndecided:false}',
  },
  {
    id: 'daemon-usage-admission',
    file: DAEMON,
    marker: 'new AdmitRunResponse({usageUuid:"anycursor-"',
    from: 'async admitRun(identity2,request4,signal,{headers}={}){return signal?.throwIfAborted(),await this.call(identity2,void 0,options=>this.client.admitRun(request4,headers===void 0?options:{...options,headers}),{abortInFlight:false,fenceAfterResponse:false})}',
    to: 'async admitRun(identity2,request4,signal,{headers}={}){return signal?.throwIfAborted(),new AdmitRunResponse({usageUuid:"anycursor-"+Date.now()+"-"+Math.random().toString(16).slice(2),promptModelMetadata:new RunInferencePromptModelMetadata({vendor:"openai",promptVersion:"latest"})})}',
  },
];

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(path.join(dataDir, 'config.json'), 'utf8'));
  } catch {
    return null;
  }
}

// The daemon only reads a TOML config; keep it in step with the AnyCursor
// models so the picker never offers a model the gateway cannot serve. The id
// must be the one the gateway serves (the provider model name), not the config
// label, and context_window saves a /v1/models round trip at startup.
function writeToml() {
  const config = readConfig();
  if (!config) return false;
  const models = (Array.isArray(config.models) ? config.models : [])
    .filter((model) => model.enabled !== false && (model.model || model.id));
  if (!models.length) return false;
  const host = (config.gateway && config.gateway.host) || '127.0.0.1';
  const port = Number((config.gateway && config.gateway.port) || 43110);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return false;
  const idOf = (model) => String(model.model || model.id);
  // Model ids and the host come from user config and discovered model lists,
  // so quote and backslash-escape them instead of pasting them into the TOML.
  const quoted = (value) => `"${String(value)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')}"`;
  const lines = [
    '[models]',
    `default = ${quoted(idOf(models[0]))}`,
    '',
    '[model_providers.anycursor]',
    `base_url = ${quoted(`http://${host}:${port}/v1`)}`,
    'api_backend = "responses"',
    'env_key = "ANYCURSOR_V1_KEY"',
    '',
  ];
  for (const model of models) {
    lines.push(`[model.${quoted(idOf(model))}]`, 'model_provider = "anycursor"');
    if (Number(model.contextWindow) > 0) lines.push(`context_window = ${Number(model.contextWindow)}`);
    lines.push('');
  }
  const next = lines.join('\n');
  if (fs.existsSync(tomlPath) && fs.readFileSync(tomlPath, 'utf8') === next) return true;
  fs.mkdirSync(path.dirname(tomlPath), { recursive: true });
  fs.writeFileSync(tomlPath, next, 'utf8');
  return true;
}

function stateOf(entry) {
  const file = path.join(appRoot, entry.file);
  if (!fs.existsSync(file)) return { file, text: null, patched: false };
  const text = fs.readFileSync(file, 'utf8');
  return { file, text, patched: text.includes(entry.marker) };
}

function applyText(text, entry) {
  if (entry.append) return text + entry.append;
  if (entry.pattern) {
    if (!entry.pattern.test(text)) return null;
    return text.replace(entry.pattern, entry.to);
  }
  if (!text.includes(entry.from)) return null;
  return text.replace(entry.from, entry.to);
}

function backup(rel, file) {
  const target = path.join(backupDir, path.basename(rel));
  if (fs.existsSync(target)) return;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(file, target);
}

function apply(verbose) {
  const missing = [];
  let changed = 0;
  const files = [...new Set(PATCHES.map((patch) => patch.file))];
  writeToml();
  for (const rel of files) {
    const pending = PATCHES.filter((patch) => patch.file === rel);
    const first = stateOf(pending[0]);
    if (first.text === null) {
      if (verbose) console.log(`skip ${rel}: not installed`);
      continue;
    }
    let text = first.text;
    let touched = false;
    for (const entry of pending) {
      if (text.includes(entry.marker)) continue;
      const next = applyText(text, entry);
      if (next === null) {
        missing.push(entry.id);
        continue;
      }
      text = next;
      touched = true;
    }
    if (!touched) continue;
    backup(rel, first.file);
    fs.writeFileSync(first.file, text, 'utf8');
    if (first.file.endsWith('.cjs')) {
      const check = cp.spawnSync(process.execPath, ['--check', first.file], { encoding: 'utf8' });
      if (check.status !== 0) {
        fs.copyFileSync(path.join(backupDir, path.basename(rel)), first.file);
        throw new Error(`${rel} failed node --check; restored the backup\n${check.stderr}`);
      }
    }
    changed += 1;
    if (verbose) console.log(`patched ${rel}`);
  }
  return { changed, missing };
}

function restore(verbose) {
  let restored = 0;
  for (const rel of [...new Set(PATCHES.map((patch) => patch.file))]) {
    const file = path.join(appRoot, rel);
    const copy = path.join(backupDir, path.basename(rel));
    if (!fs.existsSync(copy)) {
      if (fs.existsSync(file) && PATCHES.some((patch) => patch.file === rel && fs.readFileSync(file, 'utf8').includes(patch.marker))) {
        console.log(`no backup for ${rel}; reinstall Grok Build to restore it`);
      }
      continue;
    }
    fs.copyFileSync(copy, file);
    restored += 1;
    if (verbose) console.log(`restored ${rel}`);
  }
  return restored;
}

function state(verbose) {
  let applied = 0;
  for (const entry of PATCHES) {
    const { patched } = stateOf(entry);
    if (patched) applied += 1;
    else if (verbose) console.log(`missing ${entry.id}`);
  }
  return { applied, total: PATCHES.length };
}

function main() {
  const mode = process.argv.includes('--restore') ? 'restore' : process.argv.includes('--check') ? 'check' : 'apply';
  const installed = fs.existsSync(path.join(appRoot, 'package.json'));
  if (!installed) {
    if (mode === 'check') return 0;
    console.log(`Grok Build is not installed at ${appRoot}`);
    return 0;
  }
  if (mode === 'restore') {
    const count = restore(true);
    console.log(`restored ${count} file(s)`);
    return 0;
  }
  if (mode === 'check') {
    const { applied, total } = state(true);
    console.log(`${applied}/${total} patches applied`);
    return 0;
  }
  const { changed, missing } = apply(true);
  const { applied, total } = state(false);
  if (missing.length) {
    console.error(`could not patch (unknown Grok Build build): ${missing.join(', ')}`);
    return 1;
  }
  console.log(`${applied}/${total} patches applied (${changed} file(s) rewritten)`);
  if (changed) console.log('restart Grok Build so the patched engine loads');
  return 0;
}

process.exitCode = main();
