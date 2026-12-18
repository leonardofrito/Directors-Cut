/* Small, event-driven motion. Only visible generation surfaces keep looping. */
(() => {
  const motion=window.DirectorMotion,reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const active=d=>d&&['queued','submitting','pending','running','downloading'].includes(d.status);
  function amount(d){
    // Encoder/model-loading progress is per-node, not image-generation progress.
    if(!d.sampling)return null;
    if(d.sampling&&Number(d.sampling_steps)>0)return Math.max(0,Math.min(1,Number(d.sampling_step||0)/Number(d.sampling_steps)));
    return null; // No sampler step count: a per-node graph fraction is not sampling progress.
  }
  function label(d){return d.status==='queued'?'Queued':d.status==='submitting'?'Preparing':d.status==='downloading'?(d.stage==='Applying final audio'?d.stage:'Saving'):d.sampling?'Sampling':d.stage||'Generating';}
  motion.progress=(root,d,compact=false)=>{
    if(!root||!d)return;
    let meter=root.querySelector(':scope>.generation-meter');
    if(!meter){meter=document.createElement('span');meter.className='generation-meter';meter.innerHTML='<span class="generation-meter-stage"></span><strong class="generation-meter-value"></strong><span class="generation-meter-steps"></span><span class="generation-meter-track"><i></i></span>';root.replaceChildren(meter);}
    const stamp=[d.id,d.status,label(d),d.sampling,d.sampling_step,d.sampling_steps,compact].join('|');
    if(meter.dataset.state===stamp)return;
    meter.dataset.state=stamp;
    meter.classList.toggle('waiting',d.status==='queued');
    meter.classList.toggle('compact',compact);const value=amount(d),percent=meter.querySelector('.generation-meter-value');
    meter.querySelector('.generation-meter-stage').textContent=label(d);
    if(value!==null&&d.status!=='queued'){percent.textContent=Math.round(value*100)+'%';percent.hidden=false;}else percent.hidden=true;
    meter.querySelector('.generation-meter-steps').textContent=d.sampling&&d.sampling_steps?`${d.sampling_step||0} / ${d.sampling_steps} steps`:'';
    const track=meter.querySelector('.generation-meter-track');track.classList.toggle('indeterminate',value===null&&d.status!=='queued');track.firstElementChild.style.transform=`scaleX(${d.status==="queued"?0:value??.3})`;
    track.setAttribute('role','progressbar');track.setAttribute('aria-label',label(d));track.setAttribute('aria-valuemin','0');track.setAttribute('aria-valuemax','100');
    if(value!==null)track.setAttribute('aria-valuenow',String(Math.round(value*100)));else track.removeAttribute('aria-valuenow');
  };
  const activity=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries)target.classList.toggle('motion-offscreen',!isIntersecting);
  });
  const surfaces=new WeakSet();
  function watch(el,live){
    if(live===surfaces.has(el))return;
    if(live){surfaces.add(el);activity.observe(el);}
    else{surfaces.delete(el);activity.unobserve(el);el.classList.remove('motion-offscreen');}
  }
  motion.generation=(root,d)=>{
    if(!root)return;const running=Boolean(active(d));root.dataset.phase=d?.status||'idle';root.classList.toggle('generation-live',running);root.querySelector('p').hidden=running;
    watch(root,running&&d.status!=='queued');
    if(!running){root.querySelector('.generation-meter-host')?.remove();return;}
    let host=root.querySelector('.generation-meter-host');if(!host){host=document.createElement('span');host.className='generation-meter-host';root.append(host);}motion.progress(host,d);
  };
  motion.take=(card,d)=>{
    watch(card,Boolean(active(d)&&d.status!=='queued'));card.dataset.active=String(Boolean(active(d)));const placeholder=card.querySelector('.take-placeholder');if(!placeholder||!active(d))return;
    let stage=placeholder.querySelector('.take-stage');
    if(!stage){placeholder.replaceChildren();stage=document.createElement('span');stage.className='take-stage';const percent=document.createElement('strong');percent.className='take-percent';placeholder.append(stage,percent);}
    stage.textContent=label(d);const value=amount(d),percent=placeholder.querySelector('.take-percent');percent.textContent=value!==null&&d.status!=='queued'?Math.round(value*100)+'%':'';
    placeholder.classList.toggle('working',d.status!=='queued');
  };
  const groups='.video-camera-tabs,.video-camera-choices,.library-tabs,.settings-tabs,.workspace-tabs [role=tablist],.generation-controls,.advanced-tabs';
  const previous=new WeakMap(),states=new WeakMap(),observed=new Set();let frame=0;
  const resize=new ResizeObserver(()=>schedule());
  function selection(el){
    if(!el.isConnected||!el.getClientRects().length)return;
    if(!observed.has(el)){observed.add(el);resize.observe(el);}
    el.classList.add('selection-motion');
    const chosen=[...el.children].filter(b=>b.matches('button[aria-pressed="true"],button[aria-selected="true"],button[aria-expanded="true"]'));
    if(chosen.length!==1){el.classList.remove('selection-visible');return;}
    const selected=chosen[0],rect={x:selected.offsetLeft,y:selected.offsetTop,w:selected.offsetWidth,h:selected.offsetHeight,r:parseFloat(getComputedStyle(selected).borderTopLeftRadius)||0};
    const stamp=JSON.stringify(rect);if(states.get(el)===stamp&&el.classList.contains('selection-visible'))return;
    const anchor=el.matches('.video-camera-choices')?(el.closest('.video-camera-panel')||el):el,old=previous.get(anchor);
    const place=r=>{for(const [key,value] of Object.entries(r))el.style.setProperty('--selection-'+key,value+'px');};
    if(!states.has(el)&&old&&!reduce.matches){place(old);el.classList.add('selection-visible');getComputedStyle(el,'::before').transform;}
    place(rect);el.classList.add('selection-visible');states.set(el,stamp);previous.set(anchor,rect);
  }
  function update(){frame=0;document.querySelectorAll(groups).forEach(selection);for(const el of observed)if(!el.isConnected){resize.unobserve(el);observed.delete(el);}}
  function schedule(){if(!frame)frame=requestAnimationFrame(update);}
  const observer=new MutationObserver(records=>{if(records.some(r=>r.target instanceof Element&&(r.target.closest(groups)||r.target.matches('.video-camera-panel,#character-options,#video-preset-options'))))schedule();});observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['aria-pressed','aria-selected','aria-expanded','open']});
  document.addEventListener('input',event=>{
    const slider=event.target;if(!slider.matches('input[type=range]'))return;
    const parent=slider.closest('.video-slider-choices');if(!parent)return;
    const p=(Number(slider.value)-Number(slider.min))/(Number(slider.max)-Number(slider.min))*100;
    const ticks=[...parent.querySelectorAll('.video-slider-scale>span')],nearest=ticks.reduce((best,t)=>Math.abs(parseFloat(t.style.left)-p)<Math.abs(parseFloat(best.style.left)-p)?t:best,ticks[0]);
    ticks.forEach(t=>t.classList.toggle('nearest-tick',t===nearest));

  });
  document.addEventListener('pointerup',schedule);window.addEventListener('resize',schedule);schedule();
  function visibility(){document.body.classList.toggle('page-asleep',document.hidden);}
  document.addEventListener('visibilitychange',visibility);visibility();
})();
