/* ReCaVSR installation belongs to the selected ComfyUI, never the browser. */
(()=>{
 let status=null,refreshing=false,starting=false,attempted=false,lastError='';
 const active=new Set(['queued','downloading','verifying']);
 const by=id=>document.getElementById(id);
 const jobs=()=>status?.models||[];
 const busy=()=>starting||status?.job?.status==='installing'||jobs().some(m=>active.has(m.job?.status));
 function progress(){const rows=jobs(),total=rows.reduce((n,m)=>n+m.size,0);return rows.some(m=>active.has(m.job?.status))?rows.reduce((n,m)=>n+(m.installed?m.size:m.job?.received||0),0)/(total||1):0;}
 function message(){
  if(!status)return 'Checking ReCaVSR…';
  if(status.ready)return 'Ready';
  if(lastError)return lastError;
  if(status.install_error)return status.install_error;
  if(status.job?.status==='failed')return status.job.message;
  if(status.job?.status==='installing'||starting)return status.job.message||'Preparing ReCaVSR…';
  const failed=jobs().find(m=>m.job?.status==='failed');if(failed)return failed.job.error;
  if(jobs().some(m=>active.has(m.job?.status)))return 'Downloading ReCaVSR · '+Math.floor(progress()*100)+'%';
  if(status.node_installed&&!status.node_loaded)return 'Restart ComfyUI to load the installed ReCaVSR nodes, then refresh.';
  if(jobs().every(m=>m.installed)&&status.node_loaded&&!status.supported)return 'ReCaVSR INT8 requires a compatible NVIDIA GPU.';
  return 'ReCaVSR INT8 · 6.50 GB including FlashDecoder';
 }
 function paint(){
  const button=by('recavsr-install');if(!button)return;
  button.disabled=busy()||Boolean(status?.install_error)||Boolean(status?.ready);
  button.innerHTML=(DirectorIcons.download||'')+'<span>'+(status?.ready?'Installed':busy()?'Installing…':status?.job?.status==='failed'||jobs().some(m=>m.job?.status==='failed')?'Retry setup':'Install / download · 6.50 GB')+'</span>';
  by('recavsr-status').textContent=message();const bar=by('recavsr-progress');bar.hidden=!progress();bar.value=progress();
 }
 async function refresh(){
  if(refreshing)return;refreshing=true;
  try{status=await api('/engine/recavsr');if(status.ready)lastError='';paint();document.dispatchEvent(new Event('upscale-setup-update'));}
  catch(error){if(by('recavsr-status'))by('recavsr-status').textContent=error.message;}
  finally{refreshing=false;}
 }
 async function ensure(retry=false){
  if(!status)await refresh();
  if(starting||status?.ready||busy()||(!retry&&attempted)||status?.install_error)return;
  if(status?.node_installed&&!status.node_loaded&&jobs().length&&jobs().every(m=>m.installed))return;
  attempted=true;starting=true;lastError='';paint();document.dispatchEvent(new Event('upscale-setup-update'));
  try{await api('/engine/recavsr/install','POST',{});await refresh();}
  catch(error){lastError=error.message;status={...(status||{}),job:{status:'failed',message:error.message}};}
  finally{starting=false;paint();document.dispatchEvent(new Event('upscale-setup-update'));}
 }
 document.addEventListener('DOMContentLoaded',()=>{
  const section=document.createElement('section');section.className='upscale-settings';
  section.innerHTML='<h3>Upscale</h3><p class="control-help">ReCaVSR · INT8 ConvRot + FlashDecoder</p><div class="model-download-actions"><button id="recavsr-install" type="button" class="model-download-button">Install / download ReCaVSR</button><button id="recavsr-refresh" type="button" class="subtle">Refresh</button></div><progress id="recavsr-progress" max="1" hidden></progress><p id="recavsr-status" class="control-help" role="status"></p><a href="https://github.com/PedroMarinhoDev/ComfyUI-ReCaVSR" target="_blank" rel="noopener noreferrer" class="model-download-source">ReCaVSR source ↗</a>';
  by('video-model-settings').append(section);by('recavsr-install').onclick=()=>safe(()=>ensure(true));by('recavsr-refresh').onclick=refresh;
  by('settings-video').addEventListener('click',refresh);by('engine-settings').addEventListener('click',()=>{if(window.DirectorVideo?.active)refresh();});
  setInterval(()=>{if(busy()||document.querySelector('.upscale-dialog')?.open||by('models-dialog')?.open&&!by('video-model-settings').hidden)refresh();},2500);
 });
 window.DirectorUpscaleSetup={get status(){return status;},refresh,ensure,busy,message,progress};
})();
