// ===== Garis & poligon hasil ukur, disimpan sebagai catatan peta (md.shapes) =====
(function(){
let last={color:'#7c3aed',weight:3,opacity:1,fillColor:'#a78bfa',fillOpacity:0.25};
try{Object.assign(last,JSON.parse(localStorage.getItem('mmaps-shape-style')||'{}'));}catch(e){}
const latlngs=s=>s.coords.map(c=>({lat:c[1],lng:c[0]}));
function measures(s){
    const p=latlngs(s),closed=s.type==='polygon';
    let len=0;
    for(let i=1;i<p.length;i++)len+=map.distance(p[i-1],p[i]);
    if(closed)len+=map.distance(p[p.length-1],p[0]);
    return{len,area:closed?calcArea(p):0};
}
const summary=s=>{const m=measures(s);return s.type==='polygon'?'Luas '+formatArea(m.area)+' • Keliling '+formatDist(m.len):'Panjang '+formatDist(m.len);};
const redraw=()=>{refreshActivePointsLayer();renderPointsView();};

const modal=document.createElement('div');
modal.className='modal-overlay';modal.style.zIndex=3150;
modal.innerHTML='<div class="modal-content shape-form"><div class="modal-header"><span>Garis / Poligon</span></div><small id="sh-info"></small>'+
'<label>Nama<input id="sh-name"></label><label>Catatan<textarea id="sh-note" rows="2"></textarea></label>'+
'<label>Jenis<select id="sh-type"><option value="line">Garis</option><option value="polygon">Poligon</option></select></label>'+
'<label>Warna garis<input type="color" id="sh-color"></label><label>Tebal garis<input type="range" id="sh-weight" min="1" max="12"></label>'+
'<label>Opasitas garis<input type="range" id="sh-opacity" min="0" max="1" step="0.05"></label>'+
'<div class="sh-fill"><label>Warna isian<input type="color" id="sh-fillColor"></label><label>Opasitas isian (0 = transparan)<input type="range" id="sh-fillOpacity" min="0" max="1" step="0.05"></label></div>'+
'<button class="action-btn" id="sh-edit" style="width:100%">✏️ Edit bentuk (geser, tambah, hapus titik)</button>'+
'<div class="sh-buttons"><button class="remove-btn" id="sh-del">Hapus</button><button class="action-btn" id="sh-cancel">Batal</button><button class="add-btn" id="sh-save">Simpan</button></div></div>';
document.body.appendChild(modal);
const $=id=>modal.querySelector('#sh-'+id);
let editing=null,editState=null,editingShape=null;
// Pane di atas peta PDF (z 450) dan di wadah yang sama dengan overlayPane, supaya ikut berputar bersama peta
window.featuresPane=function(){
    if(!map.getPane('featuresPane')){
        const pane=map.createPane('featuresPane',map.getPane('overlayPane').parentNode);
        pane.style.zIndex=450;
    }
    return 'featuresPane';
};
const syncFill=()=>{modal.querySelector('.sh-fill').style.display=$('type').value==='polygon'?'':'none';$('info').textContent=summary(Object.assign({},editing.shape,{type:$('type').value}));};
function openShape(md,shape,isNew){
    if(!isNew&&typeof previewNotebookId!=='undefined'&&previewNotebookId!==null)return showNotification('Mode Read-Only');
    if(editState)return showNotification('ℹ️ Selesaikan edit bentuk dulu',2500);
    editing={md,shape,isNew};
    $('name').value=shape.name;$('note').value=shape.note;$('type').value=shape.type;
    Object.keys(last).forEach(k=>$(k).value=shape.style[k]);
    $('type').options[1].disabled=shape.coords.length<3;
    $('del').style.display=isNew?'none':'';$('edit').style.display=isNew?'none':'';
    syncFill();map.closePopup();modal.classList.add('active');
}
const close=()=>{modal.classList.remove('active');editing=null;};
$('type').onchange=syncFill;$('cancel').onclick=close;
async function commitForm(){
    const {md,shape,isNew}=editing;
    const style={color:$('color').value,weight:+$('weight').value,opacity:+$('opacity').value,fillColor:$('fillColor').value,fillOpacity:+$('fillOpacity').value};
    const next=Object.assign({},shape,{name:$('name').value.trim()||shape.name,note:$('note').value,type:$('type').value,style});
    const list=md.shapes=md.shapes||[];
    if(isNew)list.push(next);else list[list.indexOf(shape)]=next;
    try{await saveMapToDB(md);}catch(e){alert('Gagal menyimpan: '+e.message);return null;}
    last=style;try{localStorage.setItem('mmaps-shape-style',JSON.stringify(style));}catch(e){}
    return next;
}
$('save').onclick=async()=>{
    const {md,isNew}=editing,next=await commitForm();if(!next)return;
    if(isNew)closeMeasure();
    close();redraw();showNotification('✅ '+next.name+' tersimpan di '+md.name);
};
$('edit').onclick=async()=>{
    const {md}=editing,next=await commitForm();if(!next)return;
    close();redraw();startEdit(md,next);
};
$('del').onclick=async()=>{
    const {md,shape}=editing;
    if(!confirm('Hapus "'+shape.name+'"?'))return;
    md.shapes.splice(md.shapes.indexOf(shape),1);await saveMapToDB(md);close();redraw();
};

// ===== Edit bentuk: geser, tambah, dan hapus titik =====
document.head.appendChild(Object.assign(document.createElement('style'),{textContent:`
.shape-handle{background:none;border:none}
.shape-handle .vx{width:18px;height:18px;margin:6px;box-sizing:border-box;border-radius:50%;background:#fff;border:4px solid #7c3aed;box-shadow:0 1px 4px rgba(0,0,0,.6);cursor:grab}
.shape-handle .mx{width:12px;height:12px;margin:9px;box-sizing:border-box;border-radius:50%;background:rgba(255,255,255,.75);border:2px solid #444}
.shape-edit-bar{
  display:none;
  position:fixed;
  left:8px;
  right:8px;
  bottom:calc(13px + env(safe-area-inset-bottom, 0px));
  z-index:1300;
  background:rgba(0,0,0,.88);
  color:#fff;
  border-radius:10px;
  padding:8px 10px;
  font-size:13px;
  box-shadow:0 4px 16px rgba(0,0,0,.4);
}
.shape-edit-bar.active{display:block}
.shape-edit-bar small{display:block;opacity:.65;margin-top:2px}
.shape-edit-bar .se-btns{display:flex;gap:8px;margin-top:8px}
.shape-edit-bar button{flex:1;padding:9px 4px;border:none;border-radius:6px;background:rgba(255,255,255,.18);color:#fff;font-size:13px}
.shape-edit-bar button.main{background:#22c55e;font-weight:600}
`}));
const bar=document.createElement('div');bar.className='shape-edit-bar';
bar.innerHTML='<div class="se-info"></div><small>Seret titik besar • ketuk titik kecil untuk menambah • ketuk titik besar untuk menghapus</small><div class="se-btns"><button id="se-undo">↩ Urungkan</button><button id="se-cancel">Batal</button><button id="se-done" class="main">Selesai</button></div>';
document.body.appendChild(bar);
const ll=c=>L.latLng(c[1],c[0]);
function refreshBar(){
    const s=Object.assign({},editState.shape,{coords:editState.coords});
    bar.querySelector('.se-info').textContent=editState.coords.length+' titik • '+summary(s);
    bar.querySelector('#se-undo').disabled=!editState.undo.length;
}
function pushUndo(){editState.undo.push(JSON.stringify(editState.coords));if(editState.undo.length>50)editState.undo.shift();}
// Seret buatan sendiri: seret bawaan marker Leaflet rusak pada peta yang diputar (leaflet-rotate)
function wireVertex(m,i){
    const st=editState,el=m.getElement(),min=st.shape.type==='polygon'?3:2;
    L.DomEvent.disableClickPropagation(el);el.style.touchAction='none';
    let d=null;
    const box=()=>map.getContainer().getBoundingClientRect();
    el.addEventListener('pointerdown',e=>{
        if(e.button>0)return;
        const r=box(),p=map.latLngToContainerPoint(m.getLatLng());
        d={id:e.pointerId,x:e.clientX,y:e.clientY,dx:e.clientX-r.left-p.x,dy:e.clientY-r.top-p.y,moved:false};
        el.setPointerCapture(e.pointerId);e.preventDefault();
    });
    el.addEventListener('pointermove',e=>{
        if(!d||e.pointerId!==d.id)return;
        if(!d.moved){
            if(Math.hypot(e.clientX-d.x,e.clientY-d.y)<5)return;
            d.moved=true;pushUndo();map.closePopup();
        }
        const r=box(),p=map.containerPointToLatLng([e.clientX-r.left-d.dx,e.clientY-r.top-d.dy]);
        m.setLatLng(p);st.coords[i]=[p.lng,p.lat];
        st.layer.setLatLngs(st.coords.map(ll));refreshBar();
    });
    const end=e=>{
        if(!d||e.pointerId!==d.id)return;
        const moved=d.moved;d=null;
        if(moved)return rebuild();
        // ketukan: tawarkan hapus titik
        const pop=document.createElement('div'),btn=document.createElement('button');
        btn.textContent='🗑 Hapus titik '+(i+1);btn.style.cssText='padding:6px 10px';
        btn.onclick=()=>{
            if(st.coords.length<=min){showNotification('⚠️ Minimal '+min+' titik',2500);return;}
            pushUndo();st.coords.splice(i,1);map.closePopup();rebuild();
        };
        pop.appendChild(btn);
        L.popup({closeButton:false,offset:[0,-8]}).setLatLng(m.getLatLng()).setContent(pop).openOn(map);
    };
    el.addEventListener('pointerup',end);
    el.addEventListener('pointercancel',end);
}
function rebuild(){
    const st=editState,min=st.shape.type==='polygon'?3:2,n=st.coords.length;
    st.handles.clearLayers();
    st.layer.setLatLngs(st.coords.map(ll));
    const color=st.shape.style.color;
    // titik tengah: ketuk untuk menambah titik
    for(let i=0;i<(st.shape.type==='polygon'?n:n-1);i++){
        const a=st.coords[i],b=st.coords[(i+1)%n];
        const m=L.marker([(a[1]+b[1])/2,(a[0]+b[0])/2],{icon:L.divIcon({className:'shape-handle',html:'<div class="mx"></div>',iconSize:[30,30]}),keyboard:false});
        m.on('click',()=>{pushUndo();st.coords.splice(i+1,0,[(a[0]+b[0])/2,(a[1]+b[1])/2]);rebuild();});
        st.handles.addLayer(m);
    }
    st.coords.forEach((c,i)=>{
        const m=L.marker(ll(c),{keyboard:false,zIndexOffset:500,
            icon:L.divIcon({className:'shape-handle',html:'<div class="vx" style="border-color:'+color+'"></div>',iconSize:[30,30]})});
        st.handles.addLayer(m);
        wireVertex(m,i);
    });
    refreshBar();
}
// Saat mengedit, ketukan di peta tidak boleh membuka popup KML/bentuk lain
document.getElementById('map').addEventListener('click',e=>{
    if(editState&&!e.target.closest('.shape-handle,.leaflet-popup,.leaflet-control,.shape-edit-bar'))e.stopPropagation();
},true);
function startEdit(md,shape){
    if(editState)return;
    goToMapView();
    editingShape=shape;refreshActivePointsLayer();
    const layer=(shape.type==='polygon'?L.polygon:L.polyline)(latlngs(shape),Object.assign({interactive:false,pane:featuresPane()},shape.style)).addTo(map);
    editState={md,shape,coords:shape.coords.map(c=>c.slice()),orig:shape.coords.length,undo:[],layer,handles:L.layerGroup().addTo(map)};
    bar.classList.add('active');
    rebuild();
    setTimeout(()=>{map.invalidateSize();map.fitBounds(layer.getBounds(),{padding:[70,70],maxZoom:19});},250);
}
async function endEdit(save){
    const st=editState;if(!st)return;
    map.closePopup();map.removeLayer(st.layer);map.removeLayer(st.handles);
    bar.classList.remove('active');editState=null;editingShape=null;
    if(save){
        st.shape.coords=st.coords;
        if(st.shape.times&&st.coords.length!==st.orig)delete st.shape.times;   // jumlah titik berubah: waktu tak cocok lagi
        try{await saveMapToDB(st.md);showNotification('✅ Bentuk disimpan: '+st.shape.name);}
        catch(e){alert('Gagal menyimpan: '+e.message);}
    }
    redraw();
}
bar.querySelector('#se-done').onclick=()=>endEdit(true);
bar.querySelector('#se-cancel').onclick=()=>{
    if(!editState.undo.length||confirm('Buang perubahan bentuk?'))endEdit(false);
};
bar.querySelector('#se-undo').onclick=()=>{
    if(!editState.undo.length)return;
    editState.coords=JSON.parse(editState.undo.pop());rebuild();
};

// Tombol Simpan di kotak ukur
const save=document.createElement('button');
save.textContent='💾 Simpan';save.className='sh-measure-save';save.style.display='none';
document.getElementById('measure-clear-btn').before(save);
const baseDisplay=window.updateMeasureDisplay;
window.updateMeasureDisplay=function(){baseDisplay();save.style.display=measurePoints.length>=2?'':'none';};
const baseClear=window.clearMeasure;
window.clearMeasure=function(){baseClear();save.style.display='none';};
save.onclick=e=>{
    e.stopPropagation();
    const md=getActiveMap();if(!md)return alert('Aktifkan peta terlebih dahulu.');
    const type=measureClosed?'polygon':'line';
    openShape(md,{type,name:(type==='line'?'Garis ':'Poligon ')+((md.shapes?.length||0)+1),note:'',created:new Date().toISOString(),
        coords:measurePoints.map(p=>[p.lng,p.lat]),style:Object.assign({},last)},true);
};

// Tampil di peta bersama titik
const basePoints=window.createPointsLayer;
window.createPointsLayer=function(md){
    const group=basePoints(md);
    (md.shapes||[]).forEach(s=>{
        if(s===editingShape)return;            // sedang diedit: digambar oleh mode edit
        const layer=(s.type==='polygon'?L.polygon:L.polyline)(latlngs(s),Object.assign({bubblingMouseEvents:false,pane:featuresPane()},s.style));
        layer.on('click',()=>{if(!measureActive)openShape(md,s);});
        group.addLayer(layer);
    });
    return group;
};
// Pindah ke peta lain / hapus, sama seperti pada titik
async function moveShape(md,s){
    if(typeof previewNotebookId!=='undefined'&&previewNotebookId!==null)return showNotification('Mode Read-Only');
    if(editState)return showNotification('ℹ️ Selesaikan edit bentuk dulu',2500);
    const others=mapCollection.filter(m=>m.isActive&&m.id!==md.id);
    if(!others.length)return alert('Tidak ada peta lain yang terbuka. ON-kan dulu peta tujuannya.');
    const menu=others.map((m,j)=>(j+1)+'. '+m.name.replace(/\.[^/.]+$/,'')).join('\n');
    const p=prompt('Pindahkan "'+s.name+'" ke peta:\n\n'+menu+'\n\nKetik nomornya:','1');
    if(p===null)return;
    const idx=parseInt(p)-1;
    if(isNaN(idx)||idx<0||idx>=others.length)return alert('Nomor tidak valid.');
    const target=others[idx];
    (target.shapes=target.shapes||[]).push(s);
    md.shapes.splice(md.shapes.indexOf(s),1);
    await saveMapToDB(target);await saveMapToDB(md);
    redraw();renderLibraryContent();
    showNotification('📤 "'+s.name+'" dipindah ke '+target.name.replace(/\.[^/.]+$/,''));
}
async function deleteShape(md,s){
    if(typeof previewNotebookId!=='undefined'&&previewNotebookId!==null)return showNotification('Mode Read-Only');
    if(editState)return showNotification('ℹ️ Selesaikan edit bentuk dulu',2500);
    if(!confirm('Hapus "'+s.name+'"?'))return;
    md.shapes.splice(md.shapes.indexOf(s),1);
    await saveMapToDB(md);redraw();
    showNotification('🗑️ "'+s.name+'" dihapus');
}
// ===== Points View Redesign (Notebook chips, filter stats, search, sort, cards, menus) =====
const PV_SORT_KEY='mmaps-pv-sort';
const PV_SORT_MODES=['default','name_asc','newest','nearest'];
const PV_SORT_LABELS={default:'Urutan asli',name_asc:'Nama A–Z',newest:'Terbaru',nearest:'Terdekat dari GPS'};
let pvFilterType='all';
let pvSortMode='default';
try{const s=localStorage.getItem(PV_SORT_KEY);if(PV_SORT_MODES.includes(s))pvSortMode=s;}catch(e){}
let pvActiveMenu=null;
let pvInitialized=false;

function pvCloseMenus(){
    const gp=document.getElementById('pv-global-popup');
    if(gp)gp.style.display='none';
    if(pvActiveMenu){pvActiveMenu.remove();pvActiveMenu=null;}
    document.querySelectorAll('.item-popup').forEach(p=>p.remove());
}
function pvStripExt(name){return String(name||'').replace(/\.[^/.]+$/,'');}
function pvDistanceFromGps(lat,lng){
    if(!map||!latestCoords||!Number.isFinite(latestCoords.lat)||!Number.isFinite(latestCoords.lng))return null;
    if(!Number.isFinite(lat)||!Number.isFinite(lng))return null;
    try{return map.distance([latestCoords.lat,latestCoords.lng],[lat,lng]);}catch(e){return null;}
}
function pvShapeCenter(s){
    try{
        const b=L.latLngBounds(latlngs(s));
        const c=b.getCenter();
        return {lat:c.lat,lng:c.lng};
    }catch(e){return null;}
}
function pvZoomToShape(s){
    goToMapView();
    setTimeout(()=>{
        if(!map)return;
        map.invalidateSize();
        map.fitBounds(L.latLngBounds(latlngs(s)),{padding:[40,40],maxZoom:19});
    },300);
}
function pvRenderNotebookChips(am){
    const nbEl=document.getElementById('nb-selector');
    if(!nbEl)return;
    nbEl.innerHTML='';
    const isPreview=typeof previewNotebookId!=='undefined'&&previewNotebookId!==null;
    const actives=mapCollection.filter(m=>m.isActive);
    const inactives=mapCollection.filter(m=>!m.isActive);
    actives.forEach(m=>{
        const chip=document.createElement('button');
        chip.type='button';
        const isSel=!isPreview&&am&&m.id===am.id;
        chip.className='nb-chip'+(isSel?' active':'');
        chip.dataset.id=m.id;
        if(isSel){
            const dot=document.createElement('span');
            dot.className='nb-dot';
            dot.textContent='●';
            chip.appendChild(dot);
        }
        const labelSpan=document.createElement('span');
        labelSpan.textContent=pvStripExt(m.name);
        chip.appendChild(labelSpan);
        chip.addEventListener('click',()=>{
            pvCloseMenus();
            pvFilterType='all';
            if(isPreview){
                previewNotebookId=null;
                const ind=document.getElementById('preview-indicator');
                if(ind)ind.style.display='none';
                const fab=document.querySelector('.fab-add-feature');
                if(fab)fab.style.display='flex';
            }
            window.switchNotebook(m.id);
        });
        nbEl.appendChild(chip);
    });
    inactives.forEach(m=>{
        const chip=document.createElement('button');
        chip.type='button';
        const isSel=isPreview&&previewNotebookId===m.id;
        chip.className='nb-chip'+(isSel?' active':'');
        chip.dataset.id=m.id;
        chip.title='Preview (Read-Only)';
        const eye=document.createElement('span');
        eye.textContent='👁️';
        chip.appendChild(eye);
        const labelSpan=document.createElement('span');
        labelSpan.textContent=pvStripExt(m.name);
        chip.appendChild(labelSpan);
        chip.addEventListener('click',()=>{
            pvCloseMenus();
            pvFilterType='all';
            enterPreviewMode(m.id,m.name);
        });
        nbEl.appendChild(chip);
    });
    const addChip=document.createElement('button');
    addChip.type='button';
    addChip.className='nb-chip add-new';
    addChip.textContent=actives.length?'+ Peta':'+ Aktifkan Peta';
    addChip.addEventListener('click',()=>{
        pvCloseMenus();
        window.createNewNotebook();
    });
    nbEl.appendChild(addChip);
}
function pvUpdateStats(points,shapes){
    let lineCount=0,polyCount=0,photoCount=0;
    points.forEach(ft=>{photoCount+=getPhotoIds(ft).length;});
    shapes.forEach(s=>{if(s.type==='polygon')polyCount++;else lineCount++;});
    const set=(id,val)=>{const el=document.getElementById(id);if(el)el.textContent=String(val);};
    set('stat-count-all',points.length+shapes.length);
    set('stat-count-point',points.length);
    set('stat-count-line',lineCount);
    set('stat-count-polygon',polyCount);
    set('stat-count-photo',photoCount);
    document.querySelectorAll('#feature-summary .stat-chip').forEach(chip=>{
        chip.classList.toggle('active',chip.dataset.type===pvFilterType);
    });
}
function pvOpenItemMenu(btn,actions){
    pvCloseMenus();
    const popup=document.createElement('div');
    popup.className='item-popup';
    actions.forEach(act=>{
        if(act.divider){
            const div=document.createElement('div');
            div.className='popup-divider';
            popup.appendChild(div);
            return;
        }
        const item=document.createElement('div');
        item.className='popup-item'+(act.danger?' danger':'');
        item.textContent=act.label;
        item.addEventListener('click',e=>{
            e.stopPropagation();
            pvCloseMenus();
            act.onClick();
        });
        popup.appendChild(item);
    });
    document.body.appendChild(popup);
    const rect=btn.getBoundingClientRect();
    const pw=popup.offsetWidth||190,ph=popup.offsetHeight||160;
    const left=Math.max(8,Math.min(window.innerWidth-pw-8,rect.right-pw));
    const spaceBelow=window.innerHeight-rect.bottom-80;
    const top=spaceBelow<ph&&rect.top>ph?rect.top-ph-4:Math.min(window.innerHeight-ph-8,rect.bottom+4);
    popup.style.left=left+'px';
    popup.style.top=Math.max(8,top)+'px';
    pvActiveMenu=popup;
}
function pvMenuIconSvg(){
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z"/></svg>';
}

function pvCopyCoords(it){
    let lat=it.lat,lng=it.lng;
    if(it.kind!=='point'){
        const c=pvShapeCenter(it.shape);
        if(!c)return showNotification('⚠️ Koordinat tidak tersedia');
        lat=c.lat;lng=c.lng;
    }
    const text=lat.toFixed(6)+', '+lng.toFixed(6);
    if(navigator.clipboard&&typeof navigator.clipboard.writeText==='function'){
        navigator.clipboard.writeText(text)
            .then(()=>showNotification('📋 Koordinat disalin: '+text))
            .catch(()=>prompt('Salin koordinat:',text));
    }else{
        prompt('Salin koordinat:',text);
    }
}
async function pvPinToActive(it){
    const target=getActiveMap();
    if(!target)return showNotification('⚠️ Aktifkan notebook tujuan terlebih dahulu',2500);
    if(it.kind==='point'){
        if(!target.geojson)target.geojson={type:'FeatureCollection',features:[]};
        const clone=JSON.parse(JSON.stringify(it.ft));
        if(clone.properties){delete clone.properties.photoId;delete clone.properties.photoIds;delete clone.properties.photoMeta;}
        target.geojson.features.push(clone);
    }else{
        if(!target.shapes)target.shapes=[];
        target.shapes.push(JSON.parse(JSON.stringify(it.shape)));
    }
    await saveMapToDB(target);
    refreshActivePointsLayer();
    renderLibraryContent();
    showNotification('📌 Disematkan ke '+pvStripExt(target.name));
}
function pvExportSingleFeature(it){
    const safeName=(it.name||'fitur').replace(/[^a-z0-9_-]+/gi,'_');
    let body='';
    if(it.kind==='point'){
        body='<Placemark><name>'+esc(it.name)+'</name>'+(it.note?'<description>'+esc(it.note)+'</description>':'')
            +'<Point><coordinates>'+it.lng+','+it.lat+'</coordinates></Point></Placemark>';
    }else{
        const s=it.shape;
        const ring=s.type==='polygon'?s.coords.concat([s.coords[0]]):s.coords;
        const text=ring.map(c=>c.join(',')).join(' ');
        body='<Placemark><name>'+esc(it.name)+'</name><description>'+esc(it.note||summary(s))+'</description>'
            +(s.type==='polygon'?'<Polygon><outerBoundaryIs><LinearRing><coordinates>'+text+'</coordinates></LinearRing></outerBoundaryIs></Polygon>':'<LineString><coordinates>'+text+'</coordinates></LineString>')
            +'</Placemark>';
    }
    const kml='<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n<Document>\n'+body+'\n</Document>\n</kml>';
    const blob=new Blob([kml],{type:'application/vnd.google-earth.kml+xml;charset=utf-8'});
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');a.href=url;a.download=safeName+'.kml';
    document.body.appendChild(a);a.click();document.body.removeChild(a);URL.revokeObjectURL(url);
    showNotification('📤 '+safeName+'.kml diexport');
}

window.filterByType=function(type){
    pvCloseMenus();
    if(type==='all'||pvFilterType===type)pvFilterType='all';
    else pvFilterType=type;
    window.renderPointsView();
};
window.createNewNotebook=function(){
    goToLayersView();
    showNotification('Aktifkan atau tambah peta di tab Layers untuk membuat notebook baru.',2500);
};
window.openQuickAddModal=function(){
    if(typeof previewNotebookId!=='undefined'&&previewNotebookId!==null)return showNotification('Mode Read-Only');
    pvCloseMenus();
    if(!getActiveMap()){
        showNotification('Aktifkan peta terlebih dahulu di tab Layers.',2500);
        return;
    }
    addPointFromCrosshair();
};
window.exportCurrentNotebook=function(){
    pvCloseMenus();
    if(typeof window.openExportDialog==='function')window.openExportDialog();
};
window.importToCurrentNotebook=function(){
    pvCloseMenus();
    if(typeof previewNotebookId!=='undefined'&&previewNotebookId!==null)return showNotification('Mode Read-Only');
    if(typeof window.importBackup==='function')window.importBackup();
};
window.confirmDeleteAll=async function(){
    pvCloseMenus();
    if(typeof previewNotebookId!=='undefined'&&previewNotebookId!==null)return showNotification('Mode Read-Only');
    const am=getActiveMap();
    if(!am){alert('Tidak ada peta aktif.');return;}
    if(editState)return showNotification('ℹ️ Selesaikan edit bentuk dulu',2500);
    const pts=am.geojson?.features||[];
    const shps=am.shapes||[];
    if(!pts.length&&!shps.length){alert('Belum ada fitur di notebook ini.');return;}
    const parts=[];
    if(pts.length)parts.push(pts.length+' titik');
    if(shps.length)parts.push(shps.length+' garis/poligon');
    if(!confirm('Hapus semua '+parts.join(' dan ')+' di "'+pvStripExt(am.name)+'"?\n\nTindakan ini tidak bisa dibatalkan.'))return;
    for(const ft of pts)await deletePointPhotos(ft);
    am.geojson={type:'FeatureCollection',features:[]};
    am.shapes=[];
    await saveMapToDB(am);
    redraw();
    renderLibraryContent();
    showNotification('🗑️ Semua fitur dihapus');
};

window.renderPointsView=function(){
    const box=document.getElementById('pv-list-container');
    if(!box)return;
    const isPreview=typeof previewNotebookId!=='undefined'&&previewNotebookId!==null;
    const am=isPreview?(mapCollection.find(m=>m.id===previewNotebookId)||null):getActiveMap();
    if(isPreview&&!am){
        if(typeof exitPreviewMode==='function')exitPreviewMode();
        return;
    }
    pvRenderNotebookChips(am);

    const fab=document.querySelector('.fab-add-feature');
    if(fab)fab.style.display=isPreview?'none':'flex';

    const sortBtn=document.getElementById('btn-pv-sort');
    if(sortBtn){
        sortBtn.classList.toggle('is-sorted',pvSortMode!=='default');
        sortBtn.title='Urutan: '+PV_SORT_LABELS[pvSortMode];
    }

    if(!am){
        pvUpdateStats([],[]);
        box.innerHTML='';
        const empty=document.createElement('div');
        empty.className='empty-state';
        empty.innerHTML='<div class="empty-icon">🗺️</div><p>Tidak ada peta aktif.</p><small>Aktifkan peta terlebih dahulu di tab Layers untuk mulai mencatat fitur.</small>';
        const btn=document.createElement('button');
        btn.type='button';
        btn.className='pv-empty-action';
        btn.textContent='Buka Tab Layers';
        btn.addEventListener('click',()=>goToLayersView());
        empty.appendChild(btn);
        box.appendChild(empty);
        return;
    }

    const points=am.geojson?.features||[];
    const shapes=am.shapes||[];
    pvUpdateStats(points,shapes);

    const query=(document.getElementById('pv-search-input')?.value||'').trim().toLowerCase();
    const items=[];

    points.forEach((ft,i)=>{
        const co=ft.geometry?.coordinates;
        if(!co||co.length<2)return;
        const name=ft.properties?.name||('Titik '+(i+1));
        const note=ft.properties?.note||'';
        const photoIds=getPhotoIds(ft);
        if(pvFilterType==='line'||pvFilterType==='polygon')return;
        if(pvFilterType==='photo'&&!photoIds.length)return;
        if(query&&!name.toLowerCase().includes(query)&&!note.toLowerCase().includes(query))return;
        items.push({
            kind:'point',
            index:i,
            ft,
            name,
            note,
            photoIds,
            lat:co[1],
            lng:co[0],
            created:ft.properties?.timestamp||'',
            dist:pvDistanceFromGps(co[1],co[0]),
            order:i
        });
    });

    shapes.forEach((s,i)=>{
        const stype=s.type==='polygon'?'polygon':'line';
        if(pvFilterType==='point'||pvFilterType==='photo')return;
        if(pvFilterType!=='all'&&pvFilterType!==stype)return;
        const name=s.name||(stype==='polygon'?'Poligon ':'Garis ')+(i+1);
        const note=s.note||'';
        if(query&&!name.toLowerCase().includes(query)&&!note.toLowerCase().includes(query))return;
        const center=pvShapeCenter(s);
        items.push({
            kind:stype,
            index:i,
            shape:s,
            name,
            note,
            created:s.created||'',
            dist:center?pvDistanceFromGps(center.lat,center.lng):null,
            order:points.length+i
        });
    });

    if(pvSortMode==='name_asc'){
        items.sort((a,b)=>a.name.localeCompare(b.name,'id',{sensitivity:'base'}));
    }else if(pvSortMode==='newest'){
        items.sort((a,b)=>String(b.created||'').localeCompare(String(a.created||'')));
    }else if(pvSortMode==='nearest'){
        items.sort((a,b)=>{
            const da=a.dist===null?Infinity:a.dist;
            const db=b.dist===null?Infinity:b.dist;
            return da-db;
        });
    }

    box.innerHTML='';
    if(!items.length){
        const empty=document.createElement('div');
        empty.className='empty-state';
        const icon=document.createElement('div');
        icon.className='empty-icon';
        icon.textContent=(!points.length&&!shapes.length)?'🗺️':'🔍';
        const title=document.createElement('p');
        const sub=document.createElement('small');
        if(!points.length&&!shapes.length){
            title.textContent='Belum ada fitur di notebook ini.';
            sub.textContent='Tap tombol + di bawah atau reticle di Map View untuk menambah.';
        }else{
            title.textContent='Tidak ada fitur yang cocok.';
            sub.textContent=query?('Pencarian "'+query+'" tidak ditemukan.'):'Coba pilih filter "Semua".';
        }
        empty.appendChild(icon);
        empty.appendChild(title);
        empty.appendChild(sub);
        box.appendChild(empty);
        return;
    }

    items.forEach(it=>{
        const cardClass=isPreview?'feat-card preview-mode':'feat-card';
        const card=document.createElement('div');
        card.className=cardClass;

        const iconBox=document.createElement('div');
        iconBox.className='feat-icon type-'+(it.kind==='point'?'point':it.kind==='polygon'?'polygon':'line');

        if(it.kind==='point'){
            const type=POINT_TYPES[it.ft.properties?.pointType];
            if(it.photoIds.length){
                const img=document.createElement('img');
                img.className='point-thumb';
                img.dataset.photoId=it.photoIds[0];
                img.alt='foto';
                iconBox.appendChild(img);
                if(it.photoIds.length>1){
                    const badge=document.createElement('span');
                    badge.className='feat-photo-badge';
                    badge.textContent=String(it.photoIds.length);
                    iconBox.appendChild(badge);
                }
                if(!isPreview){
                    iconBox.addEventListener('click',e=>{
                        e.stopPropagation();
                        pvCloseMenus();
                        openPhotoLightbox(it.photoIds);
                    });
                }
            }else{
                iconBox.innerHTML=type?pointGlyph(type,26):'📍';
            }
        }else{
            iconBox.textContent=it.kind==='polygon'?'⬟':'〰️';
            if(it.shape.style?.color)iconBox.style.color=it.shape.style.color;
        }

        const info=document.createElement('div');
        info.className='feat-info';
        const nm=document.createElement('div');
        nm.className='feat-name';
        nm.textContent=it.name;
        const meta=document.createElement('div');
        meta.className='feat-meta';
        if(it.kind==='point'){
            meta.textContent=(typeof formatCoord==='function'?formatCoord(it.lat,it.lng).join(', '):(it.lat.toFixed(6)+', '+it.lng.toFixed(6)));
        }else{
            meta.textContent=summary(it.shape);
        }
        info.appendChild(nm);
        info.appendChild(meta);
        if(it.note){
            const nt=document.createElement('div');
            nt.className='feat-note';
            nt.textContent=it.note;
            info.appendChild(nt);
        }

        const actions=document.createElement('div');
        actions.className='feat-actions';
        if(!isPreview){
            const distEl=document.createElement('div');
            distEl.className='dist-badge';
            distEl.textContent=it.dist!==null?(formatDist(it.dist)+' ›'):'›';
            actions.appendChild(distEl);
        }

        const menuBtn=document.createElement('button');
        menuBtn.type='button';
        menuBtn.className='item-menu-btn';
        menuBtn.setAttribute('aria-label','Opsi fitur');
        menuBtn.innerHTML=pvMenuIconSvg();
        menuBtn.addEventListener('click',e=>{
            e.stopPropagation();
            if(isPreview){
                pvOpenItemMenu(menuBtn,[
                    {label:'📋 Salin Koordinat',onClick:()=>pvCopyCoords(it)},
                    {label:'📌 Pin ke Notebook Aktif',onClick:()=>pvPinToActive(it)},
                    {label:'📤 Export Fitur Ini',onClick:()=>pvExportSingleFeature(it)}
                ]);
            }else if(it.kind==='point'){
                pvOpenItemMenu(menuBtn,[
                    {label:'✏️ Edit / Foto',onClick:()=>openPointEdit(it.index)},
                    {label:'📍 Lihat di Peta',onClick:()=>flyToPoint(it.index)},
                    {label:'📤 Pindah ke Peta Lain',onClick:()=>movePoint(it.index)},
                    {divider:true},
                    {label:'🗑️ Hapus',danger:true,onClick:()=>deletePoint(it.index)}
                ]);
            }else{
                pvOpenItemMenu(menuBtn,[
                    {label:'✏️ Edit',onClick:()=>openShape(am,it.shape)},
                    {label:'📍 Lihat di Peta',onClick:()=>pvZoomToShape(it.shape)},
                    {label:'📤 Pindah ke Peta Lain',onClick:()=>moveShape(am,it.shape)},
                    {divider:true},
                    {label:'🗑️ Hapus',danger:true,onClick:()=>deleteShape(am,it.shape)}
                ]);
            }
        });
        actions.appendChild(menuBtn);

        card.appendChild(iconBox);
        card.appendChild(info);
        card.appendChild(actions);
        if(!isPreview){
            card.addEventListener('click',()=>{
                pvCloseMenus();
                if(it.kind==='point')flyToPoint(it.index);
                else pvZoomToShape(it.shape);
            });
        }
        box.appendChild(card);
    });

    if(typeof loadPointThumbnails==='function')loadPointThumbnails();
};

function initPointsViewUI(){
    if(pvInitialized)return;
    pvInitialized=true;

    document.getElementById('btn-pv-global-menu')?.addEventListener('click',e=>{
        e.stopPropagation();
        const popup=document.getElementById('pv-global-popup');
        if(!popup)return;
        const willOpen=popup.style.display==='none'||popup.style.display==='';
        pvCloseMenus();
        popup.style.display=willOpen?'block':'none';
    });

    document.getElementById('btn-pv-sort')?.addEventListener('click',e=>{
        e.stopPropagation();
        pvCloseMenus();
        const idx=(PV_SORT_MODES.indexOf(pvSortMode)+1)%PV_SORT_MODES.length;
        pvSortMode=PV_SORT_MODES[idx];
        try{localStorage.setItem(PV_SORT_KEY,pvSortMode);}catch(err){}
        window.renderPointsView();
        showNotification('Urutan: '+PV_SORT_LABELS[pvSortMode],1800);
    });

    document.getElementById('pv-search-input')?.addEventListener('input',()=>{
        pvCloseMenus();
        window.renderPointsView();
    });

    document.getElementById('pv-list-container')?.addEventListener('scroll',pvCloseMenus,{passive:true});
    document.addEventListener('click',e=>{
        if(!e.target.closest('.pv-popup')&&!e.target.closest('.item-popup')&&!e.target.closest('#btn-pv-global-menu')&&!e.target.closest('.item-menu-btn')){
            pvCloseMenus();
        }
    });

    const origGoPoints=window.goToPointsView;
    if(typeof origGoPoints==='function'){
        window.goToPointsView=function(){
            pvCloseMenus();
            origGoPoints.apply(this,arguments);
            window.renderPointsView();
        };
    }
}
initPointsViewUI();

// ----- Untuk ekspor (dipakai extras.js) -----
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const kmlColor=(hex,a)=>[Math.round(a*255).toString(16).padStart(2,'0'),hex.slice(5,7),hex.slice(3,5),hex.slice(1,3)].join('');
window.shapesKml=md=>(md.shapes||[]).map(s=>{
    const ring=s.type==='polygon'?s.coords.concat([s.coords[0]]):s.coords,text=ring.map(c=>c.join(',')).join(' '),t=s.style;
    return '<Placemark><name>'+esc(s.name)+'</name><description>'+esc(s.note?s.note+' | '+summary(s):summary(s))+'</description><Style><LineStyle><color>'+kmlColor(t.color,t.opacity)+'</color><width>'+t.weight+'</width></LineStyle><PolyStyle><color>'+kmlColor(t.fillColor,t.fillOpacity)+'</color></PolyStyle></Style>'+
        (s.type==='polygon'?'<Polygon><outerBoundaryIs><LinearRing><coordinates>'+text+'</coordinates></LinearRing></outerBoundaryIs></Polygon>':'<LineString><coordinates>'+text+'</coordinates></LineString>')+'</Placemark>';
}).join('');
window.shapeRows=(md,type)=>(md.shapes||[]).filter(s=>s.type===type).map(s=>{
    const m=measures(s);
    let ring=s.coords;
    if(type==='polygon'){
        // Shapefile: cincin luar searah jarum jam dan tertutup
        const sum=ring.reduce((a,c,i)=>{const n=ring[(i+1)%ring.length];return a+(n[0]-c[0])*(n[1]+c[1]);},0);
        if(sum<0)ring=ring.slice().reverse();
        ring=ring.concat([ring[0]]);
    }
    return{xy:ring,nama:s.name,catatan:s.note,waktu:s.created,panjang_m:m.len.toFixed(1),luas_ha:(m.area/10000).toFixed(4)};
});
})();
