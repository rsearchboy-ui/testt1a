const $=id=>document.getElementById(id);
let stopQueue=false,activeController=null;
const REQUEST_TIMEOUT_MS=285000; // Leave a small margin before Vercel's 300s function ceiling.
function tab(name){
  document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('active',x.dataset.tab===name));
  document.querySelectorAll('.tab-panel').forEach(x=>x.classList.toggle('active',x.id===name));
}
document.querySelectorAll('.tab').forEach(x=>x.addEventListener('click',()=>tab(x.dataset.tab)));
async function health(){
  try{
    let r=await fetch('/api/health'),j=await r.json();
    $('health').textContent=r.ok?`API online · yt-dlp ${j.yt_dlp}`:'API error';
    $('diagResult').textContent=JSON.stringify(j,null,2);
  }catch(e){$('health').textContent='API unavailable';$('diagResult').textContent=e.message;}
}
function urls(v){return [...new Set(v.split(/\r?\n/).map(x=>x.trim()).filter(Boolean))];}
function row(i,url){
  let el=document.createElement('div');el.className='item';
  el.innerHTML=`<span class="num">${i+1}</span><div><b></b><small></small></div><span class="status">Waiting</span>`;
  el.querySelector('b').textContent=url;return el;
}
function setStatus(el,label,kind,detail=''){
  const s=el.querySelector('.status');s.textContent=label;s.className='status'+(kind?' '+kind:'');
  el.querySelector('small').textContent=detail;
}
function triggerLocalDownload(blob,filename,index){
  const objectUrl=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=objectUrl;a.download=filename||`video-${index}.bin`;
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(objectUrl),60000);
}
async function downloadOne(url,index){
  // Exactly one URL is sent to one Vercel Function invocation.
  const controller=new AbortController();activeController=controller;
  const timer=setTimeout(()=>controller.abort('request-time-limit'),REQUEST_TIMEOUT_MS);
  try{
    const response=await fetch('/api/download?url='+encodeURIComponent(url),{signal:controller.signal});
    if(!response.ok){
      let payload=await response.json().catch(()=>({detail:`HTTP ${response.status}`}));
      const message=payload.detail||payload.error||`HTTP ${response.status}`;
      if(response.status===504||response.status===408)throw Object.assign(new Error(message),{timedOut:true});
      throw new Error(message);
    }
    const blob=await response.blob();
    if(!blob.size)throw new Error('Empty file response');
    if(blob.size>4*1024*1024)throw new Error('Response exceeded the 4 MB Vercel Hobby safety limit.');
    const cd=response.headers.get('content-disposition')||'';
    const match=cd.match(/filename="?([^";]+)"?/i);
    triggerLocalDownload(blob,match?match[1]:`video-${index}.bin`,index);
    return {ok:true,bytes:blob.size};
  }catch(e){
    if(e.name==='AbortError'||controller.signal.aborted){
      throw Object.assign(new Error('Timed out after 285 seconds. The next URL will still be attempted.'),{timedOut:true});
    }
    throw e;
  }finally{clearTimeout(timer);if(activeController===controller)activeController=null;}
}
$('start').onclick=async()=>{
  const list=urls($('urls').value);
  if(!list.length)return;
  if(list.length>100){alert('Please split batches into 100 URLs or fewer.');return;}
  stopQueue=false;$('start').disabled=true;$('stop').disabled=false;
  $('queue').innerHTML='';
  const rows=list.map((u,i)=>{const e=row(i,u);$('queue').append(e);return e;});
  let processed=0,success=0,failed=0,timedOut=0;
  for(let i=0;i<list.length;i++){
    if(stopQueue)break;
    const el=rows[i];
    setStatus(el,'Sending request','');
    $('queueState').textContent=`URL ${i+1} of ${list.length} · separate server request`;
    try{
      const result=await downloadOne(list[i],i+1);
      success++;setStatus(el,'Downloaded','done',`${(result.bytes/1048576).toFixed(2)} MB · browser download started`);
    }catch(e){
      failed++;
      if(e.timedOut){timedOut++;setStatus(el,'Timed out','error',e.message);}
      else setStatus(el,'Failed','error',e.message);
    }
    processed++;
    $('progress').style.width=(processed/list.length*100)+'%';
    $('queueCount').textContent=`${processed} / ${list.length} processed · ${success} downloaded · ${failed} failed`;
    // The next invocation begins only after the previous response has ended or failed.
  }
  $('queueState').textContent=stopQueue?'Stopped by user':`Queue finished · ${success} downloaded · ${timedOut} timed out · ${failed-timedOut} other failures`;
  $('start').disabled=false;$('stop').disabled=true;activeController=null;
};
$('stop').onclick=()=>{
  stopQueue=true;
  if(activeController)activeController.abort();
  $('queueState').textContent='Stopping current request; no further URLs will start.';
};
$('clear').onclick=()=>{
  if(activeController)activeController.abort();
  stopQueue=true;$('urls').value='';
  $('queue').innerHTML='<div class="empty">Your download queue will appear here.</div>';
  $('queueCount').textContent='0 URLs';$('queueState').textContent='Ready';$('progress').style.width='0';
};
$('runDiag').onclick=async()=>{
  try{
    const r=await fetch('/api/health'),j=await r.json();
    $('diagResult').textContent=JSON.stringify({http_status:r.status,...j,notes:[
      'Each URL is sent in its own function request; the browser waits for that request before starting the next.',
      'The browser aborts an item after 285 seconds and continues to the next URL.',
      'Vercel Hobby function maximum is configured for 300 seconds when Fluid Compute is enabled.',
      'Vercel function request/response payload ceiling is 4.5 MB; this build caps media at 4 MB.',
      'TikTok server-side downloads remain disabled. The V10 Chrome extension collects only visible video-card links from pages the user opens.',
      'Temporary output is deleted after the response finishes.'
    ]},null,2);
  }catch(e){$('diagResult').textContent=e.message;}
};
health();

// Visible TikTok link collector dashboard. It imports only records supplied by the companion extension.
let collectorItems=[];
const safeText=v=>String(v??'');
function renderCollector(){
  $('collectorCount').textContent=`${collectorItems.length} collected links`;
  $('collectorUrls').value=collectorItems.map(x=>x.url).join('\n');
  const host=$('collectorRows');host.replaceChildren();
  if(!collectorItems.length){host.innerHTML='<div class="empty">No collected links yet.</div>';return;}
  collectorItems.forEach((item,i)=>{const el=document.createElement('div');el.className='item';const n=document.createElement('span');n.className='num';n.textContent=i+1;const body=document.createElement('div');const a=document.createElement('a');a.href=item.url;a.target='_blank';a.rel='noopener';a.textContent=item.url;a.style.color='var(--blue)';const small=document.createElement('small');small.textContent=`Views: ${item.views==null?'not visible':Number(item.views).toLocaleString()} · ${item.sourcePage?'source page recorded':'manual import'}`;body.append(a,small);el.append(n,body);host.append(el);});
}
$('importCollector').onclick=()=>$('collectorFile').click();
$('collectorFile').onchange=async e=>{const f=e.target.files?.[0];if(!f)return;try{const data=JSON.parse(await f.text());if(!Array.isArray(data))throw new Error('Expected a JSON array exported by the extension.');const map=new Map(collectorItems.map(x=>[x.url,x]));for(const x of data){if(typeof x.url==='string'&&/^https:\/\/(www\.)?tiktok\.com\/@[^/]+\/video\/\d+/.test(x.url))map.set(x.url,{url:x.url,views:Number.isFinite(Number(x.views))?Number(x.views):null,seenAt:x.seenAt||Date.now(),sourcePage:x.sourcePage||''});}collectorItems=[...map.values()];$('collectorStatus').textContent=`Imported ${data.length} records`;renderCollector();}catch(err){$('collectorStatus').textContent=err.message;}e.target.value='';};
$('sortPopular').onclick=()=>{collectorItems.sort((a,b)=>(b.views??-1)-(a.views??-1));$('collectorStatus').textContent='Sorted by visible view counts';renderCollector();};
$('sortRecent').onclick=()=>{collectorItems.sort((a,b)=>(b.seenAt||0)-(a.seenAt||0));$('collectorStatus').textContent='Sorted by collection time';renderCollector();};
$('collectorUrls').onchange=()=>{const urls=urlsFromText($('collectorUrls').value);collectorItems=urls.map(url=>({url,views:null,seenAt:Date.now()}));renderCollector();};
function urlsFromText(v){return [...new Set(v.split(/\r?\n/).map(x=>x.trim()).filter(x=>/^https:\/\/(www\.)?tiktok\.com\/@[^/]+\/video\/\d+/i.test(x)))];}
$('copyCollector').onclick=async()=>{await navigator.clipboard.writeText(collectorItems.map(x=>x.url).join('\n'));$('collectorStatus').textContent=`Copied ${collectorItems.length} URLs`;};
$('dedupeCollector').onclick=()=>{collectorItems=[...new Map(collectorItems.map(x=>[x.url,x])).values()];$('collectorStatus').textContent='Duplicates removed';renderCollector();};
$('clearCollector').onclick=()=>{collectorItems=[];$('collectorStatus').textContent='Cleared';renderCollector();};
$('exportCollector').onclick=()=>{const rows=[['url','views','seen_at','source_page'],...collectorItems.map(x=>[x.url,x.views??'',x.seenAt?new Date(x.seenAt).toISOString():'',x.sourcePage||''])];const csv=rows.map(r=>r.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(',')).join('\r\n');const a=document.createElement('a'),u=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.href=u;a.download='tiktok-visible-video-links.csv';a.click();URL.revokeObjectURL(u);};
renderCollector();
