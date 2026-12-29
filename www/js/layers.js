// ===== Layers View Redesign + Susunan layer (atas = paling atas di peta; bisa diseret) =====
(function(){
const KEY='mmaps-layer-order';
const SORT_KEY='mmaps-layer-sort';
const SORT_MODES=['custom','active','name_asc','newest'];
const SORT_LABELS={custom:'Urutan manual',active:'Aktif di atas',name_asc:'Nama A–Z',newest:'Terbaru'};

let order=[];                       // id peta, paling atas dulu
try{order=JSON.parse(localStorage.getItem(KEY)||'[]').filter(x=>typeof x==='string');}catch(e){}
let sortMode='custom';
try{const s=localStorage.getItem(SORT_KEY);if(SORT_MODES.includes(s))sortMode=s;}catch(e){}
let searchQuery='';

const persist=()=>{try{localStorage.setItem(KEY,JSON.stringify(order));}catch(e){}};
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const label=it=>(it?.name||'').replace(/\.[^/.]+$/,'');
const isPdf=id=>activeLayers[id]?.type==='webp_json';

// Layer aktif (tanpa basemap), paling atas dulu. Layer baru otomatis di paling atas.
function stack(){
    if(mapCollection.length)order=order.filter(id=>mapCollection.some(m=>m.id===id));
    const ids=Object.keys(activeLayers).filter(id=>id!=='basemap');
    ids.filter(id=>!order.includes(id)).forEach(id=>order.unshift(id));
    persist();
    return order.filter(id=>ids.includes(id));
}
window.getLayerStack = stack;

// Terapkan ke peta. PDF (gambar) selalu di atas KML karena panenya memang lebih tinggi.
function apply(){
    const list=stack(),n=list.length;
    list.forEach((id,i)=>{
        const layer=activeLayers[id]?.layer,rank=n-i;
        if(!layer)return;
        try{if(typeof layer.setZIndex==='function')layer.setZIndex((isPdf(id)?300:400)+rank);}catch(e){}
    });
    [...list].reverse().forEach(id=>{
        const layer=activeLayers[id]?.layer;
        try{if(layer&&typeof layer.setZIndex!=='function'&&typeof layer.bringToFront==='function')layer.bringToFront();}catch(e){}
    });
}

// ----- Helper Basemap & Metadata -----
const BM_TINTS={
    google_sat:'#d4edda',
    google_map:'#e0f2fe',
    google_hybrid:'#e9d8fd',
    google_terrain:'#fef3c7',
    osm:'#dbeafe'
};
function getActiveBasemapKey(){
    const bm=activeLayers.basemap;
    if(!bm)return null;
    if(bm.key&&BASEMAP_PROVIDERS[bm.key])return bm.key;
    return Object.keys(BASEMAP_PROVIDERS).find(k=>BASEMAP_PROVIDERS[k].name===bm.name)||null;
}
function formatBytes(bytes){
    const n=Number(bytes)||0;
    if(n<=0)return '';
    if(n<1024)return n+' B';
    if(n<1048576)return (n/1024).toFixed(0)+' KB';
    return (n/1048576).toFixed(1)+' MB';
}
function getMapSizeBytes(md){
    if(!md)return 0;
    const raw=md.fileData||md.webpData||md.tilesData;
    if(!raw)return Number(md.size)||0;
    if(typeof raw.size==='number')return raw.size;
    if(typeof raw.byteLength==='number')return raw.byteLength;
    return 0;
}
function getMapTypeLabel(md){
    const t=(md?.type||'').toLowerCase();
    if(t==='webp_json')return 'PDF';
    if(t==='kmz')return 'KMZ';
    if(t==='kml')return 'KML';
    if(t==='shp')return 'SHP';
    return t?t.toUpperCase():'MAP';
}
function syncOrderWithCollection(){
    const ids=mapCollection.map(m=>m.id);
    order=order.filter(id=>ids.includes(id));
    // Peta baru masuk paling atas
    [...mapCollection].reverse().forEach(m=>{
        if(!order.includes(m.id))order.unshift(m.id);
    });
    persist();
}
function getOrderedMaps(){
    syncOrderWithCollection();
    const byId=new Map(mapCollection.map(m=>[m.id,m]));
    let list=order.map(id=>byId.get(id)).filter(Boolean);
    if(sortMode==='active'){
        list.sort((a,b)=>(activeLayers[b.id]?1:0)-(activeLayers[a.id]?1:0));
    }else if(sortMode==='name_asc'){
        list.sort((a,b)=>label(a).localeCompare(label(b),'id',{sensitivity:'base'}));
    }else if(sortMode==='newest'){
        list.sort((a,b)=>String(b.created||'').localeCompare(String(a.created||'')));
    }
    return list;
}

// ----- ZONA A: Render Basemap Cards -----
window.renderBasemaps=function(){
    const list=document.getElementById('basemap-list');
    if(!list)return;
    const activeKey=getActiveBasemapKey();
    const keys=Object.keys(BASEMAP_PROVIDERS);
    const cards=keys.map(k=>{
        const p=BASEMAP_PROVIDERS[k];
        const isActive=activeKey===k;
        const tint=BM_TINTS[k]||(p.custom?(p.kind==='pmtiles'?'#fce7f3':'#e0e7ff'):'#e9ecef');
        const badge=p.custom?(p.kind==='pmtiles'?'PMTiles':'XYZ'):'';
        const delBtn=(p.custom&&p.desc?.id)
            ?'<button type="button" class="bm-delete-btn" data-del-bm="'+esc(p.desc.id)+'" title="Hapus basemap" aria-label="Hapus basemap">&times;</button>'
            :'';
        return '<div class="basemap-card'+(isActive?' active':'')+'" data-bm-key="'+esc(k)+'">'
            +delBtn
            +'<label class="mini-toggle" title="'+(isActive?'Matikan basemap':'Aktifkan basemap')+'">'
            +'<input type="checkbox" class="bm-toggle-input" data-bm-key="'+esc(k)+'"'+(isActive?' checked':'')+'>'
            +'<span class="slider"></span></label>'
            +'<div class="bm-thumb" style="background:'+tint+';">'
            +'<svg class="icon"><use href="#'+esc(p.icon||'icon-globe')+'"></use></svg>'
            +'</div>'
            +'<span class="bm-name">'+esc(p.name)+'</span>'
            +(badge?'<span class="bm-badge">'+badge+'</span>':'')
            +'</div>';
    }).join('');
    const addCard='<div class="basemap-card add-card" role="button" tabindex="0" onclick="openBasemapSheet()" aria-label="Tambah Basemap">'
        +'<div class="add-icon">+</div>'
        +'<span class="bm-name">Tambah<br>Basemap</span>'
        +'</div>';
    list.innerHTML=cards+addCard;
};

// ----- ZONA B: Render Operational Layers -----
window.renderOperationalLayers=function(){
    const list=document.getElementById('op-layer-list');
    const empty=document.getElementById('op-empty-state');
    const countEl=document.getElementById('op-layer-count');
    const sortBtn=document.getElementById('btn-layer-sort');
    if(!list)return;

    if(sortBtn){
        sortBtn.classList.toggle('is-sorted',sortMode!=='custom');
        sortBtn.title='Urutan: '+SORT_LABELS[sortMode];
    }

    const q=searchQuery.trim().toLowerCase();
    const allMaps=getOrderedMaps();
    const filtered=q?allMaps.filter(m=>(m.name||'').toLowerCase().includes(q)):allMaps;
    const activeCount=allMaps.filter(m=>!!activeLayers[m.id]).length;
    if(countEl)countEl.textContent=allMaps.length?(activeCount+'/'+allMaps.length+' aktif'):'';

    const dragDisabled=sortMode!=='custom'||!!q;
    list.innerHTML=filtered.map(md=>{
        const isActive=!!activeLayers[md.id];
        const icon=getMapFileIconId(md);
        const typeLabel=getMapTypeLabel(md);
        const sizeStr=formatBytes(getMapSizeBytes(md));
        const pc=md.geojson?.features?.length||0;
        const metaParts=[isActive?'Aktif':'Nonaktif',typeLabel];
        if(sizeStr)metaParts.push(sizeStr);
        if(pc>0)metaParts.push(pc+' titik');
        if(isActive&&md.type==='webp_json')metaParts.push('di atas');
        return '<div class="op-item'+(isActive?' is-active':'')+'" data-id="'+esc(md.id)+'">'
            +'<div class="drag-handle'+(dragDisabled?' is-disabled':'')+'" title="'+(dragDisabled?'Reset urutan ke manual untuk menyeret':'Seret untuk ubah urutan')+'" aria-hidden="true">⋮⋮</div>'
            +'<svg class="icon file-icon"><use href="#'+esc(icon)+'"></use></svg>'
            +'<div class="op-info" title="'+(isActive?'Ketuk untuk buka di peta':'Ketuk untuk aktifkan')+'">'
            +'<span class="op-name" title="'+esc(md.name)+'">'+esc(label(md))+'</span>'
            +'<span class="op-meta">'+esc(metaParts.join(' · '))+'</span>'
            +'</div>'
            +'<button type="button" class="op-delete-btn" data-del-id="'+esc(md.id)+'" title="Hapus layer" aria-label="Hapus layer">'
            +'<svg class="icon"><use href="#icon-trash"></use></svg></button>'
            +'<label class="toggle-switch" title="'+(isActive?'Nonaktifkan layer':'Aktifkan layer')+'">'
            +'<input type="checkbox" class="op-toggle-input" data-id="'+esc(md.id)+'"'+(isActive?' checked':'')+'>'
            +'<span class="slider"></span></label>'
            +'</div>';
    }).join('');

    if(empty){
        if(!filtered.length){
            empty.style.display='block';
            const p=empty.querySelector('p'),sm=empty.querySelector('small');
            if(!allMaps.length){
                if(p)p.textContent='Belum ada layer operasional.';
                if(sm)sm.textContent='Tap tombol + di bawah untuk impor KMZ/KML/PDF/SHP';
            }else{
                if(p)p.textContent='Layer tidak ditemukan.';
                if(sm)sm.textContent='Tidak ada nama layer yang cocok dengan "'+searchQuery.trim()+'"';
            }
        }else{
            empty.style.display='none';
        }
    }
};

window.openBasemapSheet=function(){
    if(typeof window.openBasemapDialog==='function')window.openBasemapDialog();
    else showNotification('Dialog basemap belum siap.',2000);
};
window.triggerLayerImport=function(){
    if(typeof window.uploadMaps==='function')window.uploadMaps();
};

// Sinkronisasi API lama agar app.js, kml.js, shp.js, shapes.js, backup.js, basemap.js tetap jalan
window.updateActiveLayersUI=function(){
    apply();
    updateMapActiveLayersOverlay();
    renderBasemaps();
    renderOperationalLayers();
};
window.updateMapActiveLayersOverlay=function(){
    const el=document.getElementById('active-layers-overlay');if(!el)return;
    el.innerHTML=stack().map(id=>'<div class="active-layer-chip" data-id="'+esc(id)+'" title="Ketuk: zoom • Seret: ubah susunan">🔍 '+esc(label(activeLayers[id]))+'</div>').join('');
    el.style.display=el.innerHTML?'flex':'none';
};
window.renderLibraryContent=function(){
    renderOperationalLayers();
};
window.renderLibraryFileList=function(){
    renderOperationalLayers();
};
window.renderLibraryBasemaps=function(){
    renderBasemaps();
};
window.renderKMZLibrary=function(){
    if(!document.getElementById('library-content')){
        showNotification('Folder KMZ disimpan. Gunakan tombol + untuk impor layer.',2500);
        return;
    }
};

// Lacak key basemap aktif di semua pemanggilan setBasemap (bawaan & custom)
const origSetBasemap=window.setBasemap;
window.setBasemap=function(key){
    const res=origSetBasemap?origSetBasemap.apply(this,arguments):undefined;
    if(activeLayers.basemap&&key)activeLayers.basemap.key=key;
    if(res&&typeof res.then==='function'){
        res.then(()=>{if(activeLayers.basemap&&key)activeLayers.basemap.key=key;renderBasemaps();});
    }else{
        renderBasemaps();
    }
    return res;
};

// ----- Drag & Drop Helper -----
function commit(container,rowSel){
    const ids=[...container.querySelectorAll(rowSel+'[data-id]:not([data-fixed])')].map(x=>x.dataset.id);
    order=[...ids,...order.filter(id=>!ids.includes(id))];
    persist();
    updateActiveLayersUI();
}
function pressDrag(container,rowSel,cb,instant,handleSel){
    if(!container)return;
    let d=null;
    const stop=()=>{if(d){clearTimeout(d.timer);d.row.classList.remove('pressing');}};
    container.addEventListener('pointerdown',e=>{
        const row=e.target.closest(rowSel);
        if(!row||!container.contains(row)||row.dataset.fixed||e.button>0)return;
        if(handleSel){
            const h=e.target.closest(handleSel);
            if(!h||h.classList.contains('is-disabled'))return;
        }else if(e.target.closest('button,a,input,select,label')){
            return;
        }
        const immediate=instant||!!handleSel||e.pointerType!=='touch';
        d={row,id:e.pointerId,x:e.clientX,y:e.clientY,drag:false,armed:immediate};
        if(!d.armed)d.timer=setTimeout(()=>{d.armed=true;row.classList.add('pressing');if(navigator.vibrate)navigator.vibrate(15);},280);
    });
    container.addEventListener('pointermove',e=>{
        if(!d||e.pointerId!==d.id)return;
        if(!d.drag){
            if(Math.hypot(e.clientX-d.x,e.clientY-d.y)<(handleSel?4:8))return;
            if(!d.armed){stop();d=null;return;}
            d.drag=true;
            try{container.setPointerCapture(d.id);}catch(err){}
            cb.start(d,e);
        }
        e.preventDefault();cb.move(d,e);
    });
    const end=e=>{
        if(!d||e.pointerId!==d.id)return;
        stop();const cur=d;d=null;
        if(cur.drag){window._layerDragAt=Date.now();cb.end(cur,e);}
    };
    container.addEventListener('pointerup',end);
    container.addEventListener('pointercancel',end);
    container.addEventListener('touchmove',e=>{if(d&&d.armed&&e.cancelable)e.preventDefault();},{passive:false});
    container.addEventListener('contextmenu',e=>{if(d)e.preventDefault();});
    container.addEventListener('click',e=>{if(Date.now()-(window._layerDragAt||0)<300){e.stopPropagation();e.preventDefault();}},true);
}
function sortable(container,rowSel,instant,handleSel){
    pressDrag(container,rowSel,{
        start:d=>d.row.classList.add('dragging'),
        move:(d,e)=>{
            const others=[...container.querySelectorAll(rowSel)].filter(x=>x!==d.row&&!x.dataset.fixed);
            const next=others.find(x=>e.clientY<x.getBoundingClientRect().top+x.getBoundingClientRect().height/2);
            container.insertBefore(d.row,next||container.querySelector(rowSel+'[data-fixed]'));
        },
        end:d=>{d.row.classList.remove('dragging');commit(container,rowSel);}
    },instant,handleSel);
}

// ----- Event Delegation -----
let initialized=false;
window.initLayersView=function(){
    if(!initialized){
        initialized=true;
        const overlay=document.getElementById('active-layers-overlay');
        if(overlay){
            overlay.addEventListener('click',e=>{
                const chip=e.target.closest('.active-layer-chip');
                if(chip)zoomToActiveLayer(chip.dataset.id);
            });
            sortable(overlay,'.active-layer-chip',true);
        }

        const searchInput=document.getElementById('layer-search-input');
        if(searchInput){
            searchInput.addEventListener('input',e=>{
                searchQuery=e.target.value||'';
                renderOperationalLayers();
            });
        }

        const sortBtn=document.getElementById('btn-layer-sort');
        if(sortBtn){
            sortBtn.addEventListener('click',()=>{
                const idx=(SORT_MODES.indexOf(sortMode)+1)%SORT_MODES.length;
                sortMode=SORT_MODES[idx];
                try{localStorage.setItem(SORT_KEY,sortMode);}catch(e){}
                renderOperationalLayers();
                showNotification('Urutan: '+SORT_LABELS[sortMode],1800);
            });
        }

        const bmList=document.getElementById('basemap-list');
        if(bmList){
            bmList.addEventListener('click',e=>{
                const del=e.target.closest('.bm-delete-btn');
                if(del){
                    e.stopPropagation();
                    if(typeof window.deleteCustomBasemap==='function')window.deleteCustomBasemap(del.dataset.delBm);
                    return;
                }
                if(e.target.closest('.mini-toggle')||e.target.closest('.add-card'))return;
                const card=e.target.closest('.basemap-card[data-bm-key]');
                if(!card)return;
                const key=card.dataset.bmKey;
                if(getActiveBasemapKey()===key){
                    goToMapView();
                }else{
                    setBasemap(key);
                }
            });
            bmList.addEventListener('change',e=>{
                const input=e.target.closest('.bm-toggle-input');
                if(!input)return;
                const key=input.dataset.bmKey;
                if(input.checked){
                    setBasemap(key);
                }else if(getActiveBasemapKey()===key&&activeLayers.basemap){
                    map.removeLayer(activeLayers.basemap.layer);
                    delete activeLayers.basemap;
                    if(typeof saveConfig==='function')saveConfig('basemapKey',null).catch(()=>{});
                    updateActiveLayersUI();
                    showNotification('Basemap dimatikan',1800);
                }
            });
        }

        const opList=document.getElementById('op-layer-list');
        if(opList){
            opList.addEventListener('change',e=>{
                const input=e.target.closest('.op-toggle-input');
                if(!input)return;
                const id=input.dataset.id;
                if(input.checked)activateMap(id);
                else deactivateMap(id);
            });
            opList.addEventListener('click',e=>{
                const del=e.target.closest('.op-delete-btn');
                if(del){
                    e.stopPropagation();
                    confirmDeleteMap(del.dataset.delId);
                    return;
                }
                const info=e.target.closest('.op-info');
                if(!info)return;
                const row=info.closest('.op-item[data-id]');
                if(!row)return;
                const id=row.dataset.id;
                if(activeLayers[id]){
                    goToMapView();
                    setTimeout(()=>{if(map)map.invalidateSize();zoomToActiveLayer(id);},250);
                }else{
                    activateMap(id);
                }
            });
            sortable(opList,'.op-item',false,'.drag-handle');
        }
    }
    renderBasemaps();
    renderOperationalLayers();
};

// Nonaktif/hapus: urutan dilepas, layer yang ditambah lagi kembali ke paling atas
// ----- Hapus peta: konfirmasi dua langkah, dengan pilihan backup -----
const backupDlg=document.createElement('div');
backupDlg.className='modal-overlay';backupDlg.style.zIndex=3300;
backupDlg.innerHTML='<div class="modal-content shape-form"><div class="modal-header"><span>Hapus peta</span></div>'+
'<small id="bk-text"></small>'+
'<label class="bk-row"><input type="radio" name="bk-choice" value="backup" checked><span>Backup lalu hapus</span></label>'+
'<label class="bk-row"><input type="radio" name="bk-choice" value="nobackup"><span>Hapus tanpa backup</span></label>'+
'<div class="sh-buttons"><button class="action-btn" id="bk-cancel">Batal</button><button class="remove-btn" id="bk-ok">Hapus</button></div></div>';
document.body.appendChild(backupDlg);
document.head.appendChild(Object.assign(document.createElement('style'),{textContent:'.bk-row{display:flex!important;flex-direction:row!important;align-items:center;gap:10px;padding:6px 2px}.bk-row input{margin:0}'}));
function askBackup(name){
    backupDlg.querySelector('#bk-text').textContent='Peta "'+name+'" akan dihapus bersama seluruh datanya. Pilih cara menghapus:';
    backupDlg.querySelector('input[value=backup]').checked=true;                 // standar: backup dulu
    backupDlg.classList.add('active');
    return new Promise(resolve=>{
        const done=v=>{backupDlg.classList.remove('active');resolve(v);};
        backupDlg.querySelector('#bk-ok').onclick=()=>done(backupDlg.querySelector('input[name=bk-choice]:checked').value);
        backupDlg.querySelector('#bk-cancel').onclick=()=>done('cancel');
    });
}
const hasFeatures=md=>((md.geojson&&md.geojson.features&&md.geojson.features.length)||0)+((md.shapes&&md.shapes.length)||0)>0;
window.confirmDeleteMap=async function(id){
    const md=mapCollection.find(m=>m.id===id);if(!md)return;
    const withData=hasFeatures(md);
    // Peta tanpa features: cukup satu pertanyaan, tanpa tawaran backup
    if(!confirm(withData
        ?'Yakin akan menghapus peta "'+md.name+'" beserta SELURUH datanya (titik, garis, poligon, jejak, dan foto)?\n\nTindakan ini tidak bisa dibatalkan.'
        :'Hapus peta "'+md.name+'"?\n\nTindakan ini tidak bisa dibatalkan.'))return;
    if(withData){
        const choice=await askBackup(md.name);
        if(choice==='cancel')return showNotification('Penghapusan dibatalkan',2500);
        if(choice==='backup'){
            const ok=window.exportBackup?await exportBackup(md):false;
            if(!ok)return alert('Backup gagal, jadi peta tidak dihapus.');
        }
    }
    const ask=window.confirm;window.confirm=()=>true;        // pertanyaan sudah dijawab di atas
    try{await deleteMap(id);}finally{window.confirm=ask;}
};

const baseDeactivate=window.deactivateMap;
window.deactivateMap=function(id){return baseDeactivate(id);};
initLayersView();
updateActiveLayersUI();
})();
