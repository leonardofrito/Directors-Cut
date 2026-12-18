/* Audio workspace: the same local Comfy queue, with reusable voice recordings. */
(() => {
  const root=document.createElement('main');root.id='audio-workspace';root.hidden=true;
  root.setAttribute('aria-label','Audio studio');
  root.innerHTML=`<aside class="audio-editor card">
    <div class="card-header"><h2>Audio studio</h2><span class="mode-pill">Local</span></div>
    <div class="audio-editor-body">
      <div class="audio-modes" role="group" aria-label="Audio task">
        <button type="button" data-audio-mode="design"><strong>Create voice</strong><span>Design a voice from words</span></button>
        <button type="button" data-audio-mode="clone"><strong>Clone voice</strong><span>New words, your saved voice</span></button>
        <button type="button" data-audio-mode="swap"><strong>Voice swap</strong><span>Replace the voice in audio or video</span></button>
      </div>
      <label class="audio-field">Name<input id="audio-title" maxlength="120" placeholder="Name this take"></label>
      <div id="audio-engine-field" class="audio-field"><span>Generation</span><div class="audio-speed" role="group" aria-label="Voice generation speed"><button type="button" data-audio-engine="fast">Fast</button><button type="button" data-audio-engine="standard">Standard</button></div><small id="audio-engine-help">Qwen Fast · initial preparation may take a moment.</small></div>
      <label id="audio-instruct-field" class="audio-field">Voice description<textarea id="audio-instruct" rows="4" maxlength="4000" placeholder="Describe the voice, accent and delivery…"></textarea></label>
      <section id="audio-source-field" class="audio-field" hidden><span>Original audio or video</span><button type="button" id="audio-source-upload" class="audio-upload"><span class="audio-upload-symbol">↥</span><strong>Drop audio or video</strong><small>or click to upload · audio 64 MB / video 128 MB</small></button><div id="audio-source-preview"></div></section>
      <section id="audio-voice-field" class="audio-field" hidden><span>Target voice</span><button type="button" id="audio-voice-upload" class="audio-upload"><span class="audio-upload-symbol">♫</span><strong>Upload a voice sample</strong><small>5–25 seconds of clean speech recommended</small></button><select id="audio-voice-select" aria-label="Saved voice"><option value="">Choose a saved voice…</option></select><div id="audio-voice-preview"></div></section>
      <label id="audio-text-field" class="audio-field">Words to speak<textarea id="audio-text" rows="3" maxlength="4000" placeholder="Write the words for this recording…"></textarea></label>
      <label id="audio-transcript-field" class="audio-field" hidden>Reference transcript <span class="audio-optional">optional</span><textarea id="audio-reference-text" rows="2" maxlength="4000" placeholder="Exact words in the voice sample. Leave blank to use voice identity only."></textarea></label>
      <div id="audio-background-field" class="audio-background" hidden><div><strong>Keep background</strong><small>Separate the voice and restore music and ambience.</small></div><button type="button" id="audio-background" role="switch" aria-checked="true" aria-label="Keep background"><span></span></button></div>
      <div class="audio-two-fields"><label id="audio-language-field" class="audio-field">Language<select id="audio-language">${['Portuguese','English','Spanish','French','German','Italian','Japanese','Korean','Chinese','Russian','Auto'].map(x=>`<option>${x}</option>`).join('')}</select></label><label class="audio-field">Seed<input id="audio-seed" type="number" min="-1" max="9007199254740991" step="1" value="-1" title="-1 chooses a new seed"></label></div>
      <details id="audio-swap-options" hidden><summary>Conversion settings</summary><div class="audio-two-fields"><label class="audio-field">Steps<input id="audio-steps" type="number" min="1" max="100" value="25"></label><label class="audio-field">Voice similarity<input id="audio-cfg" type="number" min="0" max="1" step="0.05" value="0.5"></label></div></details>
      <p id="audio-readiness" class="control-help" role="status"></p>
    </div><div class="audio-run"><button type="button" id="audio-generate" class="primary">Create voice</button></div>
  </aside><section class="audio-results"><div class="audio-results-heading"><div><span class="eyebrow">YOUR RECORDINGS</span><h1>Voice library <span id="audio-take-count">0</span></h1></div><button type="button" id="audio-refresh" class="subtle" aria-label="Refresh audio workspace">↻</button></div><div id="audio-takes" class="audio-takes"></div></section>
  <input id="audio-source-file" type="file" accept="audio/*,video/*" hidden><input id="audio-voice-file" type="file" accept="audio/*,video/*" hidden>`;
  document.querySelector('.page-shell').append(root);
  const el=id=>document.getElementById('audio-'+id),active=s=>['queued','submitting','pending','running','downloading'].includes(s);
  el('source-field').before(el('background-field'));
  root.addEventListener('play',event=>{root.querySelectorAll('audio,video').forEach(m=>{if(m!==event.target)m.pause();});},true);
  let state={operation:'design',engine:'fast',title:'',text:'Oi, gente! Hoje eu trouxe uma novidade que eu adorei. Vem comigo que eu vou mostrar tudo pra vocês!',instruct:'An adult Brazilian woman speaking native Brazilian Portuguese. A warm, lightly husky feminine voice. Friendly and confident, with natural conversational delivery and clear pronunciation.',language:'Portuguese',seed:-1,keep_background:true,steps:25,cfg:.5,source_id:'',voice_id:'',reference_text:''};
  try{state={...state,...JSON.parse(localStorage.getItem('dc-audio-studio-v1')||'{}')};}catch{}
  if(!['design','clone','swap'].includes(state.operation))state.operation='design';
  let data={takes:[],media:[]},ready={},timer=null,visible=false,uploading=false,submitting=false,requestId=null,refreshing=false;
  const cards=new Map(),url=file=>'/files/'+encodeURIComponent(data.id)+'/'+file.split('/').map(encodeURIComponent).join('/');
  const save=()=>{requestId=null;try{localStorage.setItem('dc-audio-studio-v1',JSON.stringify(state));}catch{}};
  const make=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  function fill(){for(const [key,id] of [['title','title'],['text','text'],['instruct','instruct'],['language','language'],['seed','seed'],['steps','steps'],['cfg','cfg'],['reference_text','reference-text']])el(id).value=state[key];}
  function controls(){
    const op=state.operation;
    root.querySelectorAll('[data-audio-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.audioMode===op)));
    root.querySelectorAll('[data-audio-engine]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.audioEngine===state.engine)));
    for(const [id,on] of [['engine',op==='design'],['instruct',op==='design'],['source',op==='swap'],['voice',op!=='design'],['text',op!=='swap'],['transcript',op==='clone'],['background',op==='swap'],['language',op!=='swap']])el(id+'-field').hidden=!on;
    el('swap-options').hidden=op!=='swap';
    el('background').setAttribute('aria-checked',String(state.keep_background));
    el('engine-help').textContent=state.engine==='fast'?'Qwen Fast · initial preparation may take a moment.':'Qwen Standard · original voice design model.';
    const capability=op==='design'?'design_'+state.engine:op;
    const supported=Boolean(ready[capability]);
    el('generate').disabled=uploading||submitting||!supported;
    el('generate').textContent=submitting?'Adding to queue…':uploading?'Uploading…':op==='design'?'Create voice':op==='clone'?'Generate speech':'Swap voice';
    el('readiness').textContent=ready.online===false?'Connect ComfyUI in Settings to generate audio.':!supported?'This audio node is unavailable. Check the installed ComfyUI nodes, then refresh.':op==='swap'?'Seed-VC · keeps the original words and timing.':op==='clone'?'Qwen · new speech from your voice reference.':'Describe a voice, then save your favorite recording.';
  }
  function preview(kind){
    const target=el(kind+'-preview'),item=data.media.find(m=>m.id===state[kind+'_id']);
    if(target.dataset.media===(item?.id||''))return;
    target.replaceChildren();target.dataset.media=item?.id||'';
    if(!item)return;
    target.append(make('p','audio-file-name',`${item.name} · ${Math.round(item.duration*10)/10}s${kind==='source'&&item.video?' · video speech extracted':''}`));
    const audio=make('audio');audio.controls=true;audio.preload='none';audio.src=url(item.file);target.append(audio);
  }
  function voices(){
    const select=el('voice-select');const stamp=data.media.filter(m=>m.kind==='voice').map(m=>m.id).join('|');
    if(select.dataset.stamp!==stamp){select.replaceChildren(new Option('Choose a saved voice…',''));for(const item of data.media.filter(m=>m.kind==='voice'))select.append(new Option(item.name,item.id));select.dataset.stamp=stamp;}
    select.value=state.voice_id;
    preview('source');preview('voice');
  }
  function reuse(take){
    const s=take.settings;
    state={...state,...s,voice_id:s.voice?.id||'',source_id:s.source?.id||''};
    delete state.voice;delete state.source;delete state.studio_app;
    fill();save();controls();voices();el('title').focus();
  }
  function card(take){
    let entry=cards.get(take.id);
    if(!entry){
      const box=make('article','audio-take card'),head=make('div','audio-take-head'),label=make('div'),name=make('h2'),meta=make('span','audio-take-meta');
      name.textContent=take.settings.title;meta.textContent=`Take ${String(take.number).padStart(2,'0')} · ${take.settings.operation==='swap'?'Seed-VC':take.settings.engine==='fast'?'Qwen Fast':'Qwen'}`;
      label.append(name,meta);head.append(label);
      const reuseButton=make('button','subtle','↻');reuseButton.title='Reuse settings';reuseButton.setAttribute('aria-label','Reuse settings');reuseButton.onclick=()=>reuse(entry.take);head.append(reuseButton);
      const media=make('div','audio-take-media'),status=make('p','audio-take-status'),progress=make('progress'),actions=make('div','audio-take-actions');progress.max=1;
      box.append(head,media,progress,status,actions);entry={box,media,status,progress,actions,take,terminal:null};cards.set(take.id,entry);
    }
    entry.take=take;entry.progress.hidden=!active(take.status);entry.progress.value=Math.max(0,Math.min(1,take.progress||0));
    entry.status.textContent=take.status==='failed'?take.error||'Generation failed.':take.status==='succeeded'?'Ready':take.status==='cancelled'?'Cancelled':take.stage||take.status;
    entry.box.classList.toggle('audio-take-failed',take.status==='failed');
    if(entry.terminal!==take.status){
      entry.actions.replaceChildren();
      if(active(take.status)){
        const cancel=make('button','subtle','Cancel');cancel.onclick=()=>safe(async()=>{cancel.disabled=true;try{await api(`/projects/${data.id}/shots/${data.shot_id}/drafts/${take.id}/cancel`,'POST',{});await refresh();}finally{cancel.disabled=false;}});entry.actions.append(cancel);
      }else if(take.status==='succeeded'){
        if(!entry.media.firstChild){
          if(take.media_type==='video'){
            const video=make('video');video.controls=true;video.preload='metadata';video.src=url(take.file);entry.media.append(video);
          }else{
            const art=make('div','audio-take-art');art.setAttribute('aria-hidden','true');art.innerHTML='<span>♫</span>';
            const audio=make('audio');audio.controls=true;audio.preload='metadata';audio.src=url(take.file);entry.media.append(art,audio);
          }
        }
        const use=make('button','subtle','Use voice');use.onclick=()=>safe(async()=>{use.disabled=true;try{const voice=await api(`/audio/takes/${take.id}/use-voice`,'POST',{});state.voice_id=voice.id;state.reference_text=voice.text||'';save();await refresh();fill();controls();toast('Voice saved. Choose Speak with a voice or Voice swap.');}finally{use.disabled=false;}});
        const download=make('a','button','Download');download.href=url(take.file)+'?download=1';download.download='';entry.actions.append(use,download);
        if(take.media_type==='video'){const audio=make('a','button','Audio');audio.href=url(take.audio_file)+'?download=1';audio.download='';entry.actions.append(audio);}
      }
      entry.terminal=take.status;
    }
    return entry.box;
  }
  function takes(){
    const list=el('takes');el('take-count').textContent=data.takes.length;
    if(!data.takes.length){if(!list.firstChild){const empty=make('div','audio-empty');empty.innerHTML='<div aria-hidden="true">♫</div><h2>Your next voice starts here</h2><p>Create a voice or upload a clip.<br>Your recordings will appear here.</p>';list.append(empty);}return;}
    list.querySelector('.audio-empty')?.remove();
    const ordered=[...data.takes].reverse();for(let i=0;i<ordered.length;i++){const box=card(ordered[i]);if(list.children[i]!==box)list.insertBefore(box,list.children[i]||null);}
  }
  async function refresh(){
    if(refreshing)return;refreshing=true;
    try{data=await api('/audio');if(visible){voices();takes();}}finally{refreshing=false;}
  }
  async function check(){ready=await api('/audio/capabilities');controls();}
  async function upload(kind,file){
    if(!file||uploading)return;uploading=true;controls();
    try{
      const body=new FormData();body.append('media',file);
      const response=await fetch('/api/audio/media/'+kind,{method:'POST',body}),item=await response.json();
      if(!response.ok)throw new Error(item.error||'Upload failed.');
      state[kind+'_id']=item.id;if(kind==='voice')state.reference_text='';save();await refresh();fill();
    }finally{uploading=false;controls();}
  }
  for(const kind of ['source','voice']){
    el(kind+'-upload').onclick=()=>el(kind+'-file').click();
    el(kind+'-file').onchange=()=>{const file=el(kind+'-file').files[0];el(kind+'-file').value='';safe(()=>upload(kind,file));};
    const zone=el(kind+'-upload');zone.ondragover=e=>{e.preventDefault();zone.classList.add('dragging');};zone.ondragleave=()=>zone.classList.remove('dragging');zone.ondrop=e=>{e.preventDefault();zone.classList.remove('dragging');safe(()=>upload(kind,e.dataTransfer.files[0]));};
  }
  el('voice-select').onchange=()=>{state.voice_id=el('voice-select').value;state.reference_text=data.media.find(m=>m.id===state.voice_id)?.text||'';fill();save();voices();};
  root.querySelectorAll('[data-audio-mode]').forEach(b=>b.onclick=()=>{state.operation=b.dataset.audioMode;save();controls();});
  root.querySelectorAll('[data-audio-engine]').forEach(b=>b.onclick=()=>{state.engine=b.dataset.audioEngine;save();controls();});
  el('background').onclick=()=>{state.keep_background=!state.keep_background;save();controls();};
  for(const [key,id] of [['title','title'],['text','text'],['instruct','instruct'],['language','language'],['seed','seed'],['steps','steps'],['cfg','cfg'],['reference_text','reference-text']])el(id).oninput=()=>{state[key]=['seed','steps','cfg'].includes(key)?Number(el(id).value):el(id).value;save();};
  el('generate').onclick=()=>safe(async()=>{
    if(submitting||uploading)return;
    if(state.operation!=='swap'&&!state.text.trim())throw new Error('Write the words to speak.');
    if(state.operation==='design'&&!state.instruct.trim())throw new Error('Describe the voice.');
    if(state.operation!=='design'&&!state.voice_id)throw new Error('Choose the target voice.');
    if(state.operation==='swap'&&!state.source_id)throw new Error('Upload the original audio or video.');
    if(!Number.isSafeInteger(state.seed)||state.seed < -1)throw new Error('Use a whole seed number, or -1 for random.');
    submitting=true;requestId??=submissionId();controls();
    try{await api('/audio/generate','POST',{...state,request_id:requestId});requestId=null;await refresh();}finally{submitting=false;controls();}
  });
  el('refresh').onclick=()=>safe(async()=>{await Promise.all([refresh(),check()]);});
  fill();controls();
  window.DirectorAudio={useMedia(id){
    const item=data.media.find(m=>m.id===id);
    if(!item)throw new Error('Saved recording unavailable.');
    state.operation=item.kind==='voice'?'clone':'swap';
    state[item.kind+'_id']=id;
    if(item.kind==='voice')state.reference_text=item.text||'';
    save();fill();voices();controls();
  },async useVideo(file){state.operation='swap';save();controls();await upload('source',file);},reuseTake(id){const take=data.takes.find(t=>t.id===id);if(take)reuse(take);},get busy(){return uploading||submitting;},async enter(){visible=true;document.getElementById('video-workspace').hidden=true;root.hidden=false;await Promise.all([refresh(),check()]);clearInterval(timer);timer=setInterval(()=>{if(visible&&!document.hidden)safe(refresh);},2000);},leave(){visible=false;root.hidden=true;clearInterval(timer);root.querySelectorAll('audio,video').forEach(m=>m.pause());}};
})();
