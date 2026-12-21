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
'<div class="sh-buttons"><button class="remove-btn" id="sh-del">Hapus</button><button class="action-btn" id="sh-cancel">Batal</button><button class="add-btn" id="sh-save">Simpan</button></div></div>';
document.body.appendChild(modal);
const $=id=>modal.querySelector('#sh-'+id);
let editing=null;
const syncFill=()=>{modal.querySelector('.sh-fill').style.display=$('type').value==='polygon'?'':'none';$('info').textContent=summary(Object.assign({},editing.shape,{type:$('type').value}));};
function openShape(md,shape,isNew){
    editing={md,shape,isNew};
    $('name').value=shape.name;$('note').value=shape.note;$('type').value=shape.type;
    Object.keys(last).forEach(k=>$(k).value=shape.style[k]);
    $('type').options[1].disabled=shape.coords.length<3;
    $('del').style.display=isNew?'none':'';
    syncFill();map.closePopup();modal.classList.add('active');
}
const close=()=>{modal.classList.remove('active');editing=null;};
$('type').onchange=syncFill;$('cancel').onclick=close;
$('save').onclick=async()=>{
    const {md,shape,isNew}=editing;
    const style={color:$('color').value,weight:+$('weight').value,opacity:+$('opacity').value,fillColor:$('fillColor').value,fillOpacity:+$('fillOpacity').value};
    const next=Object.assign({},shape,{name:$('name').value.trim()||shape.name,note:$('note').value,type:$('type').value,style});
    const list=md.shapes=md.shapes||[];
    if(isNew)list.push(next);else list[list.indexOf(shape)]=next;
    try{await saveMapToDB(md);}catch(e){return alert('Gagal menyimpan: '+e.message);}
    last=style;try{localStorage.setItem('mmaps-shape-style',JSON.stringify(style));}catch(e){}
    if(isNew)clearMeasureAll();
    close();redraw();showNotification('✅ '+next.name+' tersimpan di '+md.name);
};
$('del').onclick=async()=>{
    const {md,shape}=editing;
    if(!confirm('Hapus "'+shape.name+'"?'))return;
    md.shapes.splice(md.shapes.indexOf(shape),1);await saveMapToDB(md);close();redraw();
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
        const layer=(s.type==='polygon'?L.polygon:L.polyline)(latlngs(s),Object.assign({bubblingMouseEvents:false},s.style));
        layer.on('click',()=>{if(!measureActive)openShape(md,s);});
        group.addLayer(layer);
    });
    return group;
};
// Daftar di Kelola Titik
const baseList=window.renderPointsView;
window.renderPointsView=function(){
    baseList();
    const md=getActiveMap(),box=document.getElementById('points-list-container');
    (md?.shapes||[]).forEach(s=>{
        const row=document.createElement('div');row.className='point-item';
        row.innerHTML='<div class="point-thumb point-thumb-empty">'+(s.type==='polygon'?'⬟':'〰️')+'</div><div class="point-info"><span class="point-name"></span><span class="point-coords"></span></div><div class="point-actions"><button title="Edit">✏️</button><button title="Lokasi">📍</button></div>';
        row.querySelector('.point-thumb').style.color=s.style.color;
        row.querySelector('.point-name').textContent=s.name;
        row.querySelector('.point-coords').textContent=summary(s)+(s.note?' • '+s.note:'');
        const [edit,go]=row.querySelectorAll('button');
        edit.onclick=()=>openShape(md,s);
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
