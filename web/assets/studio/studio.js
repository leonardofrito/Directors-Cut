/* Shared navigation and controls for the existing Director's Cut editors. */
(() => {
  const el=(tag,cls='',text='')=>{
    const node=document.createElement(tag);
    node.className=cls;
    if(text)node.textContent=text;
    return node;
  };
  const icons={
    image:DirectorIcons.image, plus:DirectorIcons.plus, close:DirectorIcons.close,
    video:'<rect x="2" y="5" width="14" height="14" rx="3"/><path d="m16 10 6-4v12l-6-4"/>',
    motion:'<path d="M2 7h7M2 12h4M2 17h7M13 5l9 7-9 7z"/>',
    audio:'<path d="M2 10v4m4-8v12m4-16v20m4-15v10m4-12v14m4-9v4"/>',
    folder:'<path d="M3 19V5a1 1 0 0 1 1-1h6l2 3h8a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z"/>',
    library:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
    upload:'<path d="M3 15v4q0 2 2 2h14q2 0 2-2v-4M12 16V3m-5 5 5-5 5 5"/>',
    spark:'<path d="M10 4Q9 12 2 13q7 1 8 9 1-8 8-9-7-1-8-9ZM19 2v6m-3-3h6"/>',
    tree:'<circle cx="6" cy="5" r="3"/><circle cx="6" cy="19" r="3"/><circle cx="18" cy="12" r="3"/><path d="M6 8v8m0-8q0 4 5 4h4"/>',
    search:'<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>'
  };
  function icon(id){
    const svg=icons[id]||DirectorIcons[id];
    return svg.startsWith('<svg')?svg:'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">'+svg+'</svg>';
  }
  function btn(text,action,id,cls=''){
    const node=el('button','dc-button '+cls);
    node.type='button';if(id)node.setAttribute('aria-label',text);
    if(id)node.innerHTML=icon(id);
    node.append(el('span','',text));
    node.onclick=()=>safe(action);
    return node;
  }
  const header=document.querySelector('.app-header'),nav=el('nav','dc-nav');
  nav.setAttribute('aria-label','Studio');
  const brand=el('div','dc-brand');
  brand.innerHTML='<svg width="34" height="30" viewBox="0 0 36 30" aria-hidden="true"><path fill="currentColor" d="M6 3h9l-4 7H2zm12 0h8l-4 7h-8zm11 0h7l-4 7h-7zM2 13h30v11q0 3-3 3H5q-3 0-3-3z"/><path d="m14 15 9 5-9 5z" fill="#0b0b0c"/></svg><span>Director’s Cut</span>';
  header.prepend(brand,nav);
  const engine=btn('Offline',()=>{$('engine-settings').click();if(!config?.online)selectSettingsSection('connection');},null,'dc-engine');
  engine.title='ComfyUI connection';
  $('engine-settings').before(engine);
  function connectionLabel(){
    engine.textContent=config?.online?'Connected':'Offline';
    engine.dataset.online=String(Boolean(config?.online));
  }
  new MutationObserver(connectionLabel).observe($('connection'),{childList:true,attributes:true});
  connectionLabel();
  const modes={asset:'asset-creation',video:'directors-cut',motion:'second-take',audio:'audio-studio'};
  for(const [key,label] of Object.entries({asset:'Image',video:'Video',motion:'Motion',audio:'Audio'})){
    const node=btn(label,async()=>{
      if((key==='asset'||key==='video')&&!project){$('new-project').click();return;}
      if(DirectorApps.id!==modes[key]){
        await DirectorApps.select(modes[key]);
        if(!project&&(key==='asset'||key==='video'))$('new-project').click();
      }
      else if(key!=='audio')DirectorBoard.overview(key==='asset'?'asset':'video');
    },key==='asset'?'image':key);
    node.dataset.workspace=modes[key];nav.append(node);
  }
  nav.append(btn('Library',()=>openCatalog(),'library'));
  const updateNav=()=>{
    document.title='Director’s Cut · '+(nav.querySelector('[data-workspace="'+DirectorApps.id+'"]')?.textContent||'Image');
    for(const n of nav.children)n.setAttribute('aria-pressed',String(n.dataset.workspace===DirectorApps.id));
  };
  updateNav();
  $('open-library').querySelector('.library-label').textContent='References';
  $('open-generation-queue').title='Generation queue';
  $('engine-settings').title='Models, LoRAs and connection';
  const animate=btn('Use in video',async()=>{
    const item=currentShot(),draft=item?.drafts.find(t=>t.id===selectedDraft);
    if(!draft||draft.status!=='succeeded')return;
    const asset=project.assets.find(a=>a.id===item.asset_id);
    if(asset?.source_draft_id!==draft.id&&asset?.file!==draft.file){
      showAssetDialog({project:project.id,shot:shotId,draft:draft.id,variant:true,animate:true});
      $('asset-dialog-heading').textContent='Name this take for video';
      $('confirm-save-asset').textContent='Save and use in video';
      return;
    }
    await sendToVideo(asset);
  },'video','dc-animate');
  $('save-variant').after(animate);
  async function sendToVideo(asset){
    await DirectorApps.select('directors-cut');
    if(DirectorApps.id!=='directors-cut')return;
    if(!DirectorVideo.currentShot)throw new Error('Open a video shot and try again.');
    DirectorBoard.overview('video');
    if(!DirectorVideo.referenceIds().includes(asset.id))DirectorVideo.useAsset(asset);
    $('video-prompt').focus();
  }
  $('save-variant').onclick=()=>showAssetDialog({project:project.id,shot:shotId,draft:selectedDraft,variant:true});
  const tools={};
  function setup(kind,b){
    const asset=kind==='asset',group=el('div','dc-filters'),actions=el('div','dc-actions');
    const search=el('label','dc-search');search.innerHTML=icon('search');search.append(b.search);
    const empty=el('section','dc-start');
    empty.hidden=true;
    empty.innerHTML=icon(asset?'image':'video');
    empty.append(el('h2','',asset?'Create your first asset':'Create your first shot'),
      el('p','',asset?'Start with a prompt below or bring in an image.':'Describe a scene below or start with an image.'));
    const begin=btn('New project',()=>$('new-project').click(),'plus','dc-add');
    empty.append(begin);
    b.scroll.prepend(empty);
    if(!asset){
      const hero=el('section','dc-motion-intro');
      hero.hidden=true;
      const copy=el('div');
      copy.append(el('small','','TARA Motion Edit'),el('h2','','Start with a video'),
        el('p','','Trim a 4–30 second clip, then add the people or objects you want to change.'),
        btn('Import video',()=>$('swap-file').click(),'upload','dc-add'),
        btn('Use a generation',()=>DirectorSwap.chooseGeneration(),'video'));
      hero.append(copy);b.scroll.prepend(hero);
    }
    const treeButton=btn('Version tree',()=>lineage(kind),'tree');
    const ui=tools[kind]={group,actions,empty,begin,treeButton,category:''};
    if(asset){
      for(const [category,label] of Object.entries({'':'All assets',character:'Characters',location:'Locations',prop:'Props'})){
        const chip=btn(label,()=>{ui.category=category;b.scroll.scrollTop=0;DirectorBoard.refresh(kind);});
        chip.dataset.filter=category;group.append(chip);
      }
    }else{
      group.append(el('h2','','Shots'));
      group.append(document.querySelector('.board-sequence-actions'));
    }
    actions.append(search);
    if(asset){
      const folder=btn('New folder',()=>openCatalog(true),'folder','dc-folder-new');
      folder.title='New folder';actions.append(folder);
    }
    else actions.append(btn('Import image',()=>DirectorVideo.pickImages(),'upload','dc-import'));
    if(asset)actions.append(btn('Import',()=>{showAssetDialog();if(ui.category){$('asset-kind').value=ui.category;DirectorDropdowns.sync();}},'upload','dc-import'));
    actions.querySelector('.dc-import').title=asset?'Import images':'Import image';
    actions.append(btn(asset?'New asset':'New shot',()=>{ui.category='';b.search.value='';$(asset?'asset-new':'video-new').click();},'plus','dc-add'));
    b.bar.append(group,actions,treeButton);
    const composer=$(asset?'creation-workspace':'video-workspace').querySelector('.prompt-composer-toolbar');
    if(composer){
      const model=btn(asset?'Qwen Image 2.1':'MiniMax H3',()=>quickModel(kind),null,'dc-model');
      ui.model=model;model.setAttribute("aria-haspopup","dialog");
      model.insertAdjacentHTML('beforeend',DirectorIcons.chevron);
      const refs=btn('Assets',()=>openLibrary('all','assets'),'library','dc-refs');
      refs.title='Choose or import an @reference';
      composer.prepend(model,refs);
    }
  }
  const currentStudyId=kind=>kind==='asset'?shotId:DirectorVideo.currentShot?.id;
  function filter(kind,b,rows){
    if(!tools[kind])setup(kind,b);
    const ui=tools[kind],q=b.search.value.trim().toLowerCase(),motion=DirectorApps.id==='second-take';
    if(ui.pid!==project?.id){ui.category='';ui.pid=project?.id;}
    if(!motion){
      rows=rows.filter(r=>r.file||r.draft||r.shot.prompt&&r.shot.id!==currentStudyId(kind)||r.shot.title&&!/^(new asset|new shot|shot \d+)( \(?\d+\)?)?$/i.test(r.shot.title));
      ui.empty.hidden=!!(rows.length||ui.category||q);
      ui.begin.hidden=Boolean(project);
      ui.empty.querySelector('p').hidden=!project;
      ui.empty.querySelector('h2').hidden=!project;
      for(const chip of ui.group.querySelectorAll('[data-filter]'))chip.setAttribute('aria-pressed',String(ui.category===chip.dataset.filter));
      rows=rows.filter(r=>(!ui.category||ui.category===r.shot.asset_kind)&&(!q||[r.title,r.shot.prompt,r.draft?.settings?.prompt,project?.assets?.find(a=>a.id===r.shot.asset_id)?.handle].join(' ').toLowerCase().includes(q.replace(/^@/,''))));
    }
    if(kind==='video')b.scroll.querySelector('.dc-motion-intro').hidden=!motion||!!rows.length||!!DirectorSwap.peopleState.swap_source_id;
    b.board.classList.toggle('dc-no-match',!motion&&!rows.length&&ui.empty.hidden);
    return rows;
  }
  function sync(kind,b){
    if(!tools[kind])setup(kind,b);
    modelLabel(kind);
    const ui=tools[kind],overview=b.level==='overview',motion=DirectorApps.id==='second-take';
    ui.group.hidden=ui.actions.hidden=!overview||motion||!project;
    if(!overview||motion)ui.empty.hidden=true;
    ui.treeButton.hidden=b.level!=='tree'||motion;
    if(kind==='video'){
      if(!overview||!motion)b.scroll.querySelector('.dc-motion-intro').hidden=true;
      $('video-prompt').placeholder=motion?'Describe what to replace in @video1 and what to keep.':'Describe the scene, action and dialogue. Type @ to add a reference.';
    }

  }
  window.StudioUI={filter,sync,updateNav,sendToVideo};
  function modal(name,cls){
    const dialog=el('dialog','dc-dialog '+cls),bar=el('header');
    dialog.setAttribute('aria-label',name);
    bar.append(el('h2','',name),btn('Close',()=>dialog.close(),'close','dc-close'));
    dialog.append(bar);document.body.append(dialog);
    dialog.onclose=()=>dialog.remove();return dialog;
  }
  const families={'original':'Base','fast-omni':'OmniRef','hyperflow':'HyperFlow'};
  const imageFormats={standard:'Standard',gguf:'GGUF'};
  function modelLabel(kind){
    const button=tools[kind]?.model;
    if(!button||!config)return;
    const video=kind==='video',state=video?DirectorVideo.quickVideo():null;
    const count=(video?state.loras:selectedLoras).filter(r=>r.name&&r.enabled!==false&&r.strength!==0).length;
    const variant=video?(state.steps?'Pi-H3 '+state.steps+' steps':families[state.family]):imageFormats[$('model-format').value];
    const name=(video?'H3':'Qwen 2.1')+(variant?' · '+variant:'')+(count&&!state?.steps?' +'+count:'');
    const text=button.querySelector('span');
    if(text.textContent!==name)text.textContent=name;
    button.title='Switch model and LoRAs';
    if(button.getAttribute('aria-label')!==name+' · Switch model and LoRAs')button.setAttribute('aria-label',name+' · Switch model and LoRAs');
  }
  function quickModel(kind){
    const video=kind==='video';
    const d=modal(video?'MiniMax H3':'Qwen Image 2.1','dc-quick');
    const panel=el('div','dc-quick-panel'),footer=el('div','dc-controls');
    const choose=(label,options,value,onChange)=>{
      const field=el('label','dc-field',label),select=el('select');
      select.dataset.inlinePresets='true';
      for(const [key,text] of options)select.add(new Option(text,key));
      select.value=value;select.title=value;
      select.onchange=()=>{onChange(select.value);draw();};
      field.append(select);return field;
    };
    function save(){
      if(video)DirectorVideo.updateQuickLoras();
      else{saveEnginePreferences();renderLoras();lock();DirectorBoard.rememberWorking('asset');}
      modelLabel(kind);
    }
    function draw(){
      modelLabel(kind);panel.replaceChildren();
      const info=video?DirectorVideo.quickVideo():null;
      const family=video?info.family:$('model-format').value;
      const tabs=el('div','dc-family');
      for(const [id,name] of Object.entries(video?families:imageFormats)){
        const item=btn(name,()=>{
          if(id===family)return;
          if(video)DirectorVideo.setQuickVideo(id);
          else{$('model-format').value=id;$('model-format').onchange();}
          draw();
        });
        item.setAttribute('aria-pressed',String(id===family));tabs.append(item);
      }
      panel.append(tabs);
      const loader=video?config.video?.presets?.[family]?.loaders?.find(l=>l.node==='127'):
        currentWorkflow()?.formats?.[family]?.loaders?.find(l=>l.kind==='UNETLoader');
      const files=video?(config.video?.models||[]).filter(m=>m.preset===family).map(m=>m.file):loader?.options||[];
      const models=[...new Set([...files,...(loader?.options||[])])];
      const selected=video?info.model:selectedModels[loader?.node]||loader?.default;
      if(models.length){
        const options=models.map(f=>[f,f]);
        if(selected&&!models.includes(selected))options.unshift([selected,'Missing · '+selected]);
        panel.append(choose('Model file',options,selected||models[0],f=>{
          if(video)DirectorVideo.setQuickVideo(family,f,info.steps);
          else{selectedModels[loader.node]=f;saveEnginePreferences();renderModels();}
        }));
      }else panel.append(el('p','dc-hint',config.online?'No installed files for this version. Open settings to download one.':'Connect ComfyUI to see installed models and LoRAs.'));
      if(video&&family==='original'&&config.video?.pi_h3){
        panel.append(choose('Pi-H3 acceleration',[['0','Off'],['2','2 steps'],['4','4 steps']],String(info.steps),
          n=>DirectorVideo.setQuickVideo(family,info.model,Number(n))));
      }
      if(info?.steps){panel.append(el('p','dc-hint','Pi-H3 uses its own adapters. Turn it off to choose LoRAs.'));return;}
      const rows=video?info.loras:selectedLoras;
      const reserved=name=>/(?:h3_character_swap|minimax_h3_motion_transfer_tara|minimax_h3_character_swap)/i.test(name);
      const available=((video?config.video:config)?.loras?.files||[]).filter(n=>!reserved(n));
      const head=el('div','dc-controls');head.append(el('strong','','LoRAs'));
      const clear=btn('Disable all',()=>{for(const r of rows)if(!reserved(r.name))r.enabled=false;save();draw();});
      clear.disabled=!rows.some(r=>r.enabled!==false&&!reserved(r.name));head.append(clear);panel.append(head);
      for(const [i,row] of rows.entries()){
        if(reserved(row.name))continue;
        const box=el('div','dc-adapter'),toggle=el('input'),weight=el('input');
        toggle.type='checkbox';toggle.checked=row.enabled!==false;toggle.setAttribute('aria-label','Enable LoRA '+(i+1));
        toggle.onchange=()=>{row.enabled=toggle.checked;save();clear.disabled=!rows.some(r=>r.enabled!==false);};
        const opts=[...new Set([row.name,...available].filter(Boolean))].map(f=>[f,f]);
        if(!row.name)opts.unshift(['','Choose file…']);
        weight.type='number';weight.min='-10';weight.max='10';weight.step='0.05';weight.value=row.strength;
        weight.setAttribute('aria-label','Strength '+(i+1));weight.title='Strength';
        weight.onchange=()=>{if(weight.value&&Math.abs(Number(weight.value))<=10){row.strength=Number(weight.value);save();}weight.value=row.strength;};
        const remove=btn('Remove LoRA '+(i+1),()=>{rows.splice(i,1);save();draw();},'close','dc-close');
        box.append(toggle,choose('LoRA '+(i+1),opts,row.name,f=>{row.name=f;row.enabled=true;save();}),weight,remove,loraScope(row,video,save));panel.append(box);
      }
      if(available.length&&rows.length<16){
        panel.append(choose('Add LoRA',[['','Select installed LoRA…'],...available.map(f=>[f,f])],'',name=>{
          if(!name)return;
          rows.push({name,enabled:true,strength:1});save();
        }));
      }else if(!rows.length)panel.append(el('p','dc-hint','No LoRAs available.'));
    }
    footer.append(btn('All settings',()=>{d.close();$('engine-settings').click();}),btn('Done',()=>d.close(),null,'dc-add'));
    d.append(panel,footer);draw();d.showModal();
  }
  function lineage(kind){
    const shot=kind==='asset'?currentShot():DirectorVideo.currentShot;
    if(!shot)return;
    const d=modal(shot.title+' · Version tree','dc-lineage'),list=el('div','dc-branches');
    const rows=shot.drafts,seen=new Set(),groups=new Map(),ids=new Set(rows.map(r=>r.id));
    for(const r of rows){
      const src=r.settings?.edit_source;
      const id=r.parent_draft_id||(src?.shot_id===shot.id?src.draft_id:'');
      const key=ids.has(id)?id:'';
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(r);
    }
    const origin=project.shots.find(s=>s.id===shot.origin?.shot_id);
    if(origin?.drafts.some(r=>r.id===shot.origin.draft_id))list.append(btn('From '+origin.title,()=>{d.close();return DirectorBoard.openTake(origin.id,shot.origin.draft_id);},'tree'));
    function visit(row,depth){
      if(seen.has(row.id))return;
      seen.add(row.id);
      const line=el('article');line.style.setProperty('--indent',Math.min(16,depth)*20+'px');
      const ready=row.status==='succeeded';
      if(ready){
        const media=el(kind==='asset'?'img':'video');
        media.src=kind==='asset'?'/api/projects/'+project.id+'/shots/'+shot.id+'/drafts/'+row.id+'/thumbnail':fileURL(row.file)+'#t=0.1';
        media.loading='lazy';media.preload='metadata';media.muted=true;
        line.append(media);
      }
      const label=el('div');
      label.append(el('strong','','Take '+row.number+(ready?'':' · '+row.status)),el('p','',row.settings?.prompt||'Imported image'));
      line.append(label);
      if(ready)line.append(btn('Open',()=>{d.close();return DirectorBoard.openTake(shot.id,row.id);}));
      if(row.settings)line.append(btn('Reuse',()=>{d.close();return DirectorBoard.openTake(shot.id,row.id,'tree');},'reset'));
      list.append(line);
      for(const child of groups.get(row.id)||[])visit(child,depth+1);
    }
    for(const r of groups.get('')||[])visit(r,0);
    for(const r of rows)visit(r,0);
    for(const variant of project.shots.filter(s=>s.origin?.shot_id===shot.id)){
      const take=variant.drafts.find(t=>t.status==='succeeded');
      if(take)list.append(btn(variant.title,()=>{d.close();return DirectorBoard.openTake(variant.id,take.id,'tree');},'tree'));
    }
    if(!rows.length)list.append(el('p','','New takes will appear here.'));
    d.append(list);d.showModal();
  }


  async function openCatalog(createFolder=false){
    const d=modal('Library','dc-catalog'),panel=el('div','dc-catalog-panel');
    const aside=el('aside'),content=el('section'),controls=el('div','dc-controls'),grid=el('div','dc-grid');
    const search=el('input');search.type='search';search.placeholder='Search names and prompts';search.setAttribute('aria-label',search.placeholder);
    const type=el('select');type.setAttribute('aria-label','Filter media');type.dataset.inlinePresets='true';
    for(const [key,label] of Object.entries({'':'All media',asset:'Images',video:'Videos',motion:'Motion',audio:'Audio'}))type.add(new Option(label,key));
    const status=el('span','','Loading…'),move=btn('Move',()=>chooseFolder(),'folder');
    const selected=new Set();
    controls.append(search,type,status,move);
    content.append(controls,grid);panel.append(aside,content);d.append(panel);d.showModal();
    let data,folder='',scope=createFolder?DirectorApps.projectId||'':'',limit=36,items=[];
    const folderById=id=>data.folders.find(f=>f.id===id);
    const nameOf=id=>data.projects.find(p=>p.id===id)?.name;
    async function update(action){
      try{
        Object.assign(data,await api('/studio/library','POST',action));
        if(action.action==='create')folder=data.folders.at(-1).id;
        if(folder&&!folderById(folder))folder='';
        draw();
      }catch(e){status.textContent=e.message;}
    }
    function nameDialog(rename=false){
      const f=modal(rename?'Rename folder':'New folder','dc-name');
      const input=el('input');input.maxLength=80;input.placeholder='e.g. Wardrobe';input.setAttribute('aria-label','Folder name');input.value=rename?folderById(folder).name:'';
      const select=el('select');select.dataset.inlinePresets='true';select.setAttribute('aria-label','Project');
      select.add(new Option('All projects',''));
      for(const p of data.projects)select.add(new Option(p.name,p.id));
      select.value=scope&&scope!=='free'?scope:DirectorApps.projectId||'';
      const save=btn(rename?'Rename':'Create folder',()=>{
        if(!input.value.trim()){input.focus();return;}
        f.close('save');return update({action:rename?'rename':'create',name:input.value.trim(),folder,project:select.value});
      },null,'dc-add');
      input.onkeydown=e=>{if(e.key==='Enter')save.click();};
      if(!rename&&!folder)f.append(el('label','','Project'),select);
      if(!rename&&folder)f.append(el('p','dc-folder-location','Inside '+folderById(folder).name));
      const actions=el('div','dc-controls');
      actions.append(btn('Cancel',()=>f.close()),save);
      f.append(el('label','','Folder name'),input,actions);f.showModal();input.focus();input.select();
      if(createFolder){
        createFolder=false;
        f.addEventListener('close',()=>{if(!f.returnValue)d.close();},{once:true});
      }
    }
    function chooseFolder(){
      const f=modal('Move '+selected.size+' to','dc-name');
      const moveTo=id=>{f.close();return update({action:'move',keys:[...selected],folder:id});};
      f.append(btn('Unfiled',()=>moveTo(''),'folder'));
      function children(id,depth=0){
        for(const target of data.folders.filter(v=>v.parent===id)){
          const name=(!depth&&target.project?(nameOf(target.project)||'Other')+' / ':'')+target.name;
          const row=btn(name,()=>moveTo(target.id),'folder');
          row.style.marginLeft=depth*14+'px';f.append(row);children(target.id,depth+1);
        }
      }
      children('');
      if(!data.folders.length)f.append(el('p','','Create a folder in the sidebar first.'));
      f.showModal();
    }
    function draw(){
      aside.replaceChildren();
      const pick=(text,pid,id='',depth=0)=>{
        const node=btn(text,()=>{scope=pid;folder=id;draw();},id?'folder':pid?'':'library');
        node.setAttribute('aria-pressed',String(id?folder===id:!folder&&scope===pid));
        node.style.paddingLeft=12+depth*14+'px';aside.append(node);
        if(id)for(const child of data.folders.filter(v=>v.parent===id))pick(child.name,pid,child.id,depth+1);
      };
      pick('All media','');pick('Unfiled','free');
      aside.append(el('h3','','Projects'),btn('New project',()=>{d.close();$('new-project').click();},'plus','dc-create'));
      for(const p of data.projects)pick(p.name,p.id);
      aside.append(el('h3','','Folders'),btn(folder?'New subfolder':'New folder',()=>nameDialog(),'plus','dc-create'));
      for(const f of data.folders.filter(f=>!f.parent))pick((nameOf(f.project)?nameOf(f.project)+' / ':'')+f.name,f.project,f.id);
      if(folder){
        const tools=el('div','dc-folder-tools');
        tools.append(btn('Rename',()=>nameDialog(true)),btn('Remove',()=>{
          if(confirm('Remove this folder? Its media and subfolders will be kept.'))return update({action:'remove',folder});
        }));aside.append(tools);
      }
      reset();
    }
    function count(){
      move.disabled=!selected.size;status.textContent=selected.size?selected.size+' selected':items.length+(items.length===1?' item':' items');
    }
    function reset(){
      const q=search.value.toLowerCase().trim();
      selected.clear();limit=36;grid.scrollTop=0;grid.replaceChildren();
      items=data.items.filter(i=>{
        const place=data.places[i.key];
        const inScope=folder?place===folder:scope==='free'?!place:!scope||i.pid===scope||folderById(place)?.project===scope;
        return inScope&&(!type.value||type.value===i.kind)&&[i.title,i.category,i.prompt,i.project].join(' ').toLowerCase().includes(q);
      });
      count();more();
      if(!items.length){
        const blank=el('div','dc-empty',q||type.value?'No matches.':folder?'Select media in All media and choose Move to fill this folder.':'No media here yet.');
        if(folder&&!q&&!type.value)blank.append(btn('All media',()=>{folder='';scope='';draw();},'library','dc-create'));
        grid.append(blank);
      }
    }
    function more(){
      for(const item of items.slice(grid.childElementCount,limit)){
        const card=el('article','dc-item'),check=el('input');
        check.type='checkbox';check.setAttribute('aria-label','Select '+item.title);
        check.onchange=()=>{if(check.checked)selected.add(item.key);else selected.delete(item.key);count();};
        const preview=btn(item.title,()=>detail(item),null,'dc-thumb');
        const media=el(item.media==='image'?'img':item.media);
        if(item.media==='image'){
          media.src=item.source?fileURL(item.file,item.pid):'/api/projects/'+item.pid+'/shots/'+item.sid+'/drafts/'+item.did+'/thumbnail';media.alt='';media.loading='lazy';
        }else if(item.media==='video'){
          media.src=fileURL(item.file,item.pid)+'#t=0.1';media.preload='metadata';media.muted=true;media.playsInline=true;
        }
        if(item.media==='audio')preview.insertAdjacentHTML('afterbegin',icon('audio'));else preview.prepend(media);
        card.append(check,preview,el('small','',item.project+(item.source?' · Imported':' · Take '+item.number)));grid.append(card);
      }
    }
    function detail(item){
      const view=modal(item.title,'dc-detail'),media=el(item.media==='image'?'img':item.media);
      media.src=fileURL(item.file,item.pid);media.controls=true;
      const tools=el('div','dc-controls');
      const download=(label,file)=>{
        const a=el('a','dc-button',label);a.href=fileURL(file,item.pid);a.download=item.title+(item.number?'-'+item.number:'')+'.'+file.split('.').pop();tools.append(a);
      };
      download('Download',item.file);
      if(item.audio&&item.file!==item.audio)download('Audio',item.audio);
      const open=async(level)=>{
        view.close();d.close();
        if(['video','asset'].includes(item.kind)&&project?.id!==item.pid){
          await DirectorApps.select('asset-creation');await openProject(item.pid);
        }
        await DirectorApps.select(modes[item.kind]);
        if(DirectorApps.id!==modes[item.kind])return;
        if(item.kind==='audio')return item.source?DirectorAudio.useMedia(item.did):DirectorAudio.reuseTake(item.did);
        if(project.id!==item.pid)throw new Error('Open the original project to reuse this take.');
        await DirectorBoard.openTake(item.sid,item.did,level);
      };
      if(item.media==='video'&&item.source!=='audio_media'&&item.source!=='motion_references'){
        tools.append(btn('Voice swap',async()=>{
          const response=await fetch(fileURL(item.file,item.pid));
          if(!response.ok)throw new Error('Video unavailable.');
          if(Number(response.headers.get('Content-Length'))>128*1024*1024)throw new Error('Choose a video under 128 MB.');
          const file=new File([await response.blob()],item.title+'.mp4',{type:'video/mp4'});
          if(!view.open)return;
          view.close();d.close();
          await DirectorApps.select('audio-studio');
          if(DirectorApps.id==='audio-studio')await DirectorAudio.useVideo(file);
        },'audio'));
      }
      if(!item.source||item.source==='audio_media')tools.append(btn('Reuse',()=>open('tree'),'reset'));
      if(!item.source&&item.kind!=='audio')tools.append(btn('Open take',()=>open('full'),null,'dc-add'));
      view.append(media,el('p','',item.prompt),tools);view.showModal();
      view.addEventListener('close',()=>{if(media.pause)media.pause();});
    }
    search.oninput=type.onchange=()=>{if(data)reset();};
    grid.onscroll=()=>{if(limit<items.length&&grid.scrollTop+grid.clientHeight>=grid.scrollHeight-350){limit+=36;more();}};
    move.disabled=true;
    try{data=await api('/studio/library');if(d.open){draw();if(createFolder)nameDialog();}}
    catch(e){status.textContent=e.message;}
  }
  document.addEventListener('director-ready',()=>{updateNav();window.render();});
})();
