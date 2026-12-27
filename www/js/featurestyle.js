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

// ----- Salin objek peta ke Map Features (peta asli tidak berubah) -----
function pointInRing(pt,ring){
    let inside=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
        const [xi,yi]=ring[i],[xj,yj]=ring[j];
        if((yi>pt[1])!==(yj>pt[1])&&pt[0]<(xj-xi)*(pt[1]-yi)/(yj-yi)+xi)inside=!inside;
    }
    return inside;
}
function ringsOf(f){
    let start=0;
    return Array.from(f.ends,end=>{const r=[];for(let i=start;i<end;i+=2){const p=unproject(f.xy[i],f.xy[i+1]);r.push([p.lng,p.lat]);}start=end;return r;});
}
// Pilih peta tujuan (standar: peta asal). Hanya satu peta: langsung tanpa bertanya.
const copyDlg=document.createElement('div');
copyDlg.className='modal-overlay';copyDlg.style.zIndex=3200;
copyDlg.innerHTML='<div class="modal-content shape-form"><div class="modal-header"><span>Salin ke Map Features</span></div><small>Pilih peta tujuan. Peta asli tidak berubah.</small><div id="cp-list"></div>'+
'<div class="sh-buttons"><button class="action-btn" id="cp-cancel">Batal</button><button class="add-btn" id="cp-ok">Salin</button></div></div>';
document.body.appendChild(copyDlg);
document.head.appendChild(Object.assign(document.createElement('style'),{textContent:'#cp-list{display:flex;flex-direction:column;max-height:50vh;overflow-y:auto}.cp-row{display:flex!important;flex-direction:row!important;align-items:center;gap:10px;padding:7px 2px;border-bottom:1px solid #eee}.cp-row input{margin:0}.cp-row small{color:#777}'}));
function pickCopyTarget(source){
    if(mapCollection.length<2)return Promise.resolve(source);
    const list=copyDlg.querySelector('#cp-list');list.innerHTML='';
    [source,...mapCollection.filter(m=>m!==source)].forEach(m=>{
        const row=document.createElement('label');row.className='cp-row';
        row.innerHTML='<input type="radio" name="cp-map"><span></span>';
        const input=row.querySelector('input');input.value=m.id;input.checked=m===source;
        row.querySelector('span').textContent=m.name.replace(/\.[^/.]+$/,'')+(m===source?' (peta asal)':'')+(m.isActive?'':' • tidak aktif');
        list.appendChild(row);
    });
    copyDlg.classList.add('active');
    return new Promise(resolve=>{
        const done=v=>{copyDlg.classList.remove('active');resolve(v);};
        copyDlg.querySelector('#cp-ok').onclick=()=>{const id=copyDlg.querySelector('input[name=cp-map]:checked').value;done(mapCollection.find(m=>m.id===id)||null);};
        copyDlg.querySelector('#cp-cancel').onclick=()=>done(null);
    });
}
window.copyToFeatures=async function(layer,f){
    const source=mapCollection.find(m=>m.id===layer.mapId);if(!source)return;
    const md=await pickCopyTarget(source);if(!md)return;
    const s=layer.styleOf(f),note=fieldText(f)||'',now=new Date().toISOString();
    const base=f.name||(f.type===0?'Titik':f.type===1?'Garis':'Poligon');
    let text;
    if(f.type===0){
        const p=unproject(f.xy[0],f.xy[1]),props={name:base,note,timestamp:now};
        if(s.icon&&POINT_TYPES[s.icon])props.pointType=s.icon;
        md.geojson=md.geojson||{type:'FeatureCollection',features:[]};
        md.geojson.features.push({type:'Feature',geometry:{type:'Point',coordinates:[p.lng,p.lat]},properties:props});
        text='titik';
    }else{
        let parts=ringsOf(f),holes=0;
        if(f.type===1)parts=parts.filter(r=>r.length>=2);
        else{
            const all=parts;
            parts=all.filter((r,i)=>!all.some((o,j)=>j!==i&&pointInRing(r[0],o)));   // cincin di dalam cincin lain = lubang
            holes=all.length-parts.length;
            parts=parts.map(r=>{const a=r[0],b=r[r.length-1];return a[0]===b[0]&&a[1]===b[1]?r.slice(0,-1):r;}).filter(r=>r.length>=3);
        }
        if(!parts.length)return showNotification('⚠️ Tidak ada bentuk yang bisa disalin',3000);
        const style={color:s.color,weight:s.weight,opacity:s.stroke===false?0:s.opacity,fillColor:s.fillColor||s.color,fillOpacity:f.type===2&&s.fill!==false?s.fillOpacity:0};
        md.shapes=md.shapes||[];
        parts.forEach((coords,i)=>md.shapes.push({type:f.type===1?'line':'polygon',name:base+(parts.length>1?' ('+(i+1)+'/'+parts.length+')':''),note,created:now,coords,style:Object.assign({},style)}));
        text=(f.type===1?'garis':'poligon')+(parts.length>1?' ('+parts.length+' bagian)':'')+(holes?' — '+holes+' lubang tidak ikut disalin':'');
    }
    try{await saveMapToDB(md);}catch(e){return alert('Gagal menyalin: '+e.message);}
    refreshActivePointsLayer();renderPointsView();
    showNotification('📋 Disalin ke Map Features ('+md.name.replace(/\.[^/.]+$/,'')+'): '+text,4500);
};

// Poligon: tombol salin di jendela gaya bawaan
(function(){
    const modalEl=document.getElementById('polygon-style-modal'),actions=modalEl&&modalEl.querySelector('.polygon-style-actions');
    if(!actions)return;
    const btn=document.createElement('button');
    btn.type='button';btn.className='add-btn';btn.id='polygon-copy-btn';btn.textContent='📋 Salin ke Features';
    btn.onclick=()=>{
        const t=polygonStyleTarget;if(!t||!t.layer._srcFeature)return;
        const {_srcLayer:layer,_srcFeature:f}=t.layer;
        closePolygonStyleModal();copyToFeatures(layer,f);
    };
    actions.prepend(btn);
    const baseOpen=window.openPolygonStyleModal;
    window.openPolygonStyleModal=function(layer){
        baseOpen.apply(this,arguments);
        btn.style.display=layer&&layer._srcFeature?'':'none';
    };
})();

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
'<button class="action-btn" id="fs-copy" style="width:100%">📋 Salin ke Map Features</button>'+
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
$('copy').onclick=()=>{const {layer,f}=ctx;close();copyToFeatures(layer,f);};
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
