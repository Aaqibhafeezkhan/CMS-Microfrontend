(function () {
  'use strict';
  var BASE=window.location.pathname.startsWith('/cms-root-orchestration')?'/cms-root-orchestration':'';
  var KEYS={articles:'cms_articles',comments:'cms_collaboration_comments',activity:'cms_collaboration_activity',media:'cms_assets',session:'cms_session'};
  var LABELS={articles:'Articles',comments:'Comments',activity:'Activity',media:'Media assets'};
  function fallbackInspect(key){
    var raw;
    try{raw=localStorage.getItem(key);}catch(_){return {key:key,status:'unavailable',value:[],raw:null,message:'Browser storage could not be read.'};}
    if(raw===null)return {key:key,status:'missing',value:[],raw:null,message:''};
    var value;
    try{value=JSON.parse(raw);}catch(_){return {key:key,status:'malformed',value:[],raw:raw,message:'Saved data is not valid JSON.'};}
    if(!Array.isArray(value))return {key:key,status:'non-array',value:[],raw:raw,message:'Saved data is not a list.'};
    return {key:key,status:'ok',value:value,raw:raw,message:''};
  }
  function inspect(key){
    if(window.CMSPlatform&&typeof window.CMSPlatform.inspectCollection==='function')return window.CMSPlatform.inspectCollection(key);
    return fallbackInspect(key);
  }
  function recoveryEntries(){
    if(window.CMSPlatform&&typeof window.CMSPlatform.getRecoveryState==='function')return window.CMSPlatform.getRecoveryState();
    var entries=[];
    Object.keys(KEYS).forEach(function(name){
      if(name==='session')return;
      var state=inspect(KEYS[name]);
      if(state.status==='malformed'||state.status==='non-array'||state.status==='unavailable')entries.push({key:KEYS[name],collection:name,status:state.status,raw:state.raw,message:state.message});
    });
    return entries;
  }
  function recover(key,action){
    if(window.CMSPlatform&&typeof window.CMSPlatform.recoverCollection==='function')window.CMSPlatform.recoverCollection(key,action);
    render();
  }
  function currentSession(){try{return window.CMSPlatform?window.CMSPlatform.getSession():JSON.parse(localStorage.getItem(KEYS.session)||'null');}catch(_){return null;}}
  function node(tag,cls,text){var item=document.createElement(tag);if(cls)item.className=cls;if(text!==undefined)item.textContent=text;return item;}
  function metric(label,value,detail){var item=node('article','cms-metric-card');item.appendChild(node('span','cms-metric-label',label));item.appendChild(node('strong','cms-metric-value',String(value)));item.appendChild(node('small','cms-metric-detail',detail));return item;}
  function recoveryNotice(){
    var entries=recoveryEntries();if(!entries.length)return null;
    var panel=node('section','cms-recovery-notice');panel.setAttribute('role','alert');
    panel.appendChild(node('h3','','Some saved data needs attention'));
    panel.appendChild(node('p','','The workspace found saved data it could not read. Nothing has been overwritten. Choose what to do with each collection.'));
    entries.forEach(function(entry){
      var row=node('div','cms-recovery-row');
      row.appendChild(node('strong','',(LABELS[entry.collection]||entry.key)+' ('+entry.status+')'));
      row.appendChild(node('p','',entry.message||''));
      if(entry.raw!==null&&entry.raw!==undefined){var preview=String(entry.raw);row.appendChild(node('code','cms-recovery-preview',preview.length>120?preview.slice(0,120)+'…':preview));}
      var actions=node('div','cms-recovery-actions');
      if(entry.status==='malformed'||entry.status==='non-array'){
        var backup=node('button','cms-recovery-backup','Back up and reset');backup.type='button';
        backup.addEventListener('click',function(){recover(entry.key,'backup-and-reset');});actions.appendChild(backup);
        var discard=node('button','cms-recovery-discard','Discard and reset');discard.type='button';
        discard.addEventListener('click',function(){recover(entry.key,'reset');});actions.appendChild(discard);
      }
      var keep=node('button','cms-recovery-keep','Keep data');keep.type='button';
      keep.addEventListener('click',function(){recover(entry.key,'keep');});actions.appendChild(keep);
      row.appendChild(actions);panel.appendChild(row);
    });
    return panel;
  }
  function render(){
    var host=document.getElementById('cms-dashboard');if(!host)return;
    var articles=inspect(KEYS.articles).value,comments=inspect(KEYS.comments).value,activity=inspect(KEYS.activity).value,media=inspect(KEYS.media).value,session=currentSession();
    var counts={Draft:0,Review:0,Published:0,Archived:0};articles.forEach(function(a){var s=String(a.status||'Draft');if(counts[s]!==undefined)counts[s]++;});
    host.replaceChildren();
    var notice=recoveryNotice();if(notice)host.appendChild(notice);
    var header=node('div','cms-dashboard-header'),intro=node('div');
    intro.appendChild(node('p','cms-eyebrow','WORKSPACE OVERVIEW'));intro.appendChild(node('h2','cms-dashboard-title','Your CMS at a glance'));
    intro.appendChild(node('p','cms-dashboard-subtitle',session&&session.user?'Welcome back, '+(session.user.name||session.user.email||'there')+'. Here is what is happening across your workspace.':'Sign in to manage content and collaborate with your team.'));
    header.appendChild(intro);var actions=node('div','cms-dashboard-actions');
    [['Create article','/editorial'],['Open media library','/media'],['Collaboration','/collab']].forEach(function(item){var a=node('a','cms-dashboard-action',item[0]);a.href=BASE+item[1];actions.appendChild(a);});
    header.appendChild(actions);host.appendChild(header);
    var grid=node('div','cms-metric-grid');
    grid.appendChild(metric('Total articles',articles.length,'Across all editorial states'));grid.appendChild(metric('Drafts',counts.Draft,'Ready for more work'));
    grid.appendChild(metric('In review',counts.Review,'Awaiting editorial review'));grid.appendChild(metric('Published',counts.Published,'Live content items'));
    grid.appendChild(metric('Comments',comments.length,'Discussion contributions'));grid.appendChild(metric('Media assets',media.length,'Items in your library'));host.appendChild(grid);
    var lower=node('div','cms-dashboard-lower'),recent=node('section','cms-dashboard-panel');recent.appendChild(node('h3','','Recent activity'));
    if(!activity.length)recent.appendChild(node('p','cms-dashboard-empty','Activity will appear here as your team creates, edits, publishes, and discusses content.'));
    activity.slice().sort(function(a,b){return new Date(b.createdAt||b.timestamp||0)-new Date(a.createdAt||a.timestamp||0);}).slice(0,5).forEach(function(item){var row=node('div','cms-activity-row');row.appendChild(node('strong','',item.detail||item.message||item.title||item.type||'CMS activity'));row.appendChild(node('small','',item.createdAt||item.timestamp||''));recent.appendChild(row);});
    var quick=node('section','cms-dashboard-panel');quick.appendChild(node('h3','','Workspace modules'));
    [['Editorial','Manage drafts, reviews, and publishing.','/editorial'],['Collaboration','Discuss content and follow team activity.','/collab'],['Media library','Upload and organize digital assets.','/media']].forEach(function(item){var a=node('a','cms-module-link');a.href=BASE+item[2];a.appendChild(node('strong','',item[0]));a.appendChild(node('span','',item[1]));quick.appendChild(a);});
    lower.appendChild(recent);lower.appendChild(quick);host.appendChild(lower);
  }
  function mount(){var landing=document.getElementById('landing-page');if(!landing||document.getElementById('cms-dashboard'))return;var dashboard=node('section','cms-dashboard');dashboard.id='cms-dashboard';landing.replaceChildren(dashboard);render();}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount);else mount();
  ['storage','article:created','article:updated','article:status_changed','article:published','article:deleted','comment:created','comment:updated','comment:resolved','comment:deleted','media:uploaded','media:updated','media:deleted','auth:login','auth:logout','cms:auth:login','cms:auth:logout'].forEach(function(name){window.addEventListener(name,render);});
})();
