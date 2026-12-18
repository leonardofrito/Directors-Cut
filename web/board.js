/* Canvas → take tree → full preview. The live editors and generation path stay shared. */
(() => {
  document.body.classList.add('board-layout');
  $('shot-player-close').innerHTML=DirectorIcons.left;$('shot-player-close').setAttribute('aria-label','Back from video');
  const make=(tag,cls='',text='')=>{const n=document.createElement(tag);n.className=cls;if(text)n.textContent=text;return n;};
  const active=d=>['queued','submitting','pending','running','downloading'].includes(d?.status);
  function edgeNavigation(surface,previous,next,counter){
    if(!surface||!previous||!next)return;
    for(const [name,control] of [['left',previous],['right',next]]){const zone=make('div','media-edge-zone media-edge-'+name);control.classList.add('media-edge-arrow');zone.append(control);surface.append(zone);}
    if(counter)counter.classList.add('sr-only');
  }
  edgeNavigation($('shot-player-dialog'),$('shot-player-previous'),$('shot-player-next'),$('shot-player-position'));
  const boards={},inspectors={},presetDialogs={},aspectRatios=new Map();
  const thumbnailScales={};try{Object.assign(thumbnailScales,JSON.parse(localStorage.getItem('dc-thumbnail-scale-v1')||'{}'));}catch{}
  const thumbnailScale=make('input','thumbnail-scale');thumbnailScale.type='range';thumbnailScale.min='.45';thumbnailScale.max='1.8';thumbnailScale.step='any';thumbnailScale.setAttribute('aria-label','Thumbnail size');thumbnailScale.hidden=true;document.body.append(thumbnailScale);
  const scaleFor=()=>Math.max(.45,Math.min(1.8,Number(thumbnailScales[DirectorApps.id])||1));
  let scaleFrame=0,scaleSave;
  const saveScale=()=>{try{localStorage.setItem('dc-thumbnail-scale-v1',JSON.stringify(thumbnailScales));}catch{}};
  function paintScale(){thumbnailScale.style.setProperty('--slider-progress',((scaleFor()-.45)/1.35*100)+'%');}
  function resizeThumbnails(value){thumbnailScales[DirectorApps.id]=Math.max(.45,Math.min(1.8,value));thumbnailScale.value=String(scaleFor());paintScale();cancelAnimationFrame(scaleFrame);scaleFrame=requestAnimationFrame(()=>layout(DirectorApps.id==='asset-creation'?'asset':'video',true));}
  thumbnailScale.oninput=()=>resizeThumbnails(Number(thumbnailScale.value));thumbnailScale.onchange=saveScale;
  thumbnailScale.addEventListener('wheel',event=>{event.preventDefault();resizeThumbnails(scaleFor()-event.deltaY*(event.deltaMode===1?.012:.0008));clearTimeout(scaleSave);scaleSave=setTimeout(saveScale,180);},{passive:false});
  thumbnailScale.onkeydown=event=>{const delta=['ArrowRight','ArrowUp'].includes(event.key)? .01 :['ArrowLeft','ArrowDown'].includes(event.key)?-.01:0;if(delta){event.preventDefault();resizeThumbnails(scaleFor()+delta);saveScale();}};
  const bulk=make('div','board-bulk-actions');bulk.hidden=true;
  const bulkCount=make('span'),bulkDone=button('Done','subtle',()=>{const b=activeBulkBoard();if(b){b.bulkMode=false;b.bulkSelected.clear();syncBulk();}}),bulkMenu=make('details','board-sequence-download'),bulkTrigger=make('summary','','Download'),bulkChoices=make('div','board-sequence-download-menu');
  const bulkAll=button('Select all','subtle',()=>{const b=activeBulkBoard();if(!b||b.bulkBusy)return;b.bulkMode=true;for(const row of b.entries)b.bulkSelected.add(row.id);syncBulk();}),bulkDelete=button('Delete','board-bulk-delete',()=>safe(deleteBulk));
  bulkMenu.append(bulkTrigger,bulkChoices);bulk.append(bulkCount,bulkAll,bulkMenu,bulkDelete,bulkDone);$('app-switcher').after(bulk);
  function activeBulkBoard(){return boards[DirectorApps.id==='asset-creation'?'asset':'video'];}
  function clearBulk(b){b.bulkMode=false;b.bulkSelected.clear();}
  function toggleBulk(kind,row){const b=boards[kind];b.bulkMode=true;if(b.bulkSelected.has(row.id))b.bulkSelected.delete(row.id);else b.bulkSelected.add(row.id);syncBulk();}
  async function deleteBulk(){
    const b=activeBulkBoard();if(!b||b.bulkBusy||!b.bulkSelected.size||['cuts','cut-versions'].includes(b.level))return;
    const pid=project.id,kind=DirectorApps.id==='asset-creation'?'asset':'video',rows=b.entries.filter(r=>b.bulkSelected.has(r.id)),items=rows.flatMap(r=>r.result?r.family.map(d=>({shot_id:r.shot.id,draft_id:d.id})):b.level==='overview'?[{shot_id:r.shot.id}]:[{shot_id:r.shot.id,draft_id:r.draft.id}]);
    if(!await confirmAssetDeletion({name:rows.length+' selected items',message:`Delete ${rows.length} selected ${b.level==='overview'?(kind==='asset'?'assets and all their takes':'videos'):'takes'}?`},true))return;
    if(project?.id!==pid||activeBulkBoard()!==b){toast('The workspace changed. Select the items again.');return;}
    b.bulkBusy=true;syncBulk();
    try{
      if(kind==='asset')await saveNotes(false);else await DirectorVideo.save();
      const result=await api(`/projects/${pid}/selections/delete`,'POST',{confirm:true,items});
      if(project?.id===pid){project=result;clearBulk(b);b.stamp='';
        if(kind==='video'){DirectorVideo.render(project);if(!DirectorVideo.currentShot)await DirectorVideo.newShot();}
        else{referenceIds=referenceIds.filter(id=>project.assets.some(a=>a.id===id));if(!currentShot()){shotId=visibleStudies()[0]?.id;selectedDraft=null;if(!shotId){const study=await api(`/projects/${pid}/shots`,'POST',{mode:'asset'});project.shots.push(study);shotId=study.id;}setEditor(currentShot());}render();}
        refresh(kind);
      }toast(rows.length+' items deleted.');
    }finally{b.bulkBusy=false;syncBulk();}
  }
  function syncBulk(){
    const b=activeBulkBoard();if(!b)return;
    const valid=new Set(b.entries.map(r=>r.id));for(const id of b.bulkSelected)if(!valid.has(id))b.bulkSelected.delete(id);
    bulk.hidden=!b.bulkMode||b.level==='full';document.body.classList.toggle('board-selecting',!bulk.hidden);bulkCount.textContent=b.bulkSelected.size+' selected';bulkAll.disabled=b.bulkBusy||!b.entries.length;bulkDone.disabled=b.bulkBusy;bulkDelete.disabled=b.bulkBusy||!b.bulkSelected.size||['cuts','cut-versions'].includes(b.level)||b.entries.some(r=>b.bulkSelected.has(r.id)&&(r.family||(b.level==='overview'?r.shot.drafts:[r.draft])).some(active));
    const menuKey=JSON.stringify([project?.id,DirectorApps.id,[...b.bulkSelected],b.bulkBusy,b.entries.filter(r=>b.bulkSelected.has(r.id)).map(r=>[r.id,r.file])]);
    if(bulkChoices.dataset.key!==menuKey){bulkChoices.dataset.key=menuKey;bulkChoices.replaceChildren();
    for(const [format,label]of [['individual',DirectorApps.id==='asset-creation'?'Download images':'Download MP4'],['zip','Download ZIP']]){
      const action=button(label,'subtle',()=>{bulkMenu.open=false;safe(async()=>{
        if(b.bulkBusy)return;const pid=project.id,files=b.entries.filter(r=>b.bulkSelected.has(r.id)&&r.file).map(r=>({file:r.file,name:(String(r.shot.title||r.title||'Asset').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').trim().replace(/[. ]+$/,'').slice(0,120)||'Asset')+(/\.[a-z0-9]+$/i.exec(r.file)?.[0]||'.mp4'),item:r.draft?.status==='succeeded'&&r.draft.file===r.file?{shot_id:r.shot.id,draft_id:r.draft.id}:{asset_id:r.shot.asset_id}}));
        if(!files.length){toast('Select completed images or videos.');return;}b.bulkBusy=true;
        try{await DirectorLibrary.downloadSelectedFiles(pid,files,format);}finally{b.bulkBusy=false;syncBulk();}
      });});action.disabled=b.bulkBusy||!b.entries.some(r=>b.bulkSelected.has(r.id)&&r.file);bulkChoices.append(action);
    }
    }
    for(const board of Object.values(boards))for(const [id,card]of board.cards){const chosen=board.bulkSelected.has(id);card.classList.toggle('is-selected',chosen);card.classList.toggle('selection-mode',board.bulkMode);const control=card.querySelector('.board-card-select');if(control){control.setAttribute('aria-pressed',String(chosen));control.innerHTML=chosen?DirectorIcons.check||'✓':'';}}
  }
  document.addEventListener('click',e=>{if(!bulkMenu.contains(e.target))bulkMenu.open=false;});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){const b=activeBulkBoard();if(b?.bulkMode){clearBulk(b);syncBulk();}}});
  let selecting=false;
  const hoverVideos=new IntersectionObserver(items=>items.forEach(item=>{if(!item.isIntersecting)item.target.pause();}));
  const dispose=card=>card?.querySelectorAll('video').forEach(v=>{v.pause();hoverVideos.unobserve(v);});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)for(const b of Object.values(boards))b.grid.querySelectorAll('video').forEach(v=>v.pause());});
  const currentStudy=kind=>kind==='asset'?currentShot():DirectorVideo.currentShot;
  const approvedId=shot=>shot.mode==='asset'?((project?.assets||[]).find(a=>a.id===shot.asset_id)?.source_draft_id||shot.approved?.draft_id):shot.approved?.draft_id;
  const selectedTake=shot=>shot.drafts.find(d=>d.id===approvedId(shot)&&d.status==='succeeded')||shot.drafts.filter(d=>d.status==='succeeded').at(-1)||shot.drafts.at(-1);
  const ratioOf=(d)=>{const p=(d?.settings?.ratio||'1:1').split(':').map(Number);return p[0]>0&&p[1]>0?p[0]/p[1]:1;};
  function closePresets(kind){const p=presetDialogs[kind];p.dialog.hidden=true;p.dialog.querySelectorAll('video').forEach(v=>v.pause());p.buttons.forEach(b=>b.setAttribute('aria-expanded','false'));}
  function togglePresets(kind,key='asset'){
    $(kind==='asset'?'asset-reference-panel':'video-reference-panel').open=false;
    const p=presetDialogs[kind],opening=p.dialog.hidden||p.dialog.dataset.panel!==key;closePresets(kind);if(!opening)return;
    p.dialog.dataset.panel=key;p.dialog.hidden=false;
    p.buttons.forEach(b=>b.setAttribute('aria-expanded',String(b.dataset.panel===key)));
    if(kind==='video')for(const group of $('video-preset-options').children)group.open=group.dataset.category===(key==='camera'?'camera_group':'direction_group');
    if(key==='advanced')$('video-advanced').open=true;
  }
  for(const [kind,mainId] of [['asset','creation-workspace'],['video','video-workspace']]){
    const main=$(mainId),editor=main.querySelector(':scope>.editor');editor.classList.add('board-composer');
    const board=make('section','studio-board');board.id=kind+'-board';
    const bar=make('div','board-toolbar'),back=button('','board-back',()=>showLevel(kind,'overview'));back.innerHTML=DirectorIcons.left;back.setAttribute('aria-label','All '+(kind==='asset'?'assets':'shots'));
    const title=make('h1'),search=make('input');search.type='search';search.placeholder=kind==='asset'?'Search assets…':'Search shots…';search.setAttribute('aria-label',search.placeholder);bar.append(back,title);if(kind==='video'){const tools=make('div','board-sequence-actions'),timeline=button('Edit Timeline','primary board-timeline',()=>safe(()=>DirectorTimeline.open())),preview=button('Preview Final Cut','subtle',()=>DirectorLibrary.previewSequence()),download=make('details','board-sequence-download'),trigger=make('summary','','Download'),choices=make('div','board-sequence-download-menu');for(const [format,label]of [['mp4','Download MP4'],['resolve','Export to DaVinci Resolve']])choices.append(button(label,'subtle',()=>{download.open=false;safe(()=>DirectorLibrary.exportSequence(format));}));download.append(trigger,choices);tools.append(timeline,preview,download);$('app-switcher').after(tools);document.addEventListener('click',e=>{if(!download.contains(e.target))download.open=false;});}
    const scroll=make('div','board-scroll'),grid=make('div','board-grid'),empty=make('p','board-empty');scroll.tabIndex=0;scroll.setAttribute('aria-label',kind==='asset'?'Asset versions':'Video shots');scroll.append(grid,empty);board.append(bar,scroll);main.prepend(board);
    boards[kind]={board,bar,back,title,search,scroll,grid,empty,cards:new Map(),entries:[],bulkSelected:new Set(),bulkMode:false,bulkBusy:false,limit:60,level:'overview',studyId:null,projectId:null,stamp:''};
    search.oninput=()=>{boards[kind].stamp='';refresh(kind);};
    back.onclick=()=>{if(kind==='video'&&boards.video.level==='cut-versions'){showLevel(kind,'cuts');return;}if(kind==='video'&&boards.video.level==='cuts'){DirectorVideo.closeCuts();showLevel(kind,'overview');return;}showLevel(kind,boards[kind].level==='full'&&DirectorApps.id!=='second-take'?'tree':'overview');};
    scroll.addEventListener('scroll',()=>{const b=boards[kind];if(b.limit<b.entries.length&&scroll.scrollTop+scroll.clientHeight>scroll.scrollHeight-600){b.limit+=60;b.stamp='';refresh(kind);}}, {passive:true});
    new ResizeObserver(()=>layout(kind)).observe(scroll);
    // Inline full preview keeps the same bottom composer and original take actions.
    const media=make('section','board-full-preview');media.hidden=true;media.append(main.querySelector(':scope>.canvas'));
    const rail=main.querySelector(':scope>.history-rail');rail.hidden=true;media.append(rail);board.append(media);inspectors[kind]={media};
    const reviewCard=media.querySelector('.output-card'),reviewBar=reviewCard.querySelector('.output-toolbar');
    reviewCard.classList.add('media-review-surface');reviewBar.classList.add('media-review-toolbar');
    edgeNavigation(reviewCard,$(kind==='asset'?'previous-image':'video-previous'),$(kind==='asset'?'next-image':'video-next'),$(kind==='asset'?'image-position':'video-position'));
    reviewBar.querySelector('.image-navigation').classList.add('media-navigation-hidden');
    const reviewActions=reviewCard.querySelector(kind==='asset'?'.frame-save-actions':'.video-take-actions');
    reviewActions.classList.add('media-review-actions');reviewBar.prepend(reviewActions);
    boards[kind].reviewBar=reviewBar;
    const panel=make('section','board-preset-panel');panel.id=kind+'-design-controls';panel.hidden=true;panel.setAttribute('aria-label',kind==='asset'?'Asset presets':'Video presets');
    const close=make('span');close.hidden=true;
    const body=make('div','board-presets-body');if(kind==='asset')body.append($('character-builder'),$('edit-preset-controls'));else body.append($('video-presets'),$('video-advanced'));panel.append(close,body);editor.append(panel);presetDialogs[kind]={dialog:panel,body,buttons:[]};
    const context=editor.querySelector('.workspace-context-header'),references=$(kind==='asset'?'asset-reference-panel':'video-reference-panel');references.open=false;context.append(references);
    const controls=make('div','board-header-controls');context.append(controls);
    // Move the existing ratio/size/count controls, with their original popup, into the header.
    controls.append(editor.querySelector('.quick-generation'));
    const presets=kind==='asset'?[['asset','Character Lab']]:[['camera','Camera'],['direction','Direction'],['advanced','']];
    for(const [key,label] of presets){const b=button('','board-preset-button',()=>togglePresets(kind,key));b.innerHTML=(key==='advanced'?DirectorIcons.advanced:'')+'<span>'+label+'</span>';b.dataset.panel=key;b.setAttribute('aria-expanded','false');b.setAttribute('aria-controls',panel.id);if(!label)b.setAttribute('aria-label','Advanced references');controls.append(b);presetDialogs[kind].buttons.push(b);}
    // References/enhancer live on their own lower line; no extra prompt box inside the island.
    $(kind==='asset'?'asset-browse':'video-browse').hidden=true;
  }
  const kindIcons={character:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="7" r="4"/><path d="M4 22v-3a8 8 0 0 1 16 0v3"/></svg>',prop:DirectorIcons.image,location:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>'};
  const type=make('div','board-kind'),typeButton=button('','board-kind-trigger',()=>{typeMenu.hidden=!typeMenu.hidden;typeButton.setAttribute('aria-expanded',String(!typeMenu.hidden));}),typeMenu=make('div','board-kind-menu');typeMenu.hidden=true;typeButton.setAttribute('aria-label','Asset type');typeButton.setAttribute('aria-expanded','false');
  for(const value of ['character','prop','location']){const b=button('','',()=>{if(busy)return;$('asset_kind').value=value;$('asset_kind').onchange();typeMenu.hidden=true;typeButton.setAttribute('aria-expanded','false');renderAssets(project);});b.innerHTML=kindIcons[value]+'<span>'+value[0].toUpperCase()+value.slice(1)+'</span>';b.dataset.kind=value;typeMenu.append(b);}type.append(typeButton,typeMenu);$('creation-workspace').querySelector('.workspace-context-header').prepend(type);
  $('asset-type-control').hidden=true;
  const swapList=$('swap-assets'),swapAssetShell=make('div','swap-asset-scroll-shell');swapList.before(swapAssetShell);swapAssetShell.append(swapList);
  const moreAssets=make('span','swap-more-assets');moreAssets.setAttribute('aria-hidden','true');moreAssets.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m7 9 5 5 5-5"/></svg>';swapAssetShell.append(moreAssets);
  const updateSwapOverflow=()=>{const more=swapList.scrollHeight>swapList.clientHeight+swapList.scrollTop+2;swapList.classList.toggle('has-more-below',more);swapAssetShell.classList.toggle('has-more-below',more);swapAssetShell.style.setProperty('--swap-columns',swapList.style.getPropertyValue('--swap-columns')||'1');};
  swapList.addEventListener('scroll',updateSwapOverflow,{passive:true});new ResizeObserver(updateSwapOverflow).observe(swapList);new MutationObserver(updateSwapOverflow).observe(swapList,{childList:true,attributes:true,attributeFilter:['style']});
  const swapPanel=$('swap-panel');swapPanel.classList.add('swap-floating-inputs');
  $('swap-direction-enabled').closest('.studio-heading').hidden=true;
  $('swap-example').hidden=true;
  $('swap-add-asset').classList.add('swap-add-inline');$('swap-add-asset').textContent='+'; $('swap-add-asset').setAttribute('aria-label','Add element');
  document.addEventListener('click',e=>{if(e.target.matches('input[type=file]'))return;if(!type.contains(e.target)){typeMenu.hidden=true;typeButton.setAttribute('aria-expanded','false');}for(const kind of ['asset','video']){const p=presetDialogs[kind];if(!p.dialog.hidden&&!p.dialog.contains(e.target)&&!p.buttons.some(b=>b.contains(e.target)))closePresets(kind);}});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(!document.querySelector('dialog[open]')&&!document.fullscreenElement){if(boards.asset.level==='full'&&DirectorApps.id==='asset-creation')showLevel('asset','tree');else if(boards.video.level==='full'&&DirectorVideo.active)showLevel('video',DirectorApps.id==='second-take'?'overview':'tree');}for(const kind of ['asset','video'])closePresets(kind);typeMenu.hidden=true;}});
  document.addEventListener('click',e=>{
    if(e.target.matches('input[type=file]')||document.querySelector('dialog[open]'))return;
    const regions=[...document.querySelectorAll('.board-preset-panel:not([hidden]),.board-kind-menu:not([hidden]),.reference-panel[open],.board-sequence-download[open],.quick-generation>.generation-choice-menu:not([hidden])')].filter(n=>n.getClientRects().length);
    if(!regions.some(n=>!n.inert)||regions.some(n=>!n.inert&&n.contains(e.target))||e.target.closest('.board-preset-button,.board-kind-trigger,.generation-controls>button,.reference-panel>summary,.board-sequence-download>summary'))return;
    e.preventDefault();e.stopImmediatePropagation();document.querySelectorAll('.board-sequence-download[open]').forEach(menu=>menu.open=false);for(const kind of ['asset','video'])closePresets(kind);typeMenu.hidden=true;typeButton.setAttribute('aria-expanded','false');for(const panel of [$('asset-reference-panel'),$('video-reference-panel')])panel.open=false;closeGenerationChoices();DirectorVideo.closeChoices();
  },true);
  const working=new Map();
  const workKey=(kind,id)=>'dc-working-v1:'+project?.id+':'+kind+':'+id;
  function rememberWorking(kind){const shot=currentStudy(kind);if(!shot||!project)return;const snapshot=kind==='asset'?settings():DirectorVideo.workingSettings();const data={snapshot,draft:kind==='asset'?selectedDraft:null,parent:parent(kind,shot.id)};const key=workKey(kind,shot.id);working.set(key,data);try{localStorage.setItem(key,JSON.stringify(data));}catch{}}
  function recalledWorking(kind,id){const key=workKey(kind,id);if(working.has(key))return working.get(key);try{return JSON.parse(localStorage.getItem(key)||'null');}catch{return null;}}
  for(const event of ['input','change','click'])document.addEventListener(event,e=>{if(selecting||!e.target.closest('.board-composer')||e.target.closest('#generate,#video-generate,#asset-new,#video-new,#asset-delete,#video-delete,#asset-rename,#video-rename'))return;const kind=DirectorApps.id==='asset-creation'?'asset':'video';rememberWorking(kind);});
  $('preview').setAttribute('aria-label','Back to asset takes');
  $('preview').onclick=()=>{if(boards.asset.level==='full')showLevel('asset','tree');};
  $('preview').onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();showLevel('asset','tree');}};
  for(const panel of [$('asset-reference-panel'),$('video-reference-panel')])panel.addEventListener('toggle',()=>{if(panel.open){for(const kind of ['asset','video'])closePresets(kind);closeGenerationChoices();DirectorVideo.closeChoices();}});
  document.addEventListener('click',e=>{if(e.target.closest('.board-header-controls button'))for(const panel of [$('asset-reference-panel'),$('video-reference-panel')])panel.open=false;});
  const originalEdit=$('edit-image').onclick;$('edit-image').onclick=()=>{closePresets('asset');originalEdit();if(imageEdit)showLevel('asset','tree');else renderAssets(project);};
  function studies(kind){return (project?.shots||[]).filter(s=>kind==='asset'?s.mode==='asset':s.mode==='video'&&(s.studio_app==='second-take')===(DirectorApps.id==='second-take'));}
  function entries(kind){
    if(kind==='video'&&['cuts','cut-versions'].includes(boards.video.level)){
      const c=DirectorVideo.cutEdit,shot=project.shots.find(s=>s.id===c?.sid),take=shot?.drafts.find(d=>d.id===c?.id);if(!c||!take)return [];
      const src=project.swap_sources?.find(r=>r.id===take.settings?.swap_source_id),ratio=src?.width/src?.height||9/16;
      const versionsOf=part=>[...(part?.versions||[])].sort((a,b)=>(b.number||0)-(a.number||0));
      const versionDraft=v=>{const parent=shot.drafts.find(d=>d.id===v.draft_id)||take;let status=v.status;
        if(active(parent)&&status!=='succeeded'){const current=parent.segment_number||parent.swap_segments?.find(p=>p.status!=='succeeded')?.index;status=parent.status==='queued'||current!==v.index?'queued':'running';}
        return {...parent,id:v.draft_id||parent.id,status,settings:null,...(status==='queued'?{sampling:false,sampling_step:null,sampling_steps:null,stage:'Waiting in queue…'}:{})};};
      if(boards.video.level==='cut-versions')return versionsOf(DirectorVideo.cutParts().find(p=>p.index===c.index)).map((version,i,versions)=>({id:'version:'+c.index+':'+version.revision_id,shot,draft:versionDraft(version),part:version,cut:true,version:true,file:version.status==='succeeded'?version.output:null,ratio,title:'Version '+(versions.length-i),chosen:c.choices[c.index]===version.draft_id}));
      return DirectorVideo.cutParts().map(part=>{const pending=versionsOf(part).find(v=>active(versionDraft(v))),chosen=pending||part.versions?.find(v=>v.draft_id===c.choices[part.index])||part;return {id:'cut:'+part.index+':'+chosen.revision_id,shot,draft:versionDraft(chosen),part:chosen,cut:true,file:chosen.status==='succeeded'?chosen.output:null,ratio,title:'Cut '+part.index,chosen:c.index===part.index};});
    }
    const rows=unsortedEntries(kind),overview=boards[kind].level==='overview'&&DirectorApps.id!=='second-take';
    const stamp=row=>{const dates=row.family?row.family.map(d=>d.created_at):overview?[row.shot.created_at,...row.shot.drafts.filter(d=>!d.deleted_at).map(d=>d.created_at)]:[row.draft?.created_at];return Math.max(0,...dates.map(d=>Date.parse(d)||0));};
    return rows.map((row,index)=>({row,index,time:stamp(row)})).sort((a,b)=>b.time-a.time||b.index-a.index).map(item=>item.row);
  }
  function unsortedEntries(kind){
    const b=boards[kind];if(kind==='video'&&DirectorApps.id==='second-take'&&b.level==='overview')return studies(kind).flatMap(shot=>{
      const drafts=shot.drafts.filter(d=>!d.deleted_at),byId=new Map(shot.drafts.map(d=>[d.id,d])),groups=new Map();
      for(const d of drafts){let root=d,seen=new Set();while(root.regenerated_from&&byId.has(root.regenerated_from)&&!seen.has(root.id)){seen.add(root.id);root=byId.get(root.regenerated_from);}if(!groups.has(root.id))groups.set(root.id,[]);groups.get(root.id).push(d);}
      return [...groups].map(([root,family])=>{const d=family.filter(d=>d.status==='succeeded').at(-1)||family[0],src=project.swap_sources?.find(r=>r.id===d.settings?.swap_source_id),pending=family.filter(active),queued=pending.filter(d=>d.status==='queued').length,running=pending.length-queued;
        return {id:'swap-family:'+root,shot,draft:d,file:d.status==='succeeded'?d.file:null,ratio:aspectRatios.get(project.id+':'+d.file)||(src?.width&&src?.height?src.width/src.height:ratioOf(d)),title:'Swap '+(family[0].number||1),result:true,family,pending,familyStamp:JSON.stringify(family.map(d=>[d.id,d.status,d.segment_number])),familyStatus:[running?running+' generating':'',queued?queued+' queued':''].filter(Boolean).join(' · ')};});
    });if(b.level==='overview')return studies(kind).map(shot=>{const d=selectedTake(shot),asset=(project.assets||[]).find(a=>a.id===shot.asset_id);return {id:shot.id,shot,draft:d,file:d?.status==='succeeded'?d.file:asset?.file,thumbnail:!d?asset?.thumbnail:null,ratio:kind==='video'?16/9:aspectRatios.get(project.id+':'+(d?.file||asset?.file))||ratioOf(d),title:shot.title};});
    const shot=studies(kind).find(s=>s.id===b.studyId);return (shot?.drafts||[]).map(d=>({id:d.id,shot,draft:d,file:d.status==='succeeded'?d.file:null,ratio:kind==='video'?16/9:aspectRatios.get(project.id+':'+d.file)||ratioOf(d),title:'Take '+(d.number||shot.drafts.indexOf(d)+1)}));
  }
  function showLevel(kind,level){const b=boards[kind];if(b.level!==level)clearBulk(b);if(kind==='video'&&['cuts','cut-versions'].includes(b.level)&&!['cuts','cut-versions'].includes(level))DirectorVideo.closeCuts();b.level=level;if(kind==='video'&&level!=='full')DirectorVideo.endPreview();b.stamp='';b.limit=60;b.scroll.scrollTop=0;closePresets(kind);b.grid.querySelectorAll('video').forEach(v=>v.pause());if(level!=='full')inspectors[kind].media.querySelectorAll('video').forEach(v=>v.pause());refresh(kind);}
  async function restore(kind,shot,take,preferWorking=false){
    if(selecting)return false;selecting=true;
    try{const cached=preferWorking?recalledWorking(kind,shot.id):null;if(cached)setParent(kind,shot.id,cached.parent);if(kind==='asset'){if(currentShot()?.id!==shot.id)await selectShot(shot.id);if(cached?.snapshot){setEditor({...shot,...cached.snapshot,id:shot.id,title:shot.title,drafts:shot.drafts},true);selectedLoras=structuredClone(cached.snapshot.loras||[]);selectedDraft=cached.draft||take?.id;render();}else if(take?.settings)await reuseTakeSettings(take.id,false);else if(take){selectedDraft=take.id;render();}}
      else{if(DirectorVideo.currentShot?.id!==shot.id)await DirectorVideo.selectShot(shot.id,take?.id);if(cached?.snapshot)DirectorVideo.restoreWorking(cached.snapshot);else if(take?.settings)DirectorVideo.reuseSettings(take.id,false);}
      return true;
    }finally{selecting=false;}
  }
  async function openRow(kind,row){
    if(row.cut){if(row.version){DirectorVideo.chooseCutVersion(row.part.index,row.part.revision_id);return;}DirectorVideo.selectCut(row.part.index);if((DirectorVideo.cutParts().find(p=>p.index===row.part.index)?.versions.length||0)>1)showLevel('video','cut-versions');return;}
    if(row.result&&(row.pending?.length||!row.file)&&row.draft.swap_segments?.length){await DirectorVideo.openCutsFor(row.shot.id,row.draft.id);return;}
    if(row.result&&(row.file||active(row.draft))){await DirectorVideo.selectPreview(row.shot.id,row.draft.id);boards.video.studyId=row.shot.id;showLevel('video','full');DirectorVideo.render(project);return;}if(row.result)return;if(currentStudy(kind)?.id!==row.shot.id&&recalledWorking(kind,currentStudy(kind)?.id))rememberWorking(kind);
    const b=boards[kind],level=b.level==='overview'&&!row.result?'tree':'full';if(!await restore(kind,row.shot,level==='tree'?row.shot.drafts.at(-1):row.draft,level==='tree'))return;
    b.studyId=row.shot.id;showLevel(kind,level);if(level==='full'){if(kind==='asset')render();else DirectorVideo.render(project);}
  }
  async function editRow(row){if(!await restore('asset',row.shot,row.draft))return;boards.asset.studyId=row.shot.id;showLevel('asset','full');$('edit-image').onclick();}
  function thumb(image,row){image.loading='lazy';image.decoding='async';image.alt=row.title;image.src=row.thumbnail?fileURL(row.thumbnail):row.draft?`/api/projects/${project.id}/shots/${row.shot.id}/drafts/${row.draft.id}/thumbnail`:fileURL(row.file);image.onerror=()=>{if(!image.dataset.fallback){image.dataset.fallback='true';image.src=fileURL(row.file);}};image.onload=()=>{const natural=image.naturalWidth/image.naturalHeight;if(natural&&Math.abs(row.ratio-natural)>.02){aspectRatios.set(project.id+':'+row.file,natural);row.ratio=natural;layout('asset');}};}
  function tile(kind,row){
    const b=boards[kind],card=make('article','board-tile');card.dataset.key=row.id;card.setAttribute('aria-label',row.title);card.classList.toggle('is-approved',b.level==='overview'&&!row.result?Boolean(approvedId(row.shot)):approvedId(row.shot)===row.draft?.id);
    const select=button('','board-card-select',()=>toggleBulk(kind,row));select.setAttribute('aria-label','Select '+row.title);select.setAttribute('aria-pressed',String(b.bulkSelected.has(row.id)));card.append(select);card.addEventListener('click',event=>{if(b.bulkMode&&!select.contains(event.target)){event.preventDefault();event.stopImmediatePropagation();toggleBulk(kind,row);} },true);
    const click=button('','board-tile-open',()=>safe(()=>openRow(kind,row)));click.setAttribute('aria-label',(b.level==='overview'?'Open ':'Open take ')+row.title);
    if(row.file){if(kind==='asset'){const image=make('img');thumb(image,row);click.append(image);}else{const video=make('video');video.src=fileURL(row.file)+'#t=0.1';video.preload='metadata';video.muted=true;video.loop=true;video.playsInline=true;video.onloadedmetadata=()=>{if(row.result&&video.videoWidth){const r=video.videoWidth/video.videoHeight;aspectRatios.set(project.id+':'+row.file,r);if(Math.abs(row.ratio-r)>.02){row.ratio=r;layout(kind);}}};click.append(video);hoverVideos.observe(video);card.onpointerenter=()=>{video.play().catch(()=>{});};card.onpointerleave=()=>video.pause();card.onfocusin=()=>{video.play().catch(()=>{});};card.onfocusout=()=>video.pause();}}
    else{const panel=make('div','generation-preview');const limit=row.draft?.timeout_minutes;
      const note=limit?(row.draft.status==='cancelled'?'Auto-stopped · '+limit+' min':'Time limit · Check ComfyUI'):'';
      if(note)panel.title=row.draft.error||note;
      panel.append(make('p','',note||(row.result&&!active(row.draft)?'':row.draft?.status||'No takes yet')));click.append(panel);if(active(row.draft))window.DirectorMotion?.generation(panel,row.draft);}
    if(!row.result&&row.draft?.settings){const reuse=button('','board-prompt-reuse',()=>safe(async()=>{if(row.cut){await openRow(kind,row);return;}await restore(kind,row.shot,row.draft);boards[kind].studyId=row.shot.id;showLevel(kind,'tree');rememberWorking(kind);$(kind==='asset'?'prompt':'video-prompt').focus();}));reuse.innerHTML=DirectorIcons.reset;reuse.title='Reuse prompt';reuse.setAttribute('aria-label','Reuse prompt '+row.title);card.append(reuse);}
    if(!row.result&&row.file){const download=make('a','board-card-download');download.innerHTML=DirectorIcons.download;download.href=fileURL(row.file);download.download=(row.title||'Asset')+(/\.[a-z0-9]+$/i.exec(row.file)?.[0]||(kind==='asset'?'.png':'.mp4'));download.title='Download';download.setAttribute('aria-label','Download '+row.title);card.append(download);}
    if(kind==='video'&&!row.cut&&row.file&&DirectorVideo.canUpscale(row.draft)){const final=button('','board-generate-final',()=>safe(()=>DirectorVideo.openUpscale(row.shot.id,row.draft.id)));final.innerHTML=DirectorIcons.finalize;final.title='Upscale';final.setAttribute('aria-label','Upscale '+row.title);card.append(final);}
    if(row.cut){card.classList.toggle('is-approved',row.chosen);const caption=make('div','board-tile-actions');caption.append(make('span','board-tile-title',row.title+' · '+(row.part.frames/24).toFixed(2)+'s'+(row.chosen&&row.version?' · Selected':'')));card.append(click,caption);return card;}
    const actions=make('div','board-tile-actions');actions.append(make('span','board-tile-title',row.title));
    if(kind==='asset'&&row.file&&row.draft?.status==='succeeded'){const edit=button('','board-tile-edit',()=>safe(()=>editRow(row)));edit.innerHTML=DirectorIcons.pencil;edit.setAttribute('aria-label','Edit '+row.title);actions.append(edit);}
    if(!row.result&&b.level!=='overview'&&row.file){const approve=button('','board-tile-approve',()=>safe(()=>approveRow(kind,row)));approve.innerHTML=DirectorIcons.save;approve.setAttribute('aria-label','Approve '+row.title);approve.disabled=approvedId(row.shot)===row.draft.id;actions.append(approve);}
    if(row.draft?.error){const error=make('p','board-tile-error',String(row.draft.error));error.title=String(row.draft.error);card.append(error);}
    card.append(click,actions);if(row.result){card.classList.add('swap-result-card');if(row.familyStatus){const state=make('span','board-swap-family-status',row.familyStatus);state.setAttribute('role','status');card.append(state);}if(!row.file&&!active(row.draft)){card.classList.add('swap-result-unfinished');actions.prepend(make('span','swap-result-status',row.draft.status));}const reuse=button('','board-swap-reuse',()=>safe(async()=>{await restore('video',row.shot,row.draft);showLevel('video','overview');$('video-prompt').focus();}));reuse.innerHTML=DirectorIcons.reset;reuse.title='Reuse settings';reuse.setAttribute('aria-label','Reuse '+row.title);card.append(reuse);if(row.file){const download=make('a','board-swap-download');download.innerHTML=DirectorIcons.download;download.href=fileURL(row.file);download.download='Swap '+(row.draft.number||'')+'.mp4';download.title='Download video';download.setAttribute('aria-label','Download '+row.title);card.append(download);}if(row.draft.status==='failed'&&row.draft.job_id){const recover=button('','board-swap-recover',()=>safe(async()=>{const pid=project.id;await api(`/projects/${pid}/shots/${row.shot.id}/drafts/${row.draft.id}/recover`,'POST',{});if(project?.id===pid){project=await api(`/projects/${pid}`);refresh('video');}await refreshQueue();toast('Recovering the completed result without generating again.');}));recover.innerHTML=DirectorIcons.download;recover.title='Recover completed result';recover.setAttribute('aria-label','Recover completed result');card.append(recover);}if(['cancelled','failed'].includes(row.draft.status)){const remove=button('','board-swap-trash',()=>safe(async()=>{project=await api(`/projects/${project.id}/shots/${row.shot.id}/drafts/${row.draft.id}`,'DELETE');refresh('video');}));remove.innerHTML=DirectorIcons.trash;remove.setAttribute('aria-label','Delete '+row.title);card.append(remove);}return card;}const count=make('span','board-take-count',b.level==='overview'?row.shot.drafts.length+' take'+(row.shot.drafts.length===1?'':'s'):row.draft?.status==='succeeded'?'':row.draft?.status||'');if(count.textContent)card.append(count);return card;
  }
  async function approveRow(kind,row){const pid=project.id;if(kind==='video'){const saved=await api(`/projects/${pid}/shots/${row.shot.id}/approve`,'POST',{draft_id:row.draft.id});if(project?.id===pid){const shot=project.shots.find(s=>s.id===row.shot.id);if(shot)shot.approved=saved.approved;}}else{const linked=project.assets?.find(a=>a.id===row.shot.asset_id);await api(`/projects/${pid}/assets`,'POST',{save_action:'overwrite',shot_id:row.shot.id,draft_id:row.draft.id,name:linked?.name||row.shot.title,kind:linked?.kind||row.shot.asset_kind||'character',description:linked?.description||''});if(project?.id===pid)project=await api(`/projects/${pid}`);}if(project?.id===pid){if(kind==='asset')render();else DirectorVideo.render(project);}}
  function refresh(kind){if(kind==='asset')renderAssets(project);else renderVideo(project);}
  function sync(kind){
    const b=boards[kind];if(kind==='video'&&['cuts','cut-versions'].includes(b.level)&&!DirectorVideo.cutEdit)b.level='overview';if(b.projectId!==project?.id){clearBulk(b);b.projectId=project?.id;b.level='overview';b.studyId=null;b.stamp='';b.search.value='';const initial=currentStudy(kind),pid=project?.id;if(initial&&recalledWorking(kind,initial.id))queueMicrotask(()=>{if(project?.id===pid&&currentStudy(kind)?.id===initial.id&&(kind==='asset'?DirectorApps.id==='asset-creation':DirectorVideo.active))safe(()=>restore(kind,initial,null,true));});}
    if(b.level!=='overview'&&!selecting&&currentStudy(kind)?.id!==b.studyId){b.studyId=currentStudy(kind)?.id;if(!currentStudy(kind)?.drafts.length)b.level='tree';b.stamp='';}
    if(b.studyId&&!studies(kind).some(s=>s.id===b.studyId)){b.level='overview';b.studyId=null;}
    const full=b.level==='full',tree=b.level!=='overview';if(full){if(b.back.parentElement!==b.reviewBar)b.reviewBar.prepend(b.back);}else if(b.back.parentElement!==b.bar)b.bar.prepend(b.back);b.board.dataset.level=b.level;document.body.classList.toggle('asset-fullscreen',DirectorApps.id==='asset-creation'&&boards.asset.level==='full');document.body.classList.toggle('video-fullscreen',kind==='video'&&full);b.back.hidden=!tree;b.back.setAttribute('aria-label',full?'All takes':'All '+(kind==='asset'?'assets':'shots'));b.title.textContent=tree?studies(kind).find(s=>s.id===b.studyId)?.title||'':'';b.title.hidden=!tree||DirectorApps.id==='second-take';if(['cuts','cut-versions'].includes(b.level)){b.title.hidden=false;b.title.textContent=b.level==='cuts'?'Cuts':'Cut '+DirectorVideo.cutEdit.index+' · Versions';b.back.setAttribute('aria-label',b.level==='cuts'?'All swaps':'All cuts');}b.search.hidden=tree;inspectors[kind].media.hidden=!full;b.scroll.hidden=full;
    thumbnailScale.hidden=full||!b.entries.length;if(!full){thumbnailScale.value=String(scaleFor());paintScale();}
    let rows=entries(kind);
    if(!tree && window.StudioUI)rows=StudioUI.filter(kind,b,rows);
    window.StudioUI?.sync(kind,b);
    b.entries=rows;thumbnailScale.hidden=full||!rows.length;b.empty.textContent=tree?'No generations yet.':'';b.empty.hidden=Boolean(rows.length)||!tree;
    const stamp=JSON.stringify([project?.id,b.level,b.studyId,rows.map(r=>[r.id,r.file,r.title,r.draft?.status,approvedId(r.shot),r.shot.drafts.length,r.familyStamp]),DirectorVideo.cutEdit?.index,DirectorVideo.cutEdit?.choices,b.limit]);
    if(stamp!==b.stamp){b.stamp=stamp;const keep=new Set(rows.slice(0,b.limit).map(r=>r.id));for(const [id,card]of b.cards)if(!keep.has(id)){dispose(card);b.cards.delete(id);}for(const row of rows.slice(0,b.limit)){const stamp=JSON.stringify([row.file,row.title,row.draft?.status,approvedId(row.shot),row.shot.drafts.length,b.level,DirectorVideo.cutEdit?.index,row.chosen,row.familyStamp]);const old=b.cards.get(row.id);if(!old||old.dataset.stamp!==stamp){dispose(old);const card=tile(kind,row);card.dataset.stamp=stamp;b.cards.set(row.id,card);}}layout(kind);}
    syncBulk();
    for(const row of rows)if(active(row.draft)){const panel=b.cards.get(row.id)?.querySelector('.generation-preview');if(panel)window.DirectorMotion?.generation(panel,row.draft);}
  }
  function layout(kind,animate=false){const b=boards[kind];if(!b||!b.scroll.clientWidth)return;
    const scale=scaleFor(),before=new Map();if(animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches)for(const card of b.cards.values()){const r=card.getBoundingClientRect();if(r.bottom>0&&r.top<innerHeight)before.set(card,r);}
    const finishResize=()=>{for(const [card,old]of before){const next=card.getBoundingClientRect();if(!next.width||!next.height)continue;card.getAnimations().forEach(a=>a.cancel());const dx=old.left-next.left,dy=old.top-next.top,sx=old.width/next.width,sy=old.height/next.height;if(Math.abs(dx)+Math.abs(dy)+Math.abs(sx-1)+Math.abs(sy-1)<.01)continue;card.animate([{transform:`translate(${dx}px,${dy}px) scale(${sx},${sy})`,transformOrigin:'0 0'},{transform:'none',transformOrigin:'0 0'}],{duration:170,easing:'cubic-bezier(.2,.7,.2,1)'});}};

    if(kind==='video'&&['cuts','cut-versions'].includes(b.level)){const height=Math.max(100,Math.max(200,b.scroll.clientHeight-4)*scale),row=make('div','board-cut-strip'),left=b.scroll.scrollLeft;for(const entry of b.entries.slice(0,b.limit)){const card=b.cards.get(entry.id);if(card){card.style.width=height*entry.ratio+'px';card.style.height=height+'px';row.append(card);}}b.grid.replaceChildren(row);const dock=b.board.querySelector('.cuts-action-dock');if(dock)dock.style.height=Math.max(200,b.scroll.clientHeight-4)+'px';b.scroll.scrollLeft=left;finishResize();return;}
    const width=Math.max(220,b.scroll.clientWidth-32),gap=14,baseTarget=kind==='video'&&DirectorApps.id==='second-take'?440:kind==='asset'?(b.level==='tree'?390:320):b.level==='tree'?280:300,rows=b.entries.slice(0,b.limit),fragments=[];let line=[],sum=0;
    let initialRatio=0,initialCount=0;for(const entry of rows){initialRatio+=entry.ratio;initialCount++;if(initialRatio*baseTarget+gap*(initialCount-1)>=width)break;}const target=Math.min(baseTarget,initialRatio?(width-gap*(initialCount-1))/initialRatio:baseTarget)*scale;
    // Fill complete rows; tolerate 10% shrink before moving a card to the next row.
    // A sparse final row keeps its natural size instead of stretching a few cards.
    const savedScroll=b.scroll.scrollTop;const finish=last=>{if(!line.length)return;const fit=(width-gap*(line.length-1))/sum,height=last&&fit>target*1.12?target:fit,r=make('div','board-mosaic-row');r.style.height=height+'px';for(const e of line){const c=b.cards.get(e.id);if(c){c.style.width=height*e.ratio+'px';r.append(c);}}fragments.push(r);line=[];sum=0;};
    for(const e of rows){const fit=(width-gap*line.length)/(sum+e.ratio);if(line.length&&fit<target*.9)finish(false);line.push(e);sum+=e.ratio;}finish(true);b.grid.replaceChildren(...fragments);b.scroll.scrollTop=savedScroll;finishResize();
  }
  function renderAssets(){if(DirectorApps.id!=='asset-creation')return;sync('asset');const value=$('asset_kind').value,label=value==='character'?'Character Lab':value==='location'?'Location Lab':'Prop Lab',p=presetDialogs.asset;p.buttons[0].querySelector('span').textContent=imageEdit?(config?.image_edit_presets?.find(p=>p.id===$('edit-preset').value)?.label||'Edit presets'):label;p.buttons[0].hidden=false;p.dialog.classList.toggle('is-image-edit',Boolean(imageEdit));type.hidden=Boolean(imageEdit);typeButton.innerHTML=kindIcons[value];typeButton.title=label.replace(' Lab','');typeMenu.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.kind===value)));}
  const joinDock=make('aside','cuts-action-dock');joinDock.hidden=true;boards.video.board.append(joinDock);
  boards.video.scroll.addEventListener('wheel',event=>{const scroll=boards.video.scroll;if(!['cuts','cut-versions'].includes(boards.video.level)||event.ctrlKey||event.shiftKey||Math.abs(event.deltaX)>=Math.abs(event.deltaY)||scroll.scrollWidth<=scroll.clientWidth)return;const delta=event.deltaY*(event.deltaMode===1?20:event.deltaMode===2?scroll.clientWidth:1),before=scroll.scrollLeft;scroll.scrollLeft+=delta;if(scroll.scrollLeft!==before)event.preventDefault();},{passive:false});
  const sharedVideoPrompt=$('video-prompt').closest('.prompt-composer'),promptHome=sharedVideoPrompt.parentElement,promptAnchor=document.createComment('Shared video prompt');sharedVideoPrompt.before(promptAnchor);
  const sharedGenerateArea=$('video-workspace').querySelector('.video-generate-area'),generateHome=sharedGenerateArea.parentElement,generateAnchor=document.createComment('Shared video action');sharedGenerateArea.before(generateAnchor);
  function renderVideo(){
    if(!DirectorVideo.active)return;const swap=DirectorApps.id==='second-take',cuts=Boolean(DirectorVideo.cutEdit),editor=$('video-workspace').querySelector('.board-composer'),quick=editor.querySelector('.quick-generation'),right=$('swap-panel').querySelector('.swap-direction'),target=swap&&!cuts?right:editor.querySelector('.board-header-controls');
    if(quick.parentElement!==target)target.prepend(quick);
    const promptTarget=swap&&!cuts?$('swap-panel').querySelector('.swap-direction'):promptHome;
    if(sharedVideoPrompt.parentElement!==promptTarget){if(promptTarget===promptHome)promptAnchor.after(sharedVideoPrompt);else promptTarget.append(sharedVideoPrompt);}
    if(swap&&!cuts){if(sharedGenerateArea.parentElement!==right)right.append(sharedGenerateArea);}else if(sharedGenerateArea.parentElement!==generateHome)generateAnchor.after(sharedGenerateArea);
    const rtxCuts=cuts&&DirectorVideo.currentShot?.drafts.find(d=>d.id===DirectorVideo.cutEdit.id)?.postprocess?.type?.endsWith('-upscale');document.body.classList.toggle('viewing-rtx-cuts',Boolean(rtxCuts));
    joinDock.hidden=!cuts||!swap||rtxCuts;if(DirectorVideo.finishCuts.parentElement!==joinDock)joinDock.append(DirectorVideo.finishCuts);
    if(swap)closePresets('video');sync('video');
  }

  const parents=new Map();
  function setParent(kind,sid,id){parents.set(workKey(kind,sid),id);}
  function parent(kind,sid){return parents.get(workKey(kind,sid))||null;}
  async function openTake(sid,did,level='full'){
    const kind=DirectorApps.id==='asset-creation'?'asset':'video';
    const shot=studies(kind).find(s=>s.id===sid),take=shot?.drafts.find(d=>d.id===did);
    if(!take)throw new Error('This take is no longer available.');
    if(DirectorApps.id==='second-take'&&level==='full')return openRow(kind,{result:true,shot,draft:take,file:take.file});
    if(!await restore(kind,shot,take))return;
    boards[kind].studyId=sid;
    showLevel(kind,level);
    rememberWorking(kind);
    if(level==='tree')$(kind==='asset'?'prompt':'video-prompt').focus();
  }
  window.DirectorBoard={openTake,rememberWorking,parent,setParent,overview:kind=>showLevel(kind,'overview'),refresh,openCuts(sid){boards.video.studyId=sid;showLevel('video','cuts');},closeCuts(){showLevel('video','overview');},refreshCuts(){boards.video.stamp='';renderVideo();},renderAssets,renderVideo,get videoPreviewOpen(){return boards.video.level==='full';},assetScroller:()=>presetDialogs.asset.body,videoScroller:()=>presetDialogs.video.body};
})();
/* Shared non-destructive clip picker. Timeline handles choose In/Out, never two sliders. */
(()=>{
  const dialog=document.createElement('dialog');dialog.className='clip-trim-dialog';dialog.setAttribute('aria-label','Trim video');
  dialog.innerHTML='<header><h2>Trim video</h2><button type="button" class="subtle clip-trim-close" aria-label="Close trim">'+DirectorIcons.close+'</button></header><video class="clip-trim-video" controls playsinline preload="metadata"></video><div class="clip-trim-timeline"><div class="clip-trim-frames"></div><div class="clip-trim-mask before"></div><div class="clip-trim-mask after"></div><div class="clip-trim-range"><button type="button" class="clip-trim-grip" aria-label="Move selected range"><span>⠿</span></button><button type="button" class="clip-trim-handle start" role="slider" aria-label="In point"></button><button type="button" class="clip-trim-handle end" role="slider" aria-label="Out point"></button></div><i class="clip-trim-playhead"></i></div><footer><div class="clip-trim-times"><span class="clip-trim-in"></span><span class="clip-trim-length"></span><span class="clip-trim-out"></span></div><button type="button" class="primary clip-trim-use">Use clip</button></footer>';
  document.body.append(dialog);const $t=s=>dialog.querySelector(s),video=$t('video'),track=$t('.clip-trim-timeline'),frames=$t('.clip-trim-frames'),range=$t('.clip-trim-range'),use=$t('.clip-trim-use');let state=null,resolve=null,session=0;
  const cutPanel=document.createElement('section');cutPanel.className='clip-cut-review';cutPanel.hidden=true;
  const cutStatus=document.createElement('p'),cutList=document.createElement('div'),cutActions=document.createElement('div'),cutMarkers=document.createElement('div');
  cutList.className='clip-cut-list';cutMarkers.className='clip-cut-markers';cutStatus.setAttribute('role','status');track.append(cutMarkers);
  const oneShot=document.createElement('button');oneShot.type='button';oneShot.className='subtle';oneShot.textContent='Use one shot';
  const retryCuts=document.createElement('button');retryCuts.type='button';retryCuts.className='subtle';retryCuts.textContent='Detect again';
  cutActions.append(oneShot,retryCuts);cutPanel.append(cutStatus,cutList,cutActions);track.after(cutPanel);
  let cutTimer=null,cutRequest=0;
  function drawCuts(){
    cutPanel.hidden=!state?.detectCuts;cutMarkers.replaceChildren();cutList.replaceChildren();if(!state?.detectCuts)return;
    const cuts=state.cutCandidates||[],kept=cuts.filter(c=>c.accepted).length;
    cutStatus.textContent=state.cutBusy?'Detecting scene cuts…':state.cutError?'Could not detect cuts. Try again or choose one shot.':state.cutReviewed?`${kept+1} shot${kept?'s':''} · ${cuts.length-kept} ignored cut${cuts.length-kept===1?'':'s'}`:'Review the cuts in this range.';
    retryCuts.disabled=Boolean(state.cutBusy);
    for(const cut of cuts){
      const toggle=()=>{if(!state||state.cutBusy)return;const focused=document.activeElement?.dataset?.cutFrame===String(cut.frame);cut.accepted=!cut.accepted;state.decisions.set(cut.frame,cut.accepted);video.currentTime=Math.max(state.start,cut.frame/24-1/24);drawCuts();if(focused)cutList.querySelector(`[data-cut-frame="${cut.frame}"]`)?.focus({preventScroll:true});};
      const marker=document.createElement('button');marker.type='button';marker.dataset.cutFrame=String(cut.frame);marker.className='clip-cut-marker'+(cut.accepted?' kept':' ignored');marker.style.left=(cut.frame/24/state.duration*100)+'%';marker.setAttribute('aria-pressed',String(cut.accepted));marker.setAttribute('aria-label',`${cut.accepted?'Ignore':'Keep'} cut at ${time(cut.frame/24)}`);marker.title=marker.getAttribute('aria-label');marker.onclick=e=>{e.stopPropagation();toggle();};cutMarkers.append(marker);
      const row=document.createElement('button');row.type='button';row.dataset.cutFrame=String(cut.frame);row.className='clip-cut-choice';row.setAttribute('aria-pressed',String(cut.accepted));row.textContent=`${time(cut.frame/24)} · ${cut.accepted?'Cut kept':'Cut ignored'}`;row.title=cut.accepted?'Click to ignore this cut':'Click to keep this cut';row.onclick=toggle;cutList.append(row);
    }
  }
  function reviewCuts(){
    if(!state?.detectCuts)return;
    const key=Math.round(state.start*24)+':'+Math.round(state.end*24);if(state.cutKey===key)return;
    state.cutKey=key;state.cutReviewed=false;state.cutBusy=true;state.cutError=false;state.cutCandidates=[];
    clearTimeout(cutTimer);const request=++cutRequest,token=session,range={start:state.start,end:state.end};drawCuts();
    cutTimer=setTimeout(async()=>{
      try{const result=await state.detectCuts(range);if(request!==cutRequest||token!==session||!state||!dialog.open)return;
        state.cutCandidates=result.cuts.map(c=>({frame:c.frame,accepted:state.decisions.has(c.frame)?state.decisions.get(c.frame):true}));state.cutReviewed=true;state.cutBusy=false;
      }catch(error){if(request!==cutRequest||token!==session||!state||!dialog.open)return;state.cutError=true;state.cutBusy=false;cutStatus.title=error.message;}
      update();drawCuts();
    },350);
  }
  oneShot.onclick=()=>{if(!state)return;clearTimeout(cutTimer);cutRequest++;state.cutCandidates.forEach(c=>{c.accepted=false;state.decisions.set(c.frame,false);});state.cutBusy=false;state.cutReviewed=true;state.cutError=false;update();drawCuts();};
  retryCuts.onclick=()=>{if(!state)return;state.cutKey=null;update();};
  const playerAnchor=document.createComment('Shared trim player');video.before(playerAnchor);playerAnchor.replaceWith(DirectorPlayer.create('',{media:video,loop:false}));
  const grip=$t('.clip-trim-grip');grip.onpointerdown=e=>{if(!state)return;e.preventDefault();e.stopPropagation();video.pause();const x=e.clientX,start=state.start,length=state.end-state.start;grip.setPointerCapture(e.pointerId);grip.onpointermove=ev=>{if(!grip.hasPointerCapture(ev.pointerId))return;const delta=(ev.clientX-x)/track.getBoundingClientRect().width*state.duration;state.start=Math.max(0,Math.min(state.duration-length,Math.round((start+delta)*24)/24));state.end=state.start+length;video.currentTime=state.start;update();};grip.onpointerup=ev=>{if(grip.hasPointerCapture(ev.pointerId))grip.releasePointerCapture(ev.pointerId);grip.onpointermove=null;};};grip.onkeydown=e=>{if(!state)return;const d=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;if(d){e.preventDefault();const length=state.end-state.start;state.start=Math.max(0,Math.min(state.duration-length,state.start+d*(e.shiftKey?1:1/24)));state.end=state.start+length;video.currentTime=state.start;update();}};
  const snap=n=>Math.round(n*24)/24;
  const time=n=>Math.floor(n/60)+':'+(n%60).toFixed(2).padStart(5,'0');
  function update(){if(!state)return;const {start,end,duration,min,max}=state,left=start/duration*100,right=end/duration*100;range.style.left=left+'%';range.style.width=(right-left)+'%';$t('.before').style.width=left+'%';$t('.after').style.width=(100-right)+'%';$t('.clip-trim-in').textContent='In '+time(start);$t('.clip-trim-out').textContent='Out '+time(end);$t('.clip-trim-length').textContent=(end-start).toFixed(2)+' s';reviewCuts();use.disabled=end-start<min-1e-5||end-start>max+1e-5||Boolean(state.detectCuts&&(!state.cutReviewed||state.cutBusy));for(const [name,value]of [['start',start],['end',end]]){const h=$t('.clip-trim-handle.'+name);h.setAttribute('aria-valuemin','0');h.setAttribute('aria-valuemax',String(duration));h.setAttribute('aria-valuenow',String(value));h.setAttribute('aria-valuetext',time(value));}}
  function set(part,value){if(!state)return;const s=state;if(part==='start')s.start=Math.max(0,Math.min(s.end-s.min,Math.max(s.end-s.max,snap(value))));else s.end=Math.min(s.duration,Math.max(s.start+s.min,Math.min(s.start+s.max,snap(value))));video.currentTime=part==='start'?s.start:Math.max(s.start,s.end-1/24);update();}
  for(const part of ['start','end']){const h=$t('.clip-trim-handle.'+part);h.onpointerdown=e=>{if(!state)return;e.preventDefault();e.stopPropagation();video.pause();h.setPointerCapture(e.pointerId);h.onpointermove=ev=>{if(!h.hasPointerCapture(ev.pointerId))return;const r=track.getBoundingClientRect();set(part,(ev.clientX-r.left)/r.width*state.duration);};h.onpointerup=ev=>{if(h.hasPointerCapture(ev.pointerId))h.releasePointerCapture(ev.pointerId);h.onpointermove=null;};};h.onkeydown=e=>{const delta=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;if(delta){e.preventDefault();set(part,state[part]+delta*(e.shiftKey?1:1/24));}};}
  track.onclick=e=>{if(!state||e.target.closest('.clip-trim-handle,.clip-trim-grip,.clip-cut-marker'))return;const r=track.getBoundingClientRect();video.currentTime=Math.max(state.start,Math.min(state.end,(e.clientX-r.left)/r.width*state.duration));};
  video.ontimeupdate=()=>{if(!state)return;$t('.clip-trim-playhead').style.left=video.currentTime/state.duration*100+'%';if(!video.paused&&video.currentTime>=state.end)video.currentTime=state.start;};
  async function thumbnails(url,duration,token){const film=document.createElement('video');film.muted=true;film.preload='auto';film.src=url;try{await new Promise((ok,bad)=>{film.onloadedmetadata=ok;film.onerror=bad;});for(let i=0;i<8&&token===session&&dialog.open;i++){film.currentTime=Math.min(duration-.05,(i+.5)/8*duration);await new Promise((ok,bad)=>{film.onseeked=ok;film.onerror=bad;});if(token!==session)break;const canvas=document.createElement('canvas');canvas.width=128;canvas.height=72;const scale=Math.max(128/film.videoWidth,72/film.videoHeight),w=128/scale,h=72/scale;canvas.getContext('2d').drawImage(film,(film.videoWidth-w)/2,(film.videoHeight-h)/2,w,h,0,0,128,72);frames.append(canvas);}}catch{}finally{film.pause();film.removeAttribute('src');film.load();}}
  function finish(value){clearTimeout(cutTimer);cutRequest++;const done=resolve;resolve=null;session++;video.pause();video.removeAttribute('src');video.load();dialog.close();state=null;done?.(value);}
  $t('.clip-trim-close').onclick=()=>finish(null);dialog.oncancel=e=>{e.preventDefault();finish(null);};dialog.onclick=e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)finish(null);}};use.onclick=()=>{if(state&&!use.disabled)finish({start:state.start,end:state.end,duration:state.duration,...(state.detectCuts?{cut_candidates:state.cutCandidates.map(c=>({...c})),cut_review_start:Math.round(state.start*24),cut_review_end:Math.round(state.end*24)}:{})});};
  window.DirectorClipTrim={open({url,min=2,max=15,start=0,end,detectCuts=null,cutCandidates=[]}){if(resolve)finish(null);return new Promise(done=>{resolve=done;const token=++session;frames.replaceChildren();cutPanel.hidden=!detectCuts;cutMarkers.replaceChildren();cutList.replaceChildren();cutStatus.textContent='Detecting scene cuts…';use.disabled=true;video.onloadedmetadata=()=>{if(token!==session||!dialog.open)return;const duration=video.duration;if(!Number.isFinite(duration)||duration<min){$t('.clip-trim-length').textContent='Video must be at least '+min+' seconds.';return;}const a=Math.min(start,Math.max(0,duration-min)),b=Math.max(a+min,Math.min(end??a+max,duration,a+max));state={start:a,end:b,duration,min,max,detectCuts,cutCandidates:[],cutKey:null,cutReviewed:false,cutBusy:false,decisions:new Map(cutCandidates.map(c=>[c.frame,c.accepted]))};cutPanel.hidden=!detectCuts;cutMarkers.replaceChildren();video.currentTime=a;update();thumbnails(url,duration,token);};video.onerror=()=>{$t('.clip-trim-length').textContent='Could not open this video.';};video.src=url;dialog.showModal();});}};
})();
