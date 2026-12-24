// ===== Info & gaya untuk titik dan garis (KML/SHP), seperti poligon =====
(function(){
const unproject=(x,y)=>L.latLng(Math.atan(Math.sinh(Math.PI*(1-2*y)))*180/Math.PI,x*360-180);
function fieldText(f){
    if(f.info){
        const doc=new DOMParser().parseFromString('<x xmlns:kml="k" xmlns:gx="g" xmlns:xsi="x" xmlns:atom="a">'+f.info+'</x>','text/xml');
        return getKmlFieldValues(doc.documentElement.firstElementChild||doc.documentElement).join('_');
    }
    return f.attrs?Object.values(f.attrs).join('_'):'';
}
function lengthOf(f){
    let total=0,start=0;
    for(const end of f.ends){
        for(let i=start+2;i<end;i+=2)total+=unproject(f.xy[i-2],f.xy[i-1]).distanceTo(unproject(f.xy[i],f.xy[i+1]));
        start=end;
    }
    return total;
}
const kindOf=f=>f.type===0?'point':'line';

// ----- Popup (tampilan sama dengan popup poligon) -----
window.openFeatureInfo=function(layer,f,latlng){
    const md=mapCollection.find(m=>m.id===layer.mapId);if(!md)return;
    const point=f.type===0,at=point?unproject(f.xy[0],f.xy[1]):latlng;
    const content=document.createElement('div');content.className='polygon-info-popup';
    const close=Object.assign(document.createElement('button'),{type:'button',className:'polygon-info-close',textContent:'×'});
    close.setAttribute('aria-label','Tutup informasi');
    const file=Object.assign(document.createElement('strong'),{className:'polygon-info-filename',textContent:md.name||'File'});
    const details=document.createElement('div');details.className='polygon-info-details';
    const main=Object.assign(document.createElement('span'),{className:'polygon-info-area',
        textContent:point?formatCoord(at.lat,at.lng).join(', '):'Panjang: '+formatDist(lengthOf(f))});
    const fields=Object.assign(document.createElement('span'),{className:'polygon-info-fields',textContent:fieldText(f)||f.name||'Tidak ada field'});
    details.append(main,fields);content.append(close,file,details);
    const popup=L.popup({className:'polygon-info-leaflet-popup',closeButton:false,closeOnClick:true,autoClose:true,offset:point?[0,-4]:[0,0]}).setLatLng(at).setContent(content);
    close.addEventListener('click',e=>{e.stopPropagation();map.closePopup(popup);});
    content.addEventListener('click',e=>{
        if(e.target===close)return;
        L.DomEvent.stopPropagation(e);map.closePopup(popup);openStyleModal(layer,md,f,at);
    });
    popup.openOn(map);
};

// ----- Jendela gaya -----
const modal=document.createElement('div');
modal.className='modal-overlay';modal.style.zIndex=3150;
modal.innerHTML='<div class="modal-content shape-form"><div class="modal-header"><span id="fs-title"></span></div><small id="fs-sub"></small>'+
'<div id="fs-point"><span class="setting-label">Ikon:</span><div id="fs-icons" class="point-type-picker"></div></div>'+
'<div id="fs-line"><label>Warna garis<input type="color" id="fs-color"></label>'+
'<label>Tebal garis: <span id="fs-width-val"></span><input type="range" id="fs-width" min="1" max="20" step="0.5"></label></div>'+
'<div class="fs-scope"><span class="setting-label">Terapkan ke:</span>'+
'<label class="fs-radio"><input type="radio" name="fs-scope" value="one" checked><span id="fs-one"></span></label>'+
'<label class="fs-radio"><input type="radio" name="fs-scope" value="all"><span id="fs-all"></span></label></div>'+
'<div class="sh-buttons"><button class="action-btn" id="fs-cancel">Batal</button><button class="add-btn" id="fs-save">Simpan</button></div></div>';
document.body.appendChild(modal);
document.head.appendChild(Object.assign(document.createElement('style'),{textContent:'.fs-radio{flex-direction:row!important;align-items:center;gap:8px}.fs-radio input{margin:0}.fs-scope{display:flex;flex-direction:column;gap:4px}'}));
const $=id=>modal.querySelector('#fs-'+id);
let ctx=null;
function drawChips(){
    const box=$('icons');box.innerHTML='';
    const add=(key,label,html)=>{
        const b=document.createElement('button');b.type='button';
        b.className='point-type-chip'+(ctx.icon===key?' selected':'');
        const t=POINT_TYPES[key];b.style.setProperty('--chip',t?t.color:'#546e7a');
        b.innerHTML=html+' ';b.appendChild(document.createTextNode(label));
        b.onclick=()=>{ctx.icon=key;drawChips();};
        box.appendChild(b);
    };
    add('','Bawaan','●');
    Object.entries(POINT_TYPES).forEach(([k,t])=>add(k,t.label,pointGlyph(t,18)));
}
function openStyleModal(layer,md,f,at){
    const s=layer.styleOf(f),point=f.type===0;
    ctx={layer,md,f,icon:point?(s.icon&&POINT_TYPES[s.icon]?s.icon:''):''};
    $('title').textContent=f.name||(point?'Titik':'Garis');
    $('sub').textContent=point?formatCoord(at.lat,at.lng).join(', '):'Panjang: '+formatDist(lengthOf(f));
    $('point').style.display=point?'':'none';$('line').style.display=point?'none':'';
    $('one').textContent=point?'Titik ini saja':'Garis ini saja';$('all').textContent=point?'Semua titik':'Semua garis';
    modal.querySelector('input[name=fs-scope][value=one]').checked=true;
    if(point)drawChips();
    else{$('color').value=toPolygonColorInput(s.color);$('width').value=s.weight||3;$('width-val').textContent=(s.weight||3)+' px';}
    modal.classList.add('active');
}
$('width').oninput=()=>{$('width-val').textContent=$('width').value+' px';};
const close=()=>{modal.classList.remove('active');ctx=null;};
$('cancel').onclick=close;
$('save').onclick=async()=>{
    const {layer,md,f}=ctx,kind=kindOf(f);
    const style=kind==='point'?{icon:ctx.icon||null}:{stroke:true,color:$('color').value,opacity:1,weight:+$('width').value};
    if(modal.querySelector('input[name=fs-scope]:checked').value==='all'){
        md.allStyles=Object.assign({},md.allStyles,{[kind]:style});
        const own=md.polygonStyles||{};                         // gaya per-fitur sejenis dihapus
        Object.keys(own).filter(k=>k.includes('-'+kind+'-')).forEach(k=>delete own[k]);
    }else md.polygonStyles=Object.assign({},md.polygonStyles,{[f.key]:style});
    try{await saveMapToDB(md);}catch(e){return alert('Gagal menyimpan: '+e.message);}
    layer.redraw();close();
    showNotification('✅ Gaya '+(kind==='point'?'titik':'garis')+' disimpan',3000);
};
})();
