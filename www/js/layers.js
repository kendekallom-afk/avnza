// ===== Susunan layer: atas = paling atas di peta; bisa diseret =====
(function(){
const KEY='mmaps-layer-order';
let order=[];                       // id peta, paling atas dulu
try{order=JSON.parse(localStorage.getItem(KEY)||'[]').filter(x=>typeof x==='string');}catch(e){}
const persist=()=>{try{localStorage.setItem(KEY,JSON.stringify(order));}catch(e){}};
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const label=it=>(it.name||'').replace(/\.[^/.]+$/,'');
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
        const layer=activeLayers[id].layer,rank=n-i;
        try{if(typeof layer.setZIndex==='function')layer.setZIndex((isPdf(id)?300:400)+rank);}catch(e){}
    });
    [...list].reverse().forEach(id=>{
        const layer=activeLayers[id].layer;
        try{if(layer&&typeof layer.setZIndex!=='function'&&typeof layer.bringToFront==='function')layer.bringToFront();}catch(e){}
    });
}

window.updateActiveLayersUI=function(){
    const box=document.getElementById('active-layers');
    const row=(id,fixed)=>{
        const it=activeLayers[id],md=mapCollection.find(m=>m.id===id);
        const icon=getMapFileIconId(md||{type:it.type});
        return '<div class="file-item layer-row" data-id="'+esc(id)+'"'+(fixed?' data-fixed="1"':'')+'>'
            +'<div class="file-info"><svg class="icon" style="width:16px;height:16px;color:#5d839e"><use href="#'+icon+'"></use></svg>'
            +'<span class="file-name">'+esc(label(it))+'</span>'
            +(isPdf(id)?'<small class="layer-note" title="PDF selalu tampil paling atas di peta">🔝 selalu di atas</small>':'')
            +'</div></div>';
    };
    box.innerHTML=stack().map(id=>row(id,false)).join('')+(activeLayers.basemap?row('basemap',true):'');
    apply();
    updateMapActiveLayersOverlay();
};
window.updateMapActiveLayersOverlay=function(){
    const el=document.getElementById('active-layers-overlay');if(!el)return;
    el.innerHTML=stack().map(id=>'<div class="active-layer-chip" data-id="'+esc(id)+'" title="Ketuk: zoom • Seret: ubah susunan">🔍 '+esc(label(activeLayers[id]))+'</div>').join('');
    el.style.display=el.innerHTML?'flex':'none';
};
// Ketuk baris di Layers = buka peta dan zoom ke layer itu (basemap: ke layer teratas)
document.getElementById('active-layers').addEventListener('click',e=>{
    const row=e.target.closest('.layer-row');if(!row)return;
    const target=row.dataset.id==='basemap'?stack()[0]:row.dataset.id;
    goToMapView();
    if(!target)return showNotification('ℹ️ Belum ada peta di Layers.',2000);
    setTimeout(()=>{map.invalidateSize();zoomToActiveLayer(target);},250);
});
// Ketuk nama = zoom ke layer
document.getElementById('active-layers-overlay').addEventListener('click',e=>{
    const chip=e.target.closest('.active-layer-chip');if(chip)zoomToActiveLayer(chip.dataset.id);
});

// Urutan baru dari susunan DOM; layer nonaktif tetap di posisi relatifnya
function commit(container){
    const ids=[...container.querySelectorAll('[data-id]:not([data-fixed])')].map(x=>x.dataset.id);
    order=[...ids,...order.filter(id=>!ids.includes(id))];
    persist();updateActiveLayersUI();
}
// Seret dari seluruh baris. Mouse: geser >8px. Sentuh: tahan sebentar lalu geser,
// sehingga geseran cepat tetap menggulir daftar.
function pressDrag(container,rowSel,cb,instant){
    let d=null;
    const stop=()=>{if(d){clearTimeout(d.timer);d.row.classList.remove('pressing');}};
    container.addEventListener('pointerdown',e=>{
        const row=e.target.closest(rowSel);
        if(!row||!container.contains(row)||row.dataset.fixed||e.button>0||e.target.closest('button,a,input,select'))return;
        d={row,id:e.pointerId,x:e.clientX,y:e.clientY,drag:false,armed:instant||e.pointerType!=='touch'};
        if(!d.armed)d.timer=setTimeout(()=>{d.armed=true;row.classList.add('pressing');if(navigator.vibrate)navigator.vibrate(15);},280);
    });
    container.addEventListener('pointermove',e=>{
        if(!d||e.pointerId!==d.id)return;
        if(!d.drag){
            if(Math.hypot(e.clientX-d.x,e.clientY-d.y)<8)return;
            if(!d.armed){stop();d=null;return;}        // digeser sebelum ditahan = menggulir
            d.drag=true;container.setPointerCapture(d.id);cb.start(d,e);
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
    // Setelah ditahan, jari tidak boleh ikut menggulir halaman
    container.addEventListener('touchmove',e=>{if(d&&d.armed&&e.cancelable)e.preventDefault();},{passive:false});
    container.addEventListener('contextmenu',e=>{if(d)e.preventDefault();});
    // Setelah menyeret, jangan anggap itu ketukan
    container.addEventListener('click',e=>{if(Date.now()-(window._layerDragAt||0)<300){e.stopPropagation();e.preventDefault();}},true);
}
function sortable(container,rowSel,instant){
    pressDrag(container,rowSel,{
        start:d=>d.row.classList.add('dragging'),
        move:(d,e)=>{
            const others=[...container.querySelectorAll(rowSel)].filter(x=>x!==d.row&&!x.dataset.fixed);
            const next=others.find(x=>e.clientY<x.getBoundingClientRect().top+x.getBoundingClientRect().height/2);
            container.insertBefore(d.row,next||container.querySelector(rowSel+'[data-fixed]'));
        },
        end:d=>{d.row.classList.remove('dragging');commit(container);}
    },instant);
}
sortable(document.getElementById('active-layers'),'.layer-row');
sortable(document.getElementById('active-layers-overlay'),'.active-layer-chip',true);

// ----- Seret dari Map Library ke Layers -----
const baseLibrary=window.renderLibraryFileList;
window.renderLibraryFileList=function(){
    baseLibrary();
    document.querySelectorAll('#library-file-list .file-item').forEach(row=>{
        const m=(row.querySelector('.delete-btn')?.getAttribute('onclick')||'').match(/deleteMap\('([^']+)'\)/);
        if(!m)return;
        row.dataset.id=m[1];
        row.querySelector('.delete-btn').setAttribute('onclick',"confirmDeleteMap('"+m[1]+"')");   // hapus 2 langkah
    });
    applyLibraryOrder();
};
// Urutan file di Map Library (atas dulu), tersimpan di perangkat; file baru masuk paling atas
const LIB_KEY='mmaps-library-order';
let libOrder=[];
try{libOrder=JSON.parse(localStorage.getItem(LIB_KEY)||'[]').filter(x=>typeof x==='string');}catch(e){}
function applyLibraryOrder(){
    const list=document.getElementById('library-file-list');if(!list)return;
    const rows=[...list.querySelectorAll('.file-item[data-id]')],rank=r=>libOrder.indexOf(r.dataset.id);
    const fresh=rows.filter(r=>rank(r)<0),known=rows.filter(r=>rank(r)>=0).sort((a,b)=>rank(a)-rank(b));
    [...fresh,...known].forEach(r=>list.appendChild(r));
}
function commitLibraryOrder(){
    libOrder=[...document.querySelectorAll('#library-file-list .file-item[data-id]')].map(r=>r.dataset.id);
    try{localStorage.setItem(LIB_KEY,JSON.stringify(libOrder));}catch(e){}
}
// Ketuk baris = tambahkan ke Layers
document.getElementById('library-content').addEventListener('click',e=>{
    const row=e.target.closest('.file-item[data-id]');
    if(!row||e.target.closest('button'))return;
    const id=row.dataset.id;
    if(activeLayers[id])deactivateMap(id);       // klik lagi = lepas dari Layers, tanpa peringatan
    else activateMap(id);
});
async function dropFromLibrary(id,index){
    const above=stack().filter(x=>x!==id)[index];       // layer yang akan berada tepat di bawahnya
    order=order.filter(x=>x!==id);
    order.splice(above?order.indexOf(above):order.length,0,id);
    persist();
    if(activeLayers[id])updateActiveLayersUI();else await activateMap(id);
}
(function libraryDrag(){
    const library=document.getElementById('library-content'),target=document.getElementById('active-layers');
    let ghost=null,slot=null,home=null;
    const listEl=()=>document.getElementById('library-file-list');   // dibuat ulang saat render
    const place=e=>{
        const r=target.getBoundingClientRect();
        const over=e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top-12&&e.clientY<=r.bottom+12;
        target.classList.toggle('drop-target',over);
        if(!over){if(slot){slot.remove();slot=null;}return -1;}
        slot=slot||Object.assign(document.createElement('div'),{className:'drop-slot'});
        const rows=[...target.querySelectorAll('.layer-row:not([data-fixed])')];
        const next=rows.find(x=>e.clientY<x.getBoundingClientRect().top+x.getBoundingClientRect().height/2);
        target.insertBefore(slot,next||target.querySelector('[data-fixed]'));
        return [...target.children].filter(x=>(x.classList.contains('layer-row')&&!x.dataset.fixed)||x===slot).indexOf(slot);
    };
    pressDrag(library,'#library-file-list .file-item',{
        start:(d,e)=>{
            d.row.classList.add('dragging');home=d.row.nextElementSibling;
            ghost=document.createElement('div');ghost.className='drag-ghost';ghost.style.display='none';
            ghost.textContent=d.row.querySelector('.file-name')?.textContent||'';document.body.appendChild(ghost);
        },
        move:(d,e)=>{
            ghost.style.left=e.clientX+12+'px';ghost.style.top=e.clientY-16+'px';
            const over=place(e)>=0;
            ghost.style.display=over?'':'none';
            if(over)return;
            // di dalam Library: susun ulang barisnya langsung
            const list=listEl(),others=[...list.querySelectorAll('.file-item')].filter(x=>x!==d.row);
            const next=others.find(x=>e.clientY<x.getBoundingClientRect().top+x.getBoundingClientRect().height/2);
            list.insertBefore(d.row,next||null);
        },
        end:async(d,e)=>{
            d.row.classList.remove('dragging');
            const index=e.type==='pointerup'?place(e):-1;
            ghost.remove();ghost=null;if(slot){slot.remove();slot=null;}target.classList.remove('drop-target');
            if(index>=0&&d.row.dataset.id){
                listEl().insertBefore(d.row,home);             // dilepas di Layers: posisi di Library tidak berubah
                await dropFromLibrary(d.row.dataset.id,index);
            }else if(e.type==='pointerup')commitLibraryOrder();
            else listEl().insertBefore(d.row,home);
        }
    });
})();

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
window.deactivateMap=function(id){order=order.filter(x=>x!==id);persist();return baseDeactivate(id);};
updateActiveLayersUI();
})();
