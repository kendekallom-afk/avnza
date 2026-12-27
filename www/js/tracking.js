// ===== Rekaman jejak GPS: tahan banting (simpan otomatis, pulih, wake lock, segmen) =====
(function(){
const MAX_ACCURACY_M=25;          // titik dengan galat lebih besar ditolak
const MIN_INTERVAL_MS=4000, MIN_DISTANCE_M=8;

// ----- Penyimpanan sementara di IndexedDB (terpisah dari data peta) -----
let dbPromise=null,queue=Promise.resolve();
const db=()=>dbPromise||(dbPromise=new Promise((resolve,reject)=>{
    const r=indexedDB.open('mmaps-track',1);
    r.onupgradeneeded=()=>{r.result.createObjectStore('meta');r.result.createObjectStore('pts',{autoIncrement:true});};
    r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
}));
const run=(store,mode,fn)=>db().then(d=>new Promise((resolve,reject)=>{
    const t=d.transaction(store,mode),req=fn(t.objectStore(store));
    t.oncomplete=()=>resolve(req&&req.result);t.onerror=t.onabort=()=>reject(t.error);
}));
const later=fn=>{queue=queue.then(fn).catch(e=>console.warn('[Track] simpan gagal',e));return queue;};
const saveMeta=extra=>later(()=>run('meta','readwrite',s=>s.put(Object.assign({startedAt:trackStartedAt,pausedAccum:trackPausedAccum},extra),'cur')));
const savePoint=p=>later(()=>run('pts','readwrite',s=>s.add(p)));
const clearAll=()=>later(async()=>{await run('meta','readwrite',s=>s.clear());await run('pts','readwrite',s=>s.clear());});
const loadAll=async()=>{await queue;return{meta:await run('meta','readonly',s=>s.get('cur')),pts:await run('pts','readonly',s=>s.getAll())};};

// ----- Titik & segmen -----
let segment=0,gap=false;
const dist=(a,b)=>L.latLng(a.lat,a.lng).distanceTo(L.latLng(b.lat,b.lng));
const fmt=m=>typeof formatDist==='function'?formatDist(m):Math.round(m)+' m';
function length(points){
    let total=0;
    points.forEach((p,i)=>{if(i&&points[i-1].seg===p.seg)total+=dist(points[i-1],p);});
    return total;
}
// Titik baru dari GPS utama (tidak ada watchPosition kedua)
window.onGpsFix=pos=>{if(trackRecording&&!trackPaused)acceptTrackPoint(pos.coords.latitude,pos.coords.longitude,pos.coords.accuracy,pos.timestamp||Date.now());};
window.startTrackWatch=()=>{if(typeof initGPSWatcher==='function')initGPSWatcher();};
window.stopTrackWatch=()=>{};
window.acceptTrackPoint=function(lat,lng,acc,t){
    const now=t||Date.now();
    if(acc==null||acc>MAX_ACCURACY_M)return false;     // titik pertama pun harus akurat
    if(trackLastAccept&&now-trackLastAccept<MIN_INTERVAL_MS)return false;
    const last=trackPoints[trackPoints.length-1];
    if(last&&!gap){
        const d=dist(last,{lat,lng});
        if(d<MIN_DISTANCE_M)return false;
        trackDistM+=d;
    }
    if(gap){segment++;gap=false;}                      // setelah jeda/pemulihan: garis baru
    const p={lat,lng,t:now,acc,seg:segment};
    trackPoints.push(p);trackLastAccept=now;
    savePoint(p);
    if(!document.hidden){ensureTrackPolyline();redrawTrackLine();updateTrackUI();}
    return true;
};
window.ensureTrackPolyline=function(){
    if(trackPolyline||!map)return;
    trackPolyline=L.polyline([],{color:'#ef4444',weight:4,opacity:0.9,lineJoin:'round',lineCap:'round',interactive:false,pane:featuresPane()}).addTo(map);
};
window.redrawTrackLine=function(){
    if(!trackPolyline)return;
    const lines=[];
    trackPoints.forEach(p=>{(lines[p.seg]=lines[p.seg]||[]).push([p.lat,p.lng]);});
    trackPolyline.setLatLngs(lines.filter(Boolean));
};

// ----- Layar tetap menyala selama merekam -----
let wake=null;
async function keepAwake(){
    if(!trackRecording||document.hidden||wake)return;
    if(!('wakeLock' in navigator)){showNotification('⚠️ Perangkat tidak bisa menahan layar menyala, jaga layar tetap hidup',5000);return;}
    try{wake=await navigator.wakeLock.request('screen');wake.addEventListener('release',()=>{wake=null;});}
    catch(e){console.warn('[Track] wake lock',e);}
}
const letGo=()=>{if(wake){wake.release().catch(()=>{});wake=null;}};
document.addEventListener('visibilitychange',()=>{if(!document.hidden)keepAwake();});

// ----- Mulai, jeda, berhenti -----
const baseStart=window.startTrackRecording;
window.startTrackRecording=function(){
    if(trackRecording)return;
    segment=0;gap=false;
    baseStart();
    clearAll().then(()=>saveMeta({state:'recording'}));
    keepAwake();
};
window.onTrackMainButton=async function(){
    if(trackRecording)return stopTrackRecording();
    await checkPending();
    if((await loadAll()).meta){showNotification('⚠️ Selesaikan jejak sebelumnya dulu',4000);return;}
    startTrackRecording();
};
const basePause=window.pauseResumeTrack;
window.pauseResumeTrack=function(){
    if(!trackRecording)return;
    const resuming=trackPaused;
    basePause();
    if(resuming)gap=true;                              // tidak menyambung garis lurus melewati jeda
    saveMeta({state:trackPaused?'paused':'recording'});
};
window.stopTrackRecording=async function(){
    if(!trackRecording)return;
    trackRecording=false;trackPaused=false;
    letGo();stopTrackUiTimer();
    const box=document.getElementById('track-box');if(box)box.style.display='none';
    const menu=document.getElementById('menu-record-track');if(menu)menu.textContent='Record GPS Tracks';
    const duration=trackElapsedMs(),count=trackPoints.length;
    if(trackPolyline&&map){map.removeLayer(trackPolyline);trackPolyline=null;}
    trackPoints=[];trackDistM=0;
    if(count<2){await clearAll();showNotification('⚠️ Jejak terlalu pendek, tidak disimpan');return;}
    await saveMeta({state:'finished',duration});
    await checkPending();
};

// ----- Simpan / pulihkan jejak yang belum tersimpan -----
let busy=false,needMap=false;
async function checkPending(){
    if(busy||trackRecording)return;
    busy=true;
    try{
        const {meta,pts}=await loadAll();
        if(!meta)return;
        if(pts.length<2){await clearAll();return;}
        const interrupted=meta.state!=='finished';
        const total=length(pts),duration=meta.duration||(pts[pts.length-1].t-pts[0].t);
        const md=getActiveMap();
        if(!md){
            needMap=true;                              // coba lagi begitu ada peta aktif
            showNotification('⚠️ Ada jejak GPS belum tersimpan ('+pts.length+' titik). Aktifkan peta, lalu buka Record GPS Tracks.',7000);
            return;
        }
        const info=(interrupted?'Rekaman sebelumnya terhenti sebelum selesai.\n':'')+'Jarak: '+fmt(total)+'\nWaktu: '+trackFormatDur(duration)+'\nTitik: '+pts.length;
        for(;;){
            const name=prompt('Simpan jejak GPS ke "'+md.name+'"?\n'+info+'\n\nNama jejak:','Track '+new Date(pts[0].t).toLocaleString('id-ID',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}));
            if(name!==null){await saveTrack(md,pts,name.trim(),duration);return;}
            if(confirm('Buang jejak ini selamanya?\n(OK = buang, Batal = simpan nanti)')){await clearAll();showNotification('Jejak dibuang');return;}
            showNotification('Jejak tetap tersimpan sementara. Buka Record GPS Tracks untuk menyimpannya.',5000);
            return;
        }
    }catch(e){console.warn('[Track] pemulihan gagal',e);}
    finally{busy=false;}
}
async function saveTrack(md,pts,name,duration){
    const parts=[];
    pts.forEach(p=>{(parts[p.seg||0]=parts[p.seg||0]||[]).push(p);});
    const lines=parts.filter(l=>l&&l.length>=2);
    if(!lines.length){await clearAll();showNotification('⚠️ Jejak terlalu pendek, tidak disimpan');return;}
    md.shapes=md.shapes||[];
    lines.forEach((l,i)=>md.shapes.push({
        type:'line',
        name:(name||'Track')+(lines.length>1?' ('+(i+1)+'/'+lines.length+')':''),
        note:'GPS track · '+fmt(length(l))+' · '+l.length+' titik',
        created:new Date(l[0].t).toISOString(),
        coords:l.map(p=>[p.lng,p.lat]),
        times:l.map(p=>new Date(p.t).toISOString()),   // untuk GPX
        style:{color:'#ef4444',weight:4,opacity:0.9,fillColor:'#ef4444',fillOpacity:0}
    }));
    try{
        await saveMapToDB(md);
        await clearAll();                              // dihapus hanya setelah peta berhasil menyimpan
        refreshActivePointsLayer();renderPointsView();
        showNotification('✅ Jejak disimpan: '+name+(lines.length>1?' ('+lines.length+' bagian)':''));
    }catch(e){alert('Gagal menyimpan jejak: '+e.message+'\nData jejak masih tersimpan sementara.');}
}
const baseToggle=window.toggleTrackRecording;
window.toggleTrackRecording=function(){baseToggle();if(!trackRecording)checkPending();};
const baseLayersUi=window.updateActiveLayersUI;
window.updateActiveLayersUI=function(){baseLayersUi();if(needMap&&getActiveMap()){needMap=false;setTimeout(checkPending,300);}};
// Cek saat aplikasi dibuka (setelah peta termuat)
setTimeout(checkPending,4000);
})();
