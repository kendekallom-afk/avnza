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
    if(isNew)clearMeasureAll();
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
  bottom:calc(78px + env(safe-area-inset-bottom, 0px));
  z-index:1200;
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
document.getElementById('map-view').appendChild(bar);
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
function clearMeasureAll(){clearMeasure();redrawMeasureShape();updateMeasureDisplay();}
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
    if(editState)return showNotification('ℹ️ Selesaikan edit bentuk dulu',2500);
    if(!confirm('Hapus "'+s.name+'"?'))return;
    md.shapes.splice(md.shapes.indexOf(s),1);
    await saveMapToDB(md);redraw();
    showNotification('🗑️ "'+s.name+'" dihapus');
}
// Daftar di Map Features
const baseList=window.renderPointsView;
window.renderPointsView=function(){
    baseList();
    const md=getActiveMap(),box=document.getElementById('points-list-container');
    (md?.shapes||[]).forEach(s=>{
        const row=document.createElement('div');row.className='point-item';
        row.innerHTML='<div class="point-thumb point-thumb-empty">'+(s.type==='polygon'?'⬟':'〰️')+'</div><div class="point-info"><span class="point-name"></span><span class="point-coords"></span></div><div class="point-actions"><button title="Edit">✏️</button><button title="Lokasi">📍</button><button title="Pindah ke peta lain">📤</button><button class="btn-delete-point" title="Hapus">✕</button></div>';
        row.querySelector('.point-thumb').style.color=s.style.color;
        row.querySelector('.point-name').textContent=s.name;
        row.querySelector('.point-coords').textContent=summary(s)+(s.note?' • '+s.note:'');
        const [edit,go,move,del]=row.querySelectorAll('button');
        edit.onclick=()=>openShape(md,s);
        move.onclick=()=>moveShape(md,s);
        del.onclick=()=>deleteShape(md,s);
        go.onclick=()=>{goToMapView();setTimeout(()=>{map.invalidateSize();map.fitBounds(L.latLngBounds(latlngs(s)),{padding:[40,40],maxZoom:19});},300);};
        box.appendChild(row);
    });
};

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
