// ===== Pengaturan titik, geotag foto, unduh/bagikan, ekspor KMZ & SHP =====
const CFG_KEY='mmaps-cfg';
const TAG_FIELDS={name:'Nama titik',coord:'Koordinat',heading:'Arah kompas',alt:'Ketinggian',time:'Waktu',address:'Alamat (perlu online)'};
let cfg={types:null,def:'umum',tagOn:true,fields:{name:true,coord:true,heading:true,alt:true,time:true,address:true}};
try{cfg=Object.assign(cfg,JSON.parse(localStorage.getItem(CFG_KEY)||'{}'));}catch(e){}
function saveCfg(){try{localStorage.setItem(CFG_KEY,JSON.stringify(cfg));}catch(e){showNotification('⚠️ Pengaturan gagal disimpan');}}
function applyTypes(){if(!cfg.types)return;Object.keys(POINT_TYPES).forEach(k=>delete POINT_TYPES[k]);Object.assign(POINT_TYPES,cfg.types);}
// Pin bawaan lama ditambahkan sekali, termasuk bila jenis sudah pernah diubah
const OLD_PINS={pinmerah:{label:'Pin Merah',emoji:'pin',color:'#e53935'},pinbiru:{label:'Pin Biru',emoji:'pin',color:'#1565c0'}};
if(cfg.types){if(!cfg.pinsAdded)cfg.types=Object.assign({},OLD_PINS,cfg.types);}
else Object.assign(POINT_TYPES,OLD_PINS);
cfg.pinsAdded=true;
applyTypes();
const ICONS=['pin','📍','📌','🚩','🏁','⭐','❌','✅','⚠️','🌳','🌴','🌾','🌱','🪵','🏠','🏛️','🏢','🏫','🕌','⛪','🏭','⛺','🚧','🛣️','🌉','💧','🌊','⛰️','🔥','📷','🚗','🏍️','🚤','🐄','🐟','⚡','🗼','🪨','⚰️'];
const iconName=e=>e==='pin'?'Pin':e;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');

// ----- Pengaturan -----
function renderExtraSettings(){
    const box=document.getElementById('extra-settings');
    box.innerHTML='<span class="setting-label">Style Titik:</span>'+
        Object.entries(POINT_TYPES).map(([k,t])=>'<div class="type-row" data-k="'+esc(k)+'"><select class="t-emoji">'+[...new Set([t.emoji,...ICONS])].map(e=>'<option value="'+esc(e)+'"'+(e===t.emoji?' selected':'')+'>'+esc(iconName(e))+'</option>').join('')+'</select><input class="t-label" value="'+esc(t.label)+'"><input type="color" value="'+esc(t.color)+'"><button type="button" class="t-del">✕</button></div>').join('')+
        '<button type="button" class="add-btn" id="t-add">+ Jenis baru</button>'+
        '<span class="setting-label">Jenis default titik baru:</span><select id="t-def">'+Object.entries(POINT_TYPES).map(([k,t])=>'<option value="'+esc(k)+'"'+(k===cfg.def?' selected':'')+'>'+esc((t.emoji==='pin'?'📍':t.emoji)+' '+t.label)+'</option>').join('')+'</select>'+
        '<span class="setting-label">Geotag Foto:</span><label><input type="checkbox" data-f="tagOn"'+(cfg.tagOn?' checked':'')+'> Pasang tag secara default</label>'+
        Object.entries(TAG_FIELDS).map(([k,l])=>'<label><input type="checkbox" data-f="'+k+'"'+(cfg.fields[k]?' checked':'')+'> '+l+'</label>').join('');
}
function readTypes(){
    const types={};
    document.querySelectorAll('.type-row').forEach(r=>{
        const emoji=r.querySelector('select'),[label,color]=r.querySelectorAll('input');
        types[r.dataset.k]={emoji:emoji.value||'📍',label:label.value.trim()||'Tanpa nama',color:color.value};
    });
    cfg.types=types;applyTypes();saveCfg();refreshActivePointsLayer();renderPointsView();
}
document.getElementById('extra-settings').addEventListener('change',e=>{
    const f=e.target.dataset.f;
    if(f){if(f==='tagOn')cfg.tagOn=e.target.checked;else cfg.fields[f]=e.target.checked;saveCfg();}
    else if(e.target.id==='t-def'){cfg.def=e.target.value;saveCfg();}
    else{readTypes();renderExtraSettings();}
});
document.getElementById('extra-settings').addEventListener('click',e=>{
    if(e.target.id==='t-add'){cfg.types=Object.assign({},POINT_TYPES,{['t'+Date.now()]:{emoji:'📌',label:'Jenis baru',color:'#00897b'}});}
    else if(e.target.className==='t-del'){
        if(Object.keys(POINT_TYPES).length<2||!confirm('Hapus jenis ini?'))return;
        cfg.types=Object.assign({},POINT_TYPES);delete cfg.types[e.target.parentNode.dataset.k];
    }else return;
    applyTypes();saveCfg();renderExtraSettings();refreshActivePointsLayer();renderPointsView();
});
const baseOpenSettings=window.openAppSettings;
window.openAppSettings=function(){renderExtraSettings();baseOpenSettings();};

// Titik baru memakai jenis default
['addWaypointAtReticle','addPointFromCrosshair'].forEach(fn=>{
    const base=window[fn];
    window[fn]=function(){
        const am=getActiveMap(),before=am?.geojson?.features?.length||0;
        base();
        const list=am?.geojson?.features||[];
        if(list.length>before&&POINT_TYPES[cfg.def]){
            list[list.length-1].properties.pointType=cfg.def;
            saveMapToDB(am).then(()=>{refreshActivePointsLayer();renderPointsView();});
        }
    };
});

// ----- Data geotag direkam saat foto diambil -----
let shot=null;
const baseCapture=window.triggerPhotoCapture,baseGallery=window.triggerPhotoGallery,baseSetIds=window.setPhotoIds;
window.triggerPhotoCapture=function(){
    const p=window._lastPos,fresh=p&&Date.now()-p.timestamp<60000;
    shot={time:new Date().toISOString(),heading:lastHeading};
    if(fresh)Object.assign(shot,{lat:p.coords.latitude,lon:p.coords.longitude,alt:p.coords.altitude});
    return baseCapture();
};
window.triggerPhotoGallery=function(){shot=null;return baseGallery();};
window.setPhotoIds=function(f,ids){
    const old=getPhotoIds(f);
    baseSetIds(f,ids);
    const meta=f.properties.photoMeta||{};
    ids.filter(id=>!old.includes(id)).forEach(id=>meta[id]=Object.assign({},shot));
    Object.keys(meta).forEach(id=>{if(!ids.includes(id))delete meta[id];});
    f.properties.photoMeta=meta;
};

async function getAddress(lat,lon){
    if(!navigator.onLine)return '';
    try{
        const ctl=new AbortController();setTimeout(()=>ctl.abort(),6000);
        const r=await fetch('https://nominatim.openstreetmap.org/reverse?format=jsonv2&accept-language=id&lat='+lat+'&lon='+lon,{signal:ctl.signal});
        const a=(await r.json()).address||{};
        return [...new Set([a.village||a.suburb||a.hamlet,a.city_district||a.municipality||a.town,a.county||a.city,a.state].filter(Boolean))].join(', ');
    }catch(e){return '';}
}
async function photoBlob(id){
    const url=await getPhotoBlobUrl(id);
    if(!url||url==='NEED_PERMISSION')return null;
    const blob=await (await fetch(url)).blob();URL.revokeObjectURL(url);return blob;
}
// Foto asli tidak diubah: tag digambar pada salinan.
async function tagPhoto(blob,f,id,am){
    const m=f.properties.photoMeta?.[id]||{},[plon,plat]=f.geometry.coordinates;
    const lat=m.lat??plat,lon=m.lon??plon,lines=[],on=cfg.fields;
    if(on.name&&f.properties.name)lines.push(f.properties.name);
    if(on.coord)lines.push(formatCoord(lat,lon).join(', ')+(m.lat==null?' (titik)':''));
    if(on.heading&&m.heading!=null)lines.push('Arah: '+Math.round(m.heading)%360+'°');
    if(on.alt&&m.alt!=null)lines.push('Ketinggian: '+Math.round(m.alt)+' m');
    if(on.time&&m.time)lines.push(formatTanggal(new Date(m.time)));
    if(on.address){
        if(!m.address){
            m.address=await getAddress(lat,lon);
            if(m.address){(f.properties.photoMeta=f.properties.photoMeta||{})[id]=m;await saveMapToDB(am);}
        }
        if(m.address)lines.push(m.address);
    }
    if(!lines.length)return blob;
    const img=await createImageBitmap(blob),c=document.createElement('canvas');
    c.width=img.width;c.height=img.height;
    const x=c.getContext('2d');x.drawImage(img,0,0);
    const size=Math.max(12,Math.round(Math.min(c.width,c.height)/32)),pad=size/2,h=lines.length*size*1.3+pad*2;
    x.fillStyle='rgba(0,0,0,0.55)';x.fillRect(0,c.height-h,c.width,h);
    x.fillStyle='#fff';x.font=size+'px sans-serif';x.textBaseline='top';
    lines.forEach((t,i)=>x.fillText(t,pad,c.height-h+pad+i*size*1.3,c.width-pad*2));
    return new Promise(res=>c.toBlob(res,'image/jpeg',0.9));
}
const isTagged=(f,id)=>f.properties.photoMeta?.[id]?.tag??cfg.tagOn;
async function outputPhoto(f,id,am){
    const blob=await photoBlob(id);
    return blob&&isTagged(f,id)?tagPhoto(blob,f,id,am):blob;
}

// ----- Lightbox: tag, unduh, bagikan -----
let viewFile=null,viewSeq=0;
function findPhoto(id){const am=getActiveMap();return{am,f:am?.geojson?.features.find(x=>getPhotoIds(x).includes(id))};}
const baseLightbox=window.openPhotoLightbox;
window.openPhotoLightbox=async function(ids,index=0){
    const seq=++viewSeq;viewFile=null;
    await baseLightbox(ids,index);
    const id=lightboxIds[lightboxIndex],{am,f}=findPhoto(id);
    if(!f||seq!==viewSeq)return;
    document.getElementById('lb-tag').textContent=isTagged(f,id)?'🏷️ Lepas tag':'🏷️ Pasang tag';
    const blob=await outputPhoto(f,id,am);
    if(!blob||seq!==viewSeq)return;
    viewFile=new File([blob],safeName(f.properties.name)+'_'+(lightboxIndex+1)+'.jpg',{type:'image/jpeg'});
    URL.revokeObjectURL(lightboxObjectUrl);
    lightboxObjectUrl=URL.createObjectURL(blob);
    document.getElementById('photo-lightbox-img').src=lightboxObjectUrl;
};
const safeName=n=>String(n||'titik').replace(/[^\p{L}\p{N}_-]+/gu,'_').slice(0,40);
async function togglePhotoTag(){
    const id=lightboxIds[lightboxIndex],{am,f}=findPhoto(id);if(!f)return;
    const meta=f.properties.photoMeta=f.properties.photoMeta||{};
    meta[id]=Object.assign({},meta[id],{tag:!isTagged(f,id)});
    await saveMapToDB(am);openPhotoLightbox(lightboxIds,lightboxIndex);
}
function saveFile(blob,name){
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;
    document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}
function downloadPhoto(){if(viewFile)saveFile(viewFile,viewFile.name);else showNotification('⏳ Foto sedang disiapkan');}
async function sharePhoto(){
    if(!viewFile)return showNotification('⏳ Foto sedang disiapkan');
    if(!navigator.canShare?.({files:[viewFile]}))return showNotification('⚠️ Browser ini tidak bisa berbagi file, pakai Unduh');
    try{await navigator.share({files:[viewFile]});}catch(e){if(e.name!=='AbortError')showNotification('⚠️ Gagal berbagi');}
}

// ----- Ekspor KMZ dan SHP -----
const POINT_COLS=[['NAMA',100],['JENIS',40],['CATATAN',254],['WAKTU',30],['LAT',20],['LON',20],['FOTO',254]];
const SHAPE_COLS=[['NAMA',100],['CATATAN',254],['WAKTU',30],['PANJANG_M',20],['LUAS_HA',20]];
// type: 1 titik, 3 garis, 5 poligon
function shapefile(rows,type=1,cols=POINT_COLS){
    const enc=new TextEncoder(),n=rows.length;
    const sizes=rows.map(r=>type===1?20:48+r.xy.length*16),total=sizes.reduce((a,b)=>a+b+8,100);
    const shp=new DataView(new ArrayBuffer(total)),shx=new DataView(new ArrayBuffer(100+n*8));
    const bbox=pts=>[Math.min(...pts.map(c=>c[0])),Math.min(...pts.map(c=>c[1])),Math.max(...pts.map(c=>c[0])),Math.max(...pts.map(c=>c[1]))];
    const box=bbox(rows.flatMap(r=>type===1?[[r.lon,r.lat]]:r.xy));
    [shp,shx].forEach(v=>{v.setInt32(0,9994);v.setInt32(24,v.byteLength/2);v.setInt32(28,1000,true);v.setInt32(32,type,true);box.forEach((b,i)=>v.setFloat64(36+i*8,b,true));});
    let o=100;
    rows.forEach((r,i)=>{
        shp.setInt32(o,i+1);shp.setInt32(o+4,sizes[i]/2);shp.setInt32(o+8,type,true);
        if(type===1){shp.setFloat64(o+12,r.lon,true);shp.setFloat64(o+20,r.lat,true);}
        else{
            bbox(r.xy).forEach((b,k)=>shp.setFloat64(o+12+k*8,b,true));
            shp.setInt32(o+44,1,true);shp.setInt32(o+48,r.xy.length,true);shp.setInt32(o+52,0,true);
            r.xy.forEach((c,k)=>{shp.setFloat64(o+56+k*16,c[0],true);shp.setFloat64(o+64+k*16,c[1],true);});
        }
        shx.setInt32(100+i*8,o/2);shx.setInt32(104+i*8,sizes[i]/2);o+=sizes[i]+8;
    });
    const head=33+cols.length*32,len=1+cols.reduce((s,c)=>s+c[1],0);
    const dbf=new Uint8Array(head+n*len+1),dv=new DataView(dbf.buffer),now=new Date();
    dbf.set([3,now.getFullYear()-1900,now.getMonth()+1,now.getDate()]);
    dv.setUint32(4,n,true);dv.setUint16(8,head,true);dv.setUint16(10,len,true);
    cols.forEach(([name,w],i)=>{const o=32+i*32;dbf.set(enc.encode(name),o);dbf[o+11]=67;dbf[o+16]=w;});
    dbf[head-1]=13;
    dbf.fill(32,head);
    rows.forEach((r,i)=>{
        let o=head+i*len+1;
        cols.forEach(([name,w])=>{
            let used=0;
            for(const ch of String(r[name]??r[name.toLowerCase()]??'')){
                const b=enc.encode(ch);if(used+b.length>w)break;
                dbf.set(b,o+used);used+=b.length;
            }
            o+=w;
        });
    });
    dbf[dbf.length-1]=26;
    return{shp:shp.buffer,shx:shx.buffer,dbf,cpg:'UTF-8',prj:'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["Degree",0.0174532925199433]]'};
}
async function exportPackage(format){
    const am=getActiveMap();if(!am)return alert('Aktifkan peta terlebih dahulu.');
    const points=(am.geojson?.features||[]).filter(f=>f.geometry?.type==='Point');
    if(!points.length&&!am.shapes?.length)return alert('Tidak ada data.');
    const zip=new JSZip(),base=safeName(am.name.replace(/\.[^.]+$/,'')),rows=[];
    let marks='',missing=0;
    try{
        for(let i=0;i<points.length;i++){
            showNotification('⏳ Mengekspor titik '+(i+1)+'/'+points.length,0);
            const f=points[i],p=f.properties||(f.properties={}),[lon,lat]=f.geometry.coordinates,files=[];
            const ids=getPhotoIds(f);
            for(let j=0;j<ids.length;j++){
                const blob=await outputPhoto(f,ids[j],am);
                if(!blob){missing++;continue;}
                const path='foto/'+(i+1)+'_'+safeName(p.name)+'_'+(j+1)+'.jpg';
                zip.file(path,blob);files.push(path);
            }
            const jenis=POINT_TYPES[p.pointType]?.label||'';
            rows.push({lon,lat,nama:p.name,jenis,catatan:p.note,waktu:p.timestamp,foto:files.join(';')});
            const html='<p>'+esc(p.note)+'</p><p>'+esc(jenis)+'</p>'+files.map(x=>'<img src="'+x+'" width="400"/>').join('');
            marks+='<Placemark><name>'+esc(p.name)+'</name><description><![CDATA['+html+']]></description><Point><coordinates>'+lon+','+lat+'</coordinates></Point></Placemark>';
        }
        if(format==='kmz')marks+=shapesKml(am);
        if(format==='kmz')zip.file('doc.kml','<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>'+esc(am.name)+'</name>'+marks+'</Document></kml>');
        else for(const [name,list,type,cols] of [['',rows,1,POINT_COLS],['_garis',shapeRows(am,'line'),3,SHAPE_COLS],['_poligon',shapeRows(am,'polygon'),5,SHAPE_COLS]]){
            if(list.length)Object.entries(shapefile(list,type,cols)).forEach(([ext,data])=>zip.file(base+name+'.'+ext,data));
        }
        saveFile(await zip.generateAsync({type:'blob',compression:'DEFLATE'}),base+(format==='kmz'?'.kmz':'_shp.zip'));
        showNotification(missing?'⚠️ Selesai, tetapi '+missing+' foto tidak terbaca':'✅ Ekspor selesai',5000);
    }catch(e){console.error(e);showNotification('❌ Ekspor gagal: '+e.message,6000);}
}

// ----- Ekspor GPX: titik -> waypoint, garis/jejak -> track, poligon -> track tertutup -----
function gpxTime(v){const d=new Date(v);return v&&!isNaN(d)?'<time>'+d.toISOString()+'</time>':'';}
function exportGPX(){
    const am=getActiveMap();if(!am)return alert('Aktifkan peta terlebih dahulu.');
    const points=(am.geojson?.features||[]).filter(f=>f.geometry?.type==='Point'),shapes=am.shapes||[];
    if(!points.length&&!shapes.length)return alert('Tidak ada data.');
    const pt=(tag,lat,lon,extra)=>'<'+tag+' lat="'+(+lat).toFixed(7)+'" lon="'+(+lon).toFixed(7)+'">'+extra+'</'+tag+'>';
    let xml='<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="mMaps" xmlns="http://www.topografix.com/GPX/1/1">\n<metadata><name>'+esc(am.name)+'</name><time>'+new Date().toISOString()+'</time></metadata>\n';
    points.forEach(f=>{
        const p=f.properties||{},[lon,lat]=f.geometry.coordinates,jenis=POINT_TYPES[p.pointType]?.label;
        xml+=pt('wpt',lat,lon,'<name>'+esc(p.name||'Titik')+'</name>'+(p.note?'<desc>'+esc(p.note)+'</desc>':'')+gpxTime(p.timestamp)+(jenis?'<type>'+esc(jenis)+'</type>':''))+'\n';
    });
    shapes.forEach(s=>{
        const ring=s.type==='polygon'?s.coords.concat([s.coords[0]]):s.coords;
        const note=(s.note||'')+(s.type==='polygon'?(s.note?' · ':'')+'Poligon (jalur tertutup)':'');
        xml+='<trk><name>'+esc(s.name)+'</name>'+(note?'<desc>'+esc(note)+'</desc>':'')+'<trkseg>'
            +ring.map((c,i)=>pt('trkpt',c[1],c[0],s.times?.[i]?gpxTime(s.times[i]):'')).join('')+'</trkseg></trk>\n';
    });
    xml+='</gpx>\n';
    saveFile(new Blob([xml],{type:'application/gpx+xml'}),safeName(am.name.replace(/\.[^.]+$/,''))+'.gpx');
    showNotification('✅ GPX diekspor: '+points.length+' waypoint, '+shapes.length+' jalur',4000);
}
