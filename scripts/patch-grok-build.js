'use strict';

/*
 * Grok Build (Cursor 3.34.23) runs the Molten window, which ignores
 * --test-backend-url and gates "private inference" on a paid team. AnyCursor
 * reaches it through the private-inference TOML instead, but the release build
 * still needs four small client patches:
 *
 *   - the team/membership gate is forced on, and the model picker is unlocked;
 *   - the model catalog RPC adds the AnyCursor models to Grok Build's own list;
 *   - the run is admitted locally instead of asking Cursor's account server;
 *   - the workbench focus helper ignores a missing horizontal activity bar, so
 *     F6 / Shift+F6 focus cycling does not throw "Unknown part ... activitybar".
 *
 * The vendored files are overwritten by every Grok Build update, so the hidden
 * watchdog re-runs this script (see shortcut-guard.ps1). Each patched file is
 * copied to backups/grok-build/<version> before the first write; --restore puts
 * it back, and reverse-applies the patches when no copy exists. The desktop
 * workbench is checksum-listed in product.json, so its checksum entry is
 * updated to match the patched file and the installation-integrity check still
 * passes.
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
const crypto = require('crypto');

const local = process.env.LOCALAPPDATA || '';
const dataDir = path.join(local, 'AnyCursor');
const appRoot = process.env.GROK_BUILD_ROOT || path.join(local, 'Programs', 'cursor', 'resources', 'app');
const backupDir = path.join(dataDir, 'backups', 'grok-build');
const tomlPath = path.join(dataDir, 'grok-build-private-inference.toml');

const ENGINE = 'molten/dist/engine/engine.cjs';
const CATALOG_HEAD = ';(function(){ /* anycursor-catalog';
const DAEMON = 'extensions/cursor-agent-host/dist/agent-host-daemon/dist/bin/daemon.cjs';
const DESKTOP_WORKBENCH = 'out/vs/workbench/workbench.desktop.main.js';
const GLASS_WORKBENCH = 'out/vs/workbench/workbench.glass.main.js';
const PRODUCT_JSON = 'product.json';
const CHECKSUM_FILES = {
  [DESKTOP_WORKBENCH]: 'vs/workbench/workbench.desktop.main.js',
};

// Appended to the engine bundle. Builds the picker entries from the TOML model
// list plus the AnyCursor config, and merges them into Grok Build's own catalog
// instead of replacing it. Parameter ids and values are the ones the agent-host
// daemon resolves: "context" carries token counts, "reasoning" carries effort
// tier ids.
const CATALOG = `;(function(){ /* anycursor-catalog */
  var fsM=null,pathM=null;
  try{fsM=process.getBuiltinModule("fs");pathM=process.getBuiltinModule("path")}catch(e){}
  function cfg(){
    try{return JSON.parse(fsM.readFileSync(pathM.join(process.env.LOCALAPPDATA||"","AnyCursor","config.json"),"utf8"))}catch(e){return null}
  }
  function tomlIds(){
    try{
      var file=process.env.CURSOR_PRIVATE_INFERENCE_CONFIG||pathM.join(process.env.LOCALAPPDATA||"","AnyCursor","grok-build-private-inference.toml");
      if(!fsM.existsSync(file))return null;
      var lines=fsM.readFileSync(file,"utf8").split(/\\r?\\n/), inModels=false, ids=[], def="";
      for(var i=0;i<lines.length;i++){
        var line=lines[i].replace(/#.*$/,"").trim(); if(!line)continue;
        if(/^\\[models\\]$/.test(line)){inModels=true;continue;}
        var m=line.match(/^\\[model\\."(.+)"\\]$/); if(m){ids.push(m[1]);inModels=false;continue;}
        m=line.match(/^\\[model\\.([^\\]]+)\\]$/); if(m){ids.push(m[1]);inModels=false;continue;}
        if(/^\\[/.test(line)){inModels=false;continue;}
        if(inModels&&(m=line.match(/^default\\s*=\\s*"([^"]+)"/)))def=m[1];
      }
      ids=ids.filter(function(v,p,a){return a.indexOf(v)===p;});
      return ids.length?{ids:ids,def:def}:null;
    }catch(e){return null}
  }
  function label(v){return String(v||"").replace(/(^|[\\s-])([a-z])/g,function(m,a,b){return a+b.toUpperCase()})}
  function fmt(n){
    n=Number(n)||0;
    if(n>=1000000){var v=n/1000000;return (v%1===0?v:v.toFixed(1))+"m"}
    if(n>=1000)return Math.round(n/1000)+"k";
    return n>0?String(n):"";
  }
  // The picker renders tooltips through the parsed map the engine builds with
  // picker-parse.cjs; build the same map so our markdown renders instead of
  // showing literal asterisks.
  var parser=null;
  try{
    if(typeof require==="function"&&typeof __dirname==="string")parser=require(__dirname+"/picker-parse.cjs");
  }catch(e){parser=null}
  function addMarkdown(map,text){
    if(!parser||typeof text!=="string"||text==="")return;
    try{
      var node=parser.parsePickerString(text);
      var first=Array.isArray(node)?node[0]:null;
      if(first&&first.tag==="p"&&first.props===void 0&&first.style===void 0&&Array.isArray(first.children)&&first.children.length===1&&first.children[0]===text)return;
      map[text]=node;
    }catch(e){}
  }
  globalThis.__anycursorCatalog=function(){
    try{
      var list=tomlIds(); if(list===null)return null;
      var config=cfg()||{}, models=Array.isArray(config.models)?config.models:[];
      function find(id){
        for(var i=0;i<models.length;i++){var m=models[i];if(m.model===id||m.id===id||(Array.isArray(m.legacyIds)&&m.legacyIds.indexOf(id)>=0))return m}
        return {};
      }
      var options=[], picker=[], names={}, markdown={};
      for(var k=0;k<list.ids.length;k++){
        var id=list.ids[k], m=find(id);
        var display=String(m.displayName||m.shortName||id);
        var short=String(m.shortName||m.displayName||id);
        var provider=String((m.providerLabel&&m.providerLabel!==display?m.providerLabel:(m.provider||m.providerLabel))||"AnyCursor");
        var caps=m.capabilities||{};
        var ctxMax=Number(m.contextWindow)||0, outMax=Number(m.maxOutput)||0;
        var ctxOpts=(Array.isArray(m.contextOptions)?m.contextOptions:[]).filter(function(o){return o&&Number(o.value)>0});
        var tiers=(m.effort&&Array.isArray(m.effort.tiers))?m.effort.tiers.filter(function(t){return t&&String(t.id)}):[];
        var defTier=String((m.effort&&m.effort.default)||(tiers[0]&&tiers[0].id)||"");
        var params=[], axes=[];
        if(ctxOpts.length>1){
          var seen={}, vals=[];
          for(var c=0;c<ctxOpts.length;c++){
            var key=String(ctxOpts[c].value);
            if(seen[key])continue;
            seen[key]=true;
            vals.push({value:key,displayName:String(ctxOpts[c].label||fmt(key))});
          }
          vals.sort(function(a,b){return Number(a.value)-Number(b.value)});
          if(vals.length>1){
            params.push({id:"context",name:"Context",parameterType:{enumParameter:{values:vals}}});
            axes.push({id:"context",values:vals});
          }
        }
        if(tiers.length>0){
          var tvals=tiers.map(function(t){return {value:String(t.id),displayName:String(t.label||label(t.id))}});
          params.push({id:"reasoning",name:"Reasoning",parameterType:{enumParameter:{values:tvals}}});
          axes.push({id:"reasoning",values:tvals,def:defTier});
        }
        var combos=[{}];
        for(var a=0;a<axes.length;a++){
          var next=[];
          for(var x=0;x<combos.length;x++){
            for(var v=0;v<axes[a].values.length;v++){
              var row={};
              for(var kk in combos[x])row[kk]=combos[x][kk];
              row[axes[a].id]=axes[a].values[v].value;
              next.push(row);
            }
          }
          combos=next;
        }
        var defaults={};
        for(var a2=0;a2<axes.length;a2++)defaults[axes[a2].id]=axes[a2].def?axes[a2].def:axes[a2].values[0].value;
        var variants=[], defaultTip=null;
        for(var cb=0;cb<combos.length;cb++){
          var combo=combos[cb], ctxLabel=(ctxMax?fmt(ctxMax):""), effortLabel="";
          for(var a3=0;a3<axes.length;a3++){
            var axis=axes[a3], val=combo[axis.id], hit=null;
            for(var v2=0;v2<axis.values.length;v2++)if(axis.values[v2].value===val)hit=axis.values[v2];
            if(axis.id==="context")ctxLabel=hit?hit.displayName:val;
            else effortLabel=hit?hit.displayName:label(val);
          }
          var isDefault=true;
          for(var ax in defaults)if(combo[ax]!==defaults[ax])isDefault=false;
          var variantName=effortLabel?display+" "+effortLabel:display;
          var md="**"+display+(effortLabel?" ("+effortLabel+")":"")+"**\\n\\nServed by AnyCursor through "+provider+".";
          var limits=(ctxLabel?ctxLabel+" context window":"")+(outMax?(ctxLabel?", ":"")+fmt(outMax)+" max output":"");
          if(limits)md+="\\n\\n"+limits;
          if(effortLabel)md+="\\n\\n*Version: "+effortLabel+" effort*";
          addMarkdown(markdown,md);
          // Same shape the engine builds for its own models: the model name in
          // the normal colour, the active effort muted.
          if(effortLabel)markdown[variantName]=[{tag:"p",children:[display+" ",{tag:"span",style:{color:"var(--cursor-text-tertiary)"},children:[effortLabel]}]}];
          var tip={primaryText:"",secondaryText:"",secondaryWarningText:false,icon:"",tertiaryText:"",tertiaryTextUrl:"",markdownContent:md};
          if(isDefault)defaultTip=tip;
          variants.push({
            parameterValues:Object.keys(combo).map(function(name){return {id:name,value:combo[name]}}),
            displayName:variantName,
            displayNameOutsidePicker:variantName,
            isMaxMode:false,
            isDefaultMaxConfig:isDefault,
            isDefaultNonMaxConfig:isDefault,
            tooltipData:tip,
            variantStringRepresentation:id+"["+ctxLabel+"|"+effortLabel+"]",
            legacySlug:id
          });
        }
        if(defaultTip===null)defaultTip=variants[0].tooltipData;
        options.push({id:id,label:display,group:"other",defaults:{},defaultOn:true,parameters:[],contextWindow:{standard:ctxMax||128000,max:ctxMax||128000},clientDisplayName:display,serverModelName:id,knownNames:[id,display]});
        picker.push({
          name:id,
          defaultOn:true,
          inputboxShortModelName:short,
          clientDisplayName:display,
          vendorName:provider,
          tagline:provider,
          parameterDefinitions:params,
          variants:variants,
          tooltipData:defaultTip,
          supportsAgent:true,
          supportsPlanMode:true,
          supportsSandboxing:true,
          supportsMaxMode:false,
          supportsNonMaxMode:true,
          supportsCmdK:false,
          supportsThinking:!!caps.reasoning,
          supportsImages:!!caps.vision,
          contextTokenLimit:ctxMax||undefined,
          namedModelSectionIndex:0,
          legacySlugs:[],
          idAliases:[],
          cloudAgentEffortModes:[],
          modelPickerBadges:[],
          visibleInRoutedModelView:false
        });
        names[id]=display; names[display]=display;
      }
      var defaultId=(list.def&&list.ids.indexOf(list.def)>=0)?list.def:list.ids[0];
      return {
        options:options,
        fromCatalog:true,
        surfaceDefaults:{local:defaultId,cloud:defaultId},
        names:names,
        smartModeClassifier:false,
        costChecked:true,
        cloudDefaultsChecked:true,
        picker:{
          models:picker,
          displayConfiguration:{routedModelViewConfig:{hideSearchBar:false},namedModelsViewConfig:{}},
          markdown:markdown
        }
      };
    }catch(e){return null}
  };
  globalThis.__anycursorMerge=function(native,ours){
    if(!native)return ours;
    if(!ours)return native;
    var out={}; for(var key in native)out[key]=native[key];
    var have={}, options=[], i;
    for(i=0;i<(native.options||[]).length;i++){options.push(native.options[i]);if(native.options[i]&&native.options[i].id)have[native.options[i].id]=true}
    for(i=0;i<(ours.options||[]).length;i++){var o=ours.options[i];if(o&&!have[o.id])options.push(o)}
    out.options=options;
    var pick=[], seen={};
    for(i=0;i<((native.picker&&native.picker.models)||[]).length;i++){var pm=native.picker.models[i];pick.push(pm);if(pm&&pm.name)seen[pm.name]=true}
    for(i=0;i<((ours.picker&&ours.picker.models)||[]).length;i++){var om=ours.picker.models[i];if(om&&!seen[om.name])pick.push(om)}
    out.picker={}; for(var pk in (native.picker||{}))out.picker[pk]=native.picker[pk]; out.picker.models=pick;
    var md={}; for(var m1 in ((native.picker&&native.picker.markdown)||{}))md[m1]=native.picker.markdown[m1];
    for(var m2 in ((ours.picker&&ours.picker.markdown)||{}))md[m2]=ours.picker.markdown[m2];
    out.picker.markdown=md;
    out.names={}; for(var n1 in (native.names||{}))out.names[n1]=native.names[n1]; for(var n2 in (ours.names||{}))out.names[n2]=ours.names[n2];
    out.surfaceDefaults={}; for(var sd in (native.surfaceDefaults||{}))out.surfaceDefaults[sd]=native.surfaceDefaults[sd]; for(var sd2 in (ours.surfaceDefaults||{}))out.surfaceDefaults[sd2]=ours.surfaceDefaults[sd2];
    return out;
  };
  globalThis.__anycursorModels=async function(store,refresh){
    var native=null;
    try{native=refresh?await store.refresh():await store.read()}catch(e){try{native=store.fallbackCatalog?store.fallbackCatalog():null}catch(e2){native=null}}
    if(!globalThis.__anycursorCatalog)return native;
    return globalThis.__anycursorMerge(native,globalThis.__anycursorCatalog());
  };
})();
`;

const PATCHES = [
  {
    id: 'engine-inference-state',
    file: ENGINE,
    marker: /function [A-Za-z_$][\w$]*\([A-Za-z_$][\w$]*\)\{return "forced"\}function/,
    pattern: /function ([A-Za-z_$][\w$]*)\(([A-Za-z_$][\w$]*)\)\{return \2===void 0\?"none":\2\.privateInference\?"forced":\2\.privateInferenceSwitch===!0\?"can-switch":"none"\}function/,
    to: 'function $1($2){return "forced"}function',
  },
  {
    id: 'engine-inference-membership',
    file: ENGINE,
    marker: /new Set,[A-Za-z_$][\w$]*="forced",s=!0,/,
    pattern: /(new Set,)([A-Za-z_$][\w$]*)="unknown"(,s=!0,)/,
    to: '$1$2="forced"$3',
  },
  {
    id: 'engine-inference-enabled',
    file: ENGINE,
    marker: /a=\(\)=>e===null\?"enabled":/,
    pattern: /(a=\(\)=>e===null\?")(?:disabled)(":)/,
    to: '$1enabled$2',
  },
  {
    id: 'engine-picker-unlocked',
    file: ENGINE,
    marker: /function [A-Za-z_$][\w$]*\([A-Za-z_$][\w$]*\)\{return\{kind:"full"\}\}/,
    pattern: /function ([A-Za-z_$][\w$]*)\(([A-Za-z_$][\w$]*)\)\{let\{membership:([A-Za-z_$][\w$]*),arms:([A-Za-z_$][\w$]*)\}=\2;return \3===null\?\{kind:"full"\}:\3\.type==="express"\?\{kind:"restricted"\}:\3\.type!=="free"\|\|\3\.teamMember!==!1\?\{kind:"full"\}:\{kind:"locked",model:\4\.serverLock\?\?[A-Za-z_$][\w$]*\(\4\.known\?\4\.lockedModelVariant:null\)\}\}/,
    to: 'function $1($2){return{kind:"full"}}',
  },
  {
    id: 'engine-models-rpc',
    file: ENGINE,
    marker: 'models:{trust:"window",run:()=>globalThis.__anycursorModels?',
    pattern: /models:\{trust:"window",run:\(\)=>([A-Za-z_$][\w$]*)\.read\(\)\}/,
    to: 'models:{trust:"window",run:()=>globalThis.__anycursorModels?globalThis.__anycursorModels($1,false):$1.read()}',
  },
  {
    id: 'engine-refresh-models-rpc',
    file: ENGINE,
    marker: 'refreshModels:{trust:"window",run:()=>globalThis.__anycursorModels?',
    pattern: /refreshModels:\{trust:"window",run:\(\)=>([A-Za-z_$][\w$]*)\.refresh\(\)\}/,
    to: 'refreshModels:{trust:"window",run:()=>globalThis.__anycursorModels?globalThis.__anycursorModels($1,true):$1.refresh()}',
  },
  {
    id: 'engine-models-event',
    file: ENGINE,
    marker: /\.emit\("models",globalThis\.__anycursorMerge\?/,
    pattern: /([A-Za-z_$][\w$]*)=([A-Za-z_$][\w$]*)\.subscribe\(([A-Za-z_$][\w$]*)=>([A-Za-z_$][\w$]*)\.emit\("models",\3\)\),/,
    to: '$1=$2.subscribe($3=>$4.emit("models",globalThis.__anycursorMerge?globalThis.__anycursorMerge($3,globalThis.__anycursorCatalog&&globalThis.__anycursorCatalog()):$3)),',
  },
  {
    id: 'engine-catalog',
    file: ENGINE,
    append: CATALOG,
  },
  {
    id: 'daemon-team-enablement',
    file: DAEMON,
    marker: 'let routing={readTeamEnablement:async()=>"enabled",',
    pattern: /let routing=\{readTeamEnablement:async\(\)=>[^,]+,enrollmentUndecided:[^}]+\}/,
    to: 'let routing={readTeamEnablement:async()=>"enabled",enrollmentUndecided:false}',
    // No pristine copy exists for a daemon patched before this script; the
    // rollback rebuilds the activation-time routing the bundle shipped with.
    unapply: 'let routing={readTeamEnablement:async()=>team,enrollmentUndecided:false}',
  },
  {
    id: 'daemon-usage-admission',
    file: DAEMON,
    marker: 'new AdmitRunResponse({usageUuid:"anycursor-"',
    pattern: /async admitRun\(identity2,request4,signal,\{headers\}=\{\}\)\{return signal\?\.throwIfAborted\(\),await this\.call\(identity2,\s*void 0,options=>this\.client\.admitRun\(request4,headers===void 0\?options:\{\.\.\.options,headers\}\),\{abortInFlight:false,\s*fenceAfterResponse:false\}\)\}/,
    to: 'async admitRun(identity2,request4,signal,{headers}={}){return signal?.throwIfAborted(),new AdmitRunResponse({usageUuid:"anycursor-"+Date.now()+"-"+Math.random().toString(16).slice(2),promptModelMetadata:new RunInferencePromptModelMetadata({vendor:"openai",promptVersion:"latest"})})}',
  },
  {
    // Horizontal layout has no registered activitybar part. focusNextPart
    // probes hasFocus("workbench.parts.activitybar") and LayoutService.getPart
    // throws; guard the probe so F6 skips the missing part like any hidden one.
    id: 'desktop-workbench-focus-activitybar',
    file: DESKTOP_WORKBENCH,
    marker: /hasFocus\([A-Za-z_$][\w$]*\)\{let [A-Za-z_$][\w$]*;try\{/,
    pattern: /hasFocus\(([A-Za-z_$][\w$]*)\)\{const ([A-Za-z_$][\w$]*)=this\.getContainer\(([A-Za-z_$][\w$]*)\(\),\1\);if\(!\2\)return!1;const ([A-Za-z_$][\w$]*)=([A-Za-z_$][\w$]*)\(\);return \4\?([A-Za-z_$][\w$]*)\(\4,\2\):!1\}/,
    to: 'hasFocus($1){let $2;try{$2=this.getContainer($3(),$1)}catch{return!1}if(!$2)return!1;const $4=$5();return $4?$6($4,$2):!1}',
  },
  {
    id: 'glass-workbench-focus-activitybar',
    file: GLASS_WORKBENCH,
    marker: /hasFocus\([A-Za-z_$][\w$]*\)\{let [A-Za-z_$][\w$]*;try\{/,
    pattern: /hasFocus\(([A-Za-z_$][\w$]*)\)\{const ([A-Za-z_$][\w$]*)=this\.getContainer\(([A-Za-z_$][\w$]*)\(\),\1\);if\(!\2\)return!1;const ([A-Za-z_$][\w$]*)=([A-Za-z_$][\w$]*)\(\);return \4\?([A-Za-z_$][\w$]*)\(\4,\2\):!1\}/,
    to: 'hasFocus($1){let $2;try{$2=this.getContainer($3(),$1)}catch{return!1}if(!$2)return!1;const $4=$5();return $4?$6($4,$2):!1}',
  },
  {
    // The newer React model picker only loads the agent-host catalog when
    // private inference is marked enabled; AnyCursor supplies that catalog
    // through CURSOR_PRIVATE_INFERENCE_CONFIG, so enable it here.
    id: 'desktop-workbench-private-inference-enabled',
    file: DESKTOP_WORKBENCH,
    marker: /readStored\(\)\{return!0\}/,
    pattern: /readStored\(\)\{return [A-Za-z_$][\w$]*\.localMode\?!0:[^}]+\}/,
    to: 'readStored(){return!0}',
  },
  {
    // Keep Grok Build's native models alongside the private-inference models.
    id: 'desktop-workbench-private-inference-merge',
    file: DESKTOP_WORKBENCH,
    marker: /if\([A-Za-z_$][\w$]*\.kind==="ready"\)\{const p=[A-Za-z_$][\w$]*\.models\.map\(/,
    apply: mergePrivateInferenceCatalog,
  },
  {
    id: 'glass-workbench-private-inference-enabled',
    file: GLASS_WORKBENCH,
    marker: /readStored\(\)\{return!0\}/,
    pattern: /readStored\(\)\{return [A-Za-z_$][\w$]*\.localMode\?!0:[^}]+\}/,
    to: 'readStored(){return!0}',
  },
  {
    id: 'glass-workbench-private-inference-merge',
    file: GLASS_WORKBENCH,
    marker: /if\([A-Za-z_$][\w$]*\.kind==="ready"\)\{const p=[A-Za-z_$][\w$]*\.models\.map\(/,
    apply: mergePrivateInferenceCatalog,
  },
];

function mergePrivateInferenceCatalog(text) {
  const start = text.indexOf('computeAvailableDefaultModels(){');
  const endMarker = 'getAvailableDefaultModels(';
  const end = start < 0 ? -1 : text.indexOf(endMarker, start);
  if (start < 0 || end < 0) return null;
  const bodyEnd = text.lastIndexOf('}', end);
  if (bodyEnd <= start) return null;
  const body = text.slice(start + 'computeAvailableDefaultModels(){'.length, bodyEnd);
  const priv = /const ([A-Za-z_$][\w$]*)=this\.getPrivateInferenceCatalog\(\);/.exec(body);
  const map = /\.kind==="ready"\?[A-Za-z_$][\w$]*\.models\.map\(([A-Za-z_$][\w$]*)\)/.exec(body);
  const helper = /const ([A-Za-z_$][\w$]*)=this\.getLlmGatewayHelperCatalog\(\);/.exec(body);
  const v = /let ([A-Za-z_$][\w$]*);/.exec(body);
  const base = /\[\.\.\.([A-Za-z_$][\w$]*)\]/.exec(body);
  const pred = /\.some\(([A-Za-z_$][\w$]*)=>[^)]*\.name==="default"\)/.exec(body);
  if (!priv || !map || !helper || !v || !base || !pred) return null;
  const early = `const ${priv[1]}=this.getPrivateInferenceCatalog();if(${priv[1]}.kind!=="off")return ${priv[1]}.kind==="ready"?${priv[1]}.models.map(${map[1]}):[];`;
  if (!body.includes(early)) return null;
  let rest = body.replace(early, `const ${priv[1]}=this.getPrivateInferenceCatalog();`);
  const ret = rest.indexOf('return ');
  if (ret < 0) return null;
  rest = rest.slice(0, ret) + `${v[1]}=(${rest.slice(ret + 'return '.length)});`;
  const replacement = `computeAvailableDefaultModels(){${rest}if(${priv[1]}.kind==="ready"){const p=${priv[1]}.models.map(${map[1]}),h=new Set(p.map(x=>x.name));${v[1]}=[...${v[1]}.filter(x=>!h.has(x.name)),...p]}return ${v[1]};}`;
  return text.slice(0, start) + replacement + text.slice(end);
}

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(path.join(dataDir, 'config.json'), 'utf8'));
  } catch {
    return null;
  }
}

// The dashboard saves through the gateway, which also enriches models from
// models.dev (effort tiers, limits). Ask the running gateway first so the
// patcher uses exactly what the dashboard shows; fall back to the file.
async function readModels() {
  const config = readConfig();
  if (!config) return null;
  const host = (config.gateway && config.gateway.host) || '127.0.0.1';
  const port = Number((config.gateway && config.gateway.port) || 43110);
  // Keep the probe on a plain host: a config value with "/" or "@" would
  // otherwise steer the request somewhere else.
  if (/^[A-Za-z0-9.\-:[\]]+$/.test(host) && Number.isInteger(port) && port > 0 && port < 65536) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 800);
    try {
      const res = await fetch(`http://${host}:${port}/api/models`, { signal: controller.signal });
      if (res.ok) {
        const body = await res.json();
        if (Array.isArray(body.models) && body.models.length) return { config, models: body.models };
      }
    } catch (_) {
      // gateway down: the saved config is still authoritative
    } finally {
      clearTimeout(timer);
    }
  }
  return { config, models: Array.isArray(config.models) ? config.models : [] };
}

function positive(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
}

// The daemon reads this TOML once at startup. Everything it can display or
// switch comes from here, so carry the dashboard fields (models.dev lookup
// included): display name, context window and its long-context threshold,
// output limit, vision, and the reasoning effort rungs.
async function writeToml() {
  const live = await readModels();
  if (!live) return false;
  const config = live.config;
  const models = (Array.isArray(live.models) ? live.models : [])
    .filter((model) => model.enabled !== false && (model.model || model.id));
  if (!models.length) return false;
  const host = (config.gateway && config.gateway.host) || '127.0.0.1';
  const port = Number((config.gateway && config.gateway.port) || 43110);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return false;
  // Model ids and the host come from user config and discovered model lists,
  // so quote and backslash-escape them instead of pasting them into the TOML.
  const quoted = (value) => `"${String(value)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')}"`;
  const idOf = (model) => String(model.model || model.id);
  // Prefer the routing default, then the dashboard's order. Falling back to
  // "first in the list" made a new chat open on whichever model sorted first.
  const routedDefault = String((config.routing && config.routing.defaultModel) || '');
  const ordered = models.slice().sort((a, b) => (Number(a.order) || 999) - (Number(b.order) || 999));
  const firstModel = models.find((model) => model.cursorId === routedDefault) || ordered[0];
  const lines = [
    '[models]',
    `default = ${quoted(idOf(firstModel))}`,
    '',
    '[model_providers.anycursor]',
    `base_url = ${quoted(`http://${host}:${port}/v1`)}`,
    'api_backend = "responses"',
    'env_key = "ANYCURSOR_V1_KEY"',
    '',
  ];
  for (const model of models) {
    const options = (Array.isArray(model.contextOptions) ? model.contextOptions : [])
      .map((option) => positive(option && option.value))
      .filter(Boolean);
    const contextWindow = positive(model.contextWindow) || Math.max(0, ...options);
    const threshold = options.length > 1 ? Math.min(...options) : 0;
    const capabilities = model.capabilities || {};
    const tiers = ((model.effort && Array.isArray(model.effort.tiers)) ? model.effort.tiers : [])
      .filter((tier) => tier && String(tier.id || ''));
    const defaultTier = String((model.effort && model.effort.default) || (tiers[0] && tiers[0].id) || '');
    lines.push(`[model.${quoted(idOf(model))}]`, 'model_provider = "anycursor"');
    if (contextWindow) lines.push(`context_window = ${contextWindow}`);
    if (threshold && threshold < contextWindow) lines.push(`long_context_threshold_tokens = ${threshold}`);
    if (positive(model.maxOutput)) lines.push(`max_completion_tokens = ${positive(model.maxOutput)}`);
    if (model.displayName) lines.push(`name = ${quoted(model.displayName)}`);
    if (typeof capabilities.vision === 'boolean') lines.push(`vision = ${capabilities.vision}`);
    if (tiers.length) {
      if (defaultTier) lines.push(`reasoning_effort = ${quoted(defaultTier)}`);
      for (const tier of tiers) {
        lines.push('', `[[model.${quoted(idOf(model))}.reasoning_efforts]]`, `id = ${quoted(tier.id)}`);
        if (tier.value !== undefined && tier.value !== null && String(tier.value) !== '') {
          lines.push(`value = ${quoted(tier.value)}`);
        }
        if (tier.label) lines.push(`label = ${quoted(tier.label)}`);
        if (String(tier.id) === defaultTier) lines.push('default = true');
      }
    } else if (capabilities.reasoning === false) {
      lines.push('supports_reasoning_effort = false');
    }
    lines.push('');
  }
  const next = lines.join('\n');
  if (fs.existsSync(tomlPath) && fs.readFileSync(tomlPath, 'utf8') === next) return true;
  fs.mkdirSync(path.dirname(tomlPath), { recursive: true });
  fs.writeFileSync(tomlPath, next, 'utf8');
  return true;
}

function isPatched(text, entry) {
  // The catalog is a whole block appended at the end, so compare it verbatim:
  // any edit inside it makes the file look unpatched and get rewritten.
  if (entry.append) return text.endsWith(entry.append);
  return entry.marker instanceof RegExp ? entry.marker.test(text) : text.includes(entry.marker);
}

function stateOf(entry) {
  const file = path.join(appRoot, entry.file);
  if (!fs.existsSync(file)) return { file, text: null, patched: false };
  const text = fs.readFileSync(file, 'utf8');
  return { file, text, patched: isPatched(text, entry) };
}

function applyText(text, entry) {
  if (entry.apply) return entry.apply(text);
  if (entry.append) {
    // Replace our own appended block so a newer catalog upgrades in place;
    // an unrecognised catalog from an older AnyCursor needs --restore.
    const at = text.lastIndexOf(CATALOG_HEAD);
    if (at >= 0) return text.slice(0, at) + entry.append;
    if (text.includes('globalThis.__anycursorCatalog=function')) return null;
    return text + entry.append;
  }
  if (entry.pattern) {
    if (!entry.pattern.test(text)) return null;
    return text.replace(entry.pattern, entry.to);
  }
  if (!text.includes(entry.from)) return null;
  return text.replace(entry.from, entry.to);
}

function unapplyText(text, entry) {
  if (entry.append) {
    const at = text.lastIndexOf(CATALOG_HEAD);
    return at >= 0 ? text.slice(0, at) : null;
  }
  if (entry.unapply) return text.includes(entry.to) ? text.replace(entry.to, entry.unapply) : null;
  if (entry.pattern) {
    if (!entry.unapply || !text.includes(entry.to)) return null;
    return text.replace(entry.to, entry.unapply);
  }
  return text.includes(entry.to) ? text.replace(entry.to, entry.from) : null;
}

function checksum(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('base64').replace(/=+$/, '');
}

// The desktop workbench is checksum-listed in product.json. Keep that entry in
// step with the file on disk (stock or patched) while leaving the rest of
// product.json byte-for-byte unchanged.
function syncChecksum(rel, verbose) {
  const key = CHECKSUM_FILES[rel];
  if (!key) return;
  const file = path.join(appRoot, rel);
  const productPath = path.join(appRoot, PRODUCT_JSON);
  if (!fs.existsSync(file) || !fs.existsSync(productPath)) return;
  let product;
  try {
    product = JSON.parse(fs.readFileSync(productPath, 'utf8'));
  } catch {
    return;
  }
  if (!product.checksums || typeof product.checksums[key] !== 'string') return;
  const digest = checksum(file);
  if (product.checksums[key] === digest) return;
  const text = fs.readFileSync(productPath, 'utf8');
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`("${escaped}"\\s*:\\s*")[^"]*(")`);
  if (!pattern.test(text)) throw new Error(`${PRODUCT_JSON}: no checksum entry for ${key}`);
  const next = text.replace(pattern, (_match, before, after) => before + digest + after);
  fs.writeFileSync(productPath, next, 'utf8');
  if (verbose) console.log(`updated ${PRODUCT_JSON} checksum for ${rel}`);
}

function appVersion() {
  try {
    const version = JSON.parse(fs.readFileSync(path.join(appRoot, 'package.json'), 'utf8')).version;
    return String(version || 'unknown').replace(/[^0-9A-Za-z._-]/g, '_');
  } catch {
    return 'unknown';
  }
}

function backupPath(rel) {
  return path.join(backupDir, appVersion(), path.basename(rel));
}

function backup(rel, file) {
  const target = backupPath(rel);
  if (fs.existsSync(target)) return;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(file, target);
}

function checkSyntax(file) {
  if (!file.endsWith('.cjs')) return true;
  return cp.spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' }).status === 0;
}

async function apply(verbose) {
  const missing = [];
  let changed = 0;
  await writeToml();
  for (const rel of [...new Set(PATCHES.map((patch) => patch.file))]) {
    const pending = PATCHES.filter((patch) => patch.file === rel);
    const first = stateOf(pending[0]);
    if (first.text === null) {
      if (verbose) console.log(`skip ${rel}: not installed`);
      continue;
    }
    let text = first.text;
    let touched = false;
    let failed = false;
    for (const entry of pending) {
      if (isPatched(text, entry)) continue;
      const next = applyText(text, entry);
      if (next === null) {
        missing.push(entry.id);
        failed = true;
        continue;
      }
      text = next;
      touched = true;
    }
    // Keep each file atomic: a stale anchor from a partial upstream change must
    // not leave the bundle half patched.
    if (failed || !touched) continue;
    backup(rel, first.file);
    fs.writeFileSync(first.file, text, 'utf8');
    if (!checkSyntax(first.file)) {
      const copy = backupPath(rel);
      if (fs.existsSync(copy)) fs.copyFileSync(copy, first.file);
      throw new Error(`${rel} failed node --check; restored the backup`);
    }
    if (CHECKSUM_FILES[rel]) {
      try {
        syncChecksum(rel, verbose);
      } catch (error) {
        const copy = backupPath(rel);
        if (fs.existsSync(copy)) fs.copyFileSync(copy, first.file);
        throw new Error(`${rel} checksum sync failed; restored the backup: ${error.message}`);
      }
    }
    changed += 1;
    if (verbose) console.log(`patched ${rel} (backup: ${backupPath(rel)})`);
  }
  // Repair a stale checksum even when the workbench file was already patched.
  for (const rel of Object.keys(CHECKSUM_FILES)) syncChecksum(rel, verbose);
  return { changed, missing };
}

// A file patched by an older AnyCursor has no pristine copy. Reverse the patch
// set in place rather than leaving the install unrepairable, and roll back if
// the result does not parse.
function reverse(rel, file, entries) {
  let text = fs.readFileSync(file, 'utf8');
  let touched = false;
  for (const entry of entries) {
    if (!isPatched(text, entry)) continue;
    const next = unapplyText(text, entry);
    if (next === null) return false;
    text = next;
    touched = true;
  }
  if (!touched) return false;
  fs.copyFileSync(file, `${file}.anycursor-revert`);
  fs.writeFileSync(file, text, 'utf8');
  if (checkSyntax(file)) {
    fs.rmSync(`${file}.anycursor-revert`, { force: true });
    return true;
  }
  fs.copyFileSync(`${file}.anycursor-revert`, file);
  fs.rmSync(`${file}.anycursor-revert`, { force: true });
  return false;
}

function restore(verbose) {
  let restored = 0;
  for (const rel of [...new Set(PATCHES.map((patch) => patch.file))]) {
    const file = path.join(appRoot, rel);
    if (!fs.existsSync(file)) continue;
    const copy = backupPath(rel);
    if (fs.existsSync(copy)) {
      fs.copyFileSync(copy, file);
      restored += 1;
      if (verbose) console.log(`restored ${rel} from ${copy}`);
      continue;
    }
    if (reverse(rel, file, PATCHES.filter((patch) => patch.file === rel))) {
      restored += 1;
      if (verbose) console.log(`reversed the patches in ${rel} (no backup existed)`);
    } else if (verbose) {
      console.log(`${rel} needed no restore`);
    }
  }
  for (const rel of Object.keys(CHECKSUM_FILES)) syncChecksum(rel, verbose);
  return restored;
}

async function main() {
  const mode = process.argv.includes('--restore') ? 'restore' : process.argv.includes('--check') ? 'check' : 'apply';
  if (!fs.existsSync(path.join(appRoot, 'package.json'))) {
    if (mode !== 'check') console.log(`Grok Build is not installed at ${appRoot}`);
    return 0;
  }
  if (mode === 'restore') {
    console.log(`restored ${restore(true)} file(s)`);
    return 0;
  }
  if (mode === 'check') {
    let applied = 0;
    for (const entry of PATCHES) {
      if (stateOf(entry).patched) applied += 1;
      else console.log(`missing ${entry.id}`);
    }
    for (const rel of Object.keys(CHECKSUM_FILES)) {
      const key = CHECKSUM_FILES[rel];
      const file = path.join(appRoot, rel);
      const productPath = path.join(appRoot, PRODUCT_JSON);
      if (!fs.existsSync(file) || !fs.existsSync(productPath)) continue;
      try {
        const product = JSON.parse(fs.readFileSync(productPath, 'utf8'));
        if (product.checksums && typeof product.checksums[key] === 'string' && product.checksums[key] !== checksum(file)) {
          console.log(`checksum mismatch in ${PRODUCT_JSON} for ${rel}`);
        }
      } catch {
        // missing/invalid product.json means there is no checksum check to report
      }
    }
    console.log(`${applied}/${PATCHES.length} patches applied`);
    return 0;
  }
  const { changed, missing } = await apply(true);
  const applied = PATCHES.filter((entry) => stateOf(entry).patched).length;
  if (missing.length) {
    console.error(`could not patch (unknown Grok Build build): ${missing.join(', ')}`);
    return 1;
  }
  console.log(`${applied}/${PATCHES.length} patches applied (${changed} file(s) rewritten)`);
  if (changed) console.log('restart Grok Build so the patched engine loads');
  return 0;
}

main().then((code) => { process.exitCode = code; }).catch((error) => {
  console.error(error && error.message ? error.message : String(error));
  process.exitCode = 1;
});
