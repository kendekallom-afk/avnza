// ===== Export (jendela pilihan) dan cadangan/pemulihan per peta =====
(function(){
const FORMAT='mmaps-backup',VERSION=1;
const BIG=['id','fileData','webpData','imageData','webPData','tilesData','geojson','shapes','polygonStyles','allStyles','isActive'];
const stamp=()=>{const d=new Date(),p=n=>String(n).padStart(2,'0');return d.getFullYear()+p(d.getMonth()+1)+p(d.getDate())+'-'+p(d.getHours())+p(d.getMinutes());};
const toBlob=v=>v instanceof Blob?v:(v instanceof ArrayBuffer||ArrayBuffer.isView(v))?new Blob([v]):null;
const photoIdsOf=md=>[...new Set((md.geojson?.features||[]).flatMap(f=>getPhotoIds(f)))];
const ext={kml:'kml',kmz:'kmz',shp:'zip'};

// ----- Jendela Export -----
const OPTIONS=[
    ['txt','TXT','Daftar titik (teks)'],
    ['csv','CSV','Daftar titik (tabel)'],
    ['kml','KML','Pilih: titik, garis, dan/atau poligon'],
    ['kmz','KMZ + Foto','Titik, garis, poligon, dan foto'],
    ['shp','SHP (zip)','Untuk GIS: titik, garis, poligon'],
    ['gpx','GPX','Waypoint dan jejak untuk GPS'],
    ['backup','Backup seluruh peta (zip)','Peta asli + semua catatan dan foto. Bisa dipulihkan dengan Import']
];
const dialog=document.createElement('div');
dialog.className='modal-overlay';dialog.style.zIndex=3150;
dialog.innerHTML='<div class="modal-content shape-form"><div class="modal-header"><span>Export</span></div><small id="ex-map"></small><div id="ex-list"></div><div id="ex-kml"></div>'+
'<div class="sh-buttons"><button class="action-btn" id="ex-cancel">Batal</button><button class="add-btn" id="ex-go">Export</button></div></div>';
document.body.appendChild(dialog);
document.head.appendChild(Object.assign(document.createElement('style'),{textContent:
'#ex-kml{display:none;margin:2px 0 4px 28px;padding:8px 10px;background:#f4f4f4;border-radius:6px}#ex-kml b{display:block;font-weight:500;font-size:13px;margin-bottom:4px}#ex-kml label{display:flex!important;flex-direction:row!important;align-items:center;gap:8px;padding:3px 0}#ex-kml input{margin:0}#ex-kml label.off{color:#aaa}#ex-list{display:flex;flex-direction:column;gap:2px}.ex-row{display:flex!important;flex-direction:row!important;align-items:flex-start;gap:10px;padding:8px 4px;border-bottom:1px solid #eee}.ex-row input{margin:3px 0 0}.ex-row b{display:block;font-weight:500}.ex-row small{color:#777}'}));
let chosen='kmz';
try{chosen=localStorage.getItem('mmaps-export-choice')||'kmz';}catch(e){}
function renderList(){
    dialog.querySelector('#ex-list').innerHTML='';
    OPTIONS.forEach(([key,label,desc])=>{
        const row=document.createElement('label');row.className='ex-row';
        row.innerHTML='<input type="radio" name="ex-format"><span><b></b><small></small></span>';
        row.querySelector('input').value=key;row.querySelector('input').checked=key===chosen;
        row.querySelector('b').textContent=label;row.querySelector('small').textContent=desc;
        dialog.querySelector('#ex-list').appendChild(row);
    });
}
// ----- Pilihan jenis untuk KML -----
const KML_KINDS=[['points','Titik'],['lines','Garis & jejak'],['polygons','Poligon']];
let kmlKinds={points:true,lines:false,polygons:false};
try{kmlKinds=Object.assign(kmlKinds,JSON.parse(localStorage.getItem('mmaps-export-kml')||'{}'));}catch(e){}
function kmlCounts(md){
    const shapes=md.shapes||[];
    return{points:(md.geojson?.features||[]).filter(f=>f.geometry?.type==='Point').length,
        lines:shapes.filter(s=>s.type==='line').length,polygons:shapes.filter(s=>s.type==='polygon').length};
}
function renderKinds(){
    const md=getActiveMap(),box=dialog.querySelector('#ex-kml'),counts=md?kmlCounts(md):{};
    box.innerHTML='<b>Yang diexport:</b>';
    KML_KINDS.forEach(([key,label])=>{
        const row=document.createElement('label'),n=counts[key]||0;
        row.className=n?'':'off';
        row.innerHTML='<input type="checkbox"><span></span>';
        const input=row.querySelector('input');
        input.dataset.kind=key;input.disabled=!n;input.checked=!!n&&!!kmlKinds[key];
        row.querySelector('span').textContent=label+' ('+n+')';
        box.appendChild(row);
    });
    box.style.display=(dialog.querySelector('input[name=ex-format]:checked')?.value==='kml')?'block':'none';
}
dialog.addEventListener('change',e=>{if(e.target.name==='ex-format')renderKinds();});
window.openExportDialog=function(){
    const md=getActiveMap();
    if(!md)return alert('Aktifkan peta terlebih dahulu.');
    dialog.querySelector('#ex-map').textContent='Peta: '+md.name;
    if(!OPTIONS.some(o=>o[0]===chosen))chosen='kmz';
    renderList();renderKinds();dialog.classList.add('active');
};
dialog.querySelector('#ex-cancel').onclick=()=>dialog.classList.remove('active');
dialog.querySelector('#ex-go').onclick=()=>{
    const pick=dialog.querySelector('input[name=ex-format]:checked');if(!pick)return;
    chosen=pick.value;try{localStorage.setItem('mmaps-export-choice',chosen);}catch(e){}
    dialog.classList.remove('active');
    if(chosen==='kml'){
        const kinds={};dialog.querySelectorAll('#ex-kml input').forEach(i=>{kinds[i.dataset.kind]=i.checked;});
        if(!Object.values(kinds).some(Boolean)){dialog.classList.add('active');return alert('Pilih minimal satu: titik, garis, atau poligon.');}
        kmlKinds=Object.assign(kmlKinds,kinds);try{localStorage.setItem('mmaps-export-kml',JSON.stringify(kmlKinds));}catch(e){}
        return exportKml(kinds);
    }
    if(chosen==='backup')exportBackup();
    else if(chosen==='kmz'||chosen==='shp')exportPackage(chosen);
    else if(chosen==='gpx')exportGPX();
    else exportPoints(chosen);
};

// ----- Ekspor KML sesuai jenis yang dipilih -----
function exportKml(kinds){
    const md=getActiveMap();if(!md)return alert('Aktifkan peta terlebih dahulu.');
    const counts=kmlCounts(md),shapes=md.shapes||[];
    let body='';const parts=[];
    if(kinds.points&&counts.points){
        (md.geojson.features||[]).filter(f=>f.geometry?.type==='Point').forEach(f=>{
            const p=f.properties||{},[lon,lat]=f.geometry.coordinates,jenis=POINT_TYPES[p.pointType]?.label;
            const desc=[p.note,jenis&&'Jenis: '+jenis].filter(Boolean).join(' | ');
            body+='<Placemark><name>'+esc(p.name||'Titik')+'</name>'+(desc?'<description>'+esc(desc)+'</description>':'')+'<Point><coordinates>'+lon+','+lat+'</coordinates></Point></Placemark>\n';
        });
        parts.push('titik');
    }
    if(kinds.lines&&counts.lines){body+=shapesKml({shapes:shapes.filter(s=>s.type==='line')})+'\n';parts.push('garis');}
    if(kinds.polygons&&counts.polygons){body+=shapesKml({shapes:shapes.filter(s=>s.type==='polygon')})+'\n';parts.push('poligon');}
    if(!parts.length)return alert('Tidak ada data untuk jenis yang dipilih.');
    const xml='<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n<Document>\n<name>'+esc(md.name)+'</name>\n'+body+'</Document>\n</kml>\n';
    saveFile(new Blob([xml],{type:'application/vnd.google-earth.kml+xml;charset=utf-8'}),safeName(md.name.replace(/\.[^.]+$/,''))+'_'+parts.join('-')+'.kml');
    const skipped=KML_KINDS.filter(([k])=>kinds[k]&&!counts[k]).map(([,l])=>l);
    showNotification('✅ KML diexport: '+parts.join(', ')+(skipped.length?' (tidak ada: '+skipped.join(', ').toLowerCase()+')':''),4500);
}
window.exportKml=exportKml;

// ----- Cadangan -----
async function readPhoto(id){
    const url=await getPhotoBlobUrl(id);
    if(!url||url==='NEED_PERMISSION')return null;
    try{return await (await fetch(url)).blob();}finally{URL.revokeObjectURL(url);}
}
async function exportBackup(){
    const md=getActiveMap();if(!md)return alert('Aktifkan peta terlebih dahulu.');
    const zip=new JSZip(),files=[],photos={};
    const put=(path,data,role,compress)=>{
        zip.file(path,data,{compression:compress?'DEFLATE':'STORE'});
        files.push({path,role,size:data.size??data.length??0});
    };
    try{
        showConversionProgress('Backup '+md.name,3);
        // 1. peta asli dan hasil konversinya
        const source={};
        const original=toBlob(md.fileData);
        if(original){
            source.file='sumber/peta-asli.'+(ext[md.type]||'pdf');
            put(source.file,original,'peta-asli',md.type==='kml');
        }
        const webp=[md.webpData,md.imageData,md.webPData,md.tilesData].map(toBlob).find(b=>b&&b.size);
        if(webp){source.webp='sumber/peta.webp';put(source.webp,webp,'peta-webp',false);}
        if(!source.file&&!source.webp)throw new Error('File peta asli tidak ditemukan di penyimpanan.');
        // 2. foto
        const ids=photoIdsOf(md);let missing=0;
        for(let i=0;i<ids.length;i++){
            showConversionProgress('Backup foto '+(i+1)+'/'+ids.length,5+Math.round(i/Math.max(1,ids.length)*55));
            const blob=await readPhoto(ids[i]);
            if(!blob){missing++;continue;}
            const path='foto/foto-'+String(i+1).padStart(4,'0')+'.jpg';
            put(path,blob,'foto',false);photos[ids[i]]=path;
        }
        // 3. catatan peta (titik, garis, poligon, gaya)
        const notes={points:md.geojson||{type:'FeatureCollection',features:[]},shapes:md.shapes||[],polygonStyles:md.polygonStyles||{},allStyles:md.allStyles||{}};
        const notesText=JSON.stringify(notes);
        put('catatan.json',new Blob([notesText]),'catatan',true);
        // 4. informasi cadangan
        const meta={};
        Object.keys(md).filter(k=>!BIG.includes(k)).forEach(k=>{const v=md[k];if(typeof v==='function'||toBlob(v))return;try{meta[k]=JSON.parse(JSON.stringify(v));}catch(e){}});
        const manifest={format:FORMAT,formatVersion:VERSION,app:'mMaps PWA',createdAt:new Date().toISOString(),
            map:{name:md.name,type:md.type,originalId:md.id,hadTilesData:!!md.tilesData,meta},
            source,photos,
            counts:{points:(notes.points.features||[]).length,shapes:notes.shapes.length,photos:Object.keys(photos).length,photosMissing:missing},
            files};
        zip.file('manifest.json',JSON.stringify(manifest,null,2),{compression:'DEFLATE'});
        zip.file('BACA-SAYA.txt',[
            'CADANGAN PETA mMaps',
            '',
            'Peta   : '+md.name+' ('+md.type+')',
            'Dibuat : '+manifest.createdAt,
            'Titik  : '+manifest.counts.points+' | Garis/poligon/jejak: '+manifest.counts.shapes+' | Foto: '+manifest.counts.photos,
            '',
            'Isi:',
            '  manifest.json  informasi cadangan (dibaca oleh tombol Import)',
            '  catatan.json   titik, garis, poligon, jejak, dan gayanya',
            '  sumber/        file peta asli (dan hasil konversi GeoPDF bila ada)',
            '  foto/          foto lapangan yang melekat pada peta',
            '',
            'Untuk memulihkan: buka Kelola Titik > Import, lalu pilih file zip ini.',
            'Jangan mengubah isi atau nama file di dalam zip.'
        ].join('\r\n'));
        const out=await zip.generateAsync({type:'blob',streamFiles:true},m=>showConversionProgress('Membuat zip',60+Math.round(m.percent*0.4)));
        saveFile(out,safeName(md.name.replace(/\.[^.]+$/,''))+'_backup_'+stamp()+'.zip');
        showConversionProgress('Backup',100);
        showNotification(missing?'⚠️ Backup selesai, '+missing+' foto tidak terbaca':'✅ Backup selesai ('+Math.round(out.size/1048576*10)/10+' MB)',5000);
    }catch(e){console.error(e);alert('Backup gagal: '+e.message);}
}
window.exportBackup=exportBackup;

// ----- Pemulihan -----
const randomId=p=>p+'_'+Date.now()+'_'+Math.random().toString(36).substr(2,5);
function uniqueName(name){
    if(!mapCollection.some(m=>m.name===name))return name;
    const m=name.match(/^(.*?)(\.[^.]+)?$/);
    for(let n=1;;n++){const c=m[1]+' (pulih'+(n>1?' '+n:'')+')'+(m[2]||'');if(!mapCollection.some(x=>x.name===c))return c;}
}
async function restoreBackup(file){
    let zip;
    try{zip=await JSZip.loadAsync(file);}catch(e){return alert('File ini bukan zip yang valid.');}
    const mf=zip.file('manifest.json');
    if(!mf)return alert('Bukan file cadangan mMaps: manifest.json tidak ditemukan.');
    let manifest,notes;
    try{manifest=JSON.parse(await mf.async('string'));}catch(e){return alert('manifest.json rusak dan tidak terbaca.');}
    if(manifest.format!==FORMAT)return alert('Bukan file cadangan mMaps.');
    if(manifest.formatVersion>VERSION)return alert('Cadangan ini dibuat oleh versi aplikasi yang lebih baru. Perbarui aplikasi dulu.');
    try{notes=JSON.parse(await zip.file('catatan.json').async('string'));}catch(e){return alert('catatan.json tidak ada atau rusak.');}
    const src=manifest.source||{};
    for(const p of [src.file,src.webp].filter(Boolean))if(!zip.file(p))return alert('File peta di dalam cadangan hilang: '+p);
    const photoMap=manifest.photos||{},lostPhotos=Object.values(photoMap).filter(p=>!zip.file(p)).length;
    const c=manifest.counts||{};
    const name=uniqueName(manifest.map.name||'Peta pulih');
    if(!confirm('Pulihkan peta "'+name+'"?\n\nTipe: '+manifest.map.type+'\nTitik: '+(c.points??'?')+'   Garis/poligon/jejak: '+(c.shapes??'?')+'   Foto: '+(c.photos??'?')+
        (lostPhotos?'\n\n⚠️ '+lostPhotos+' foto tidak ada di dalam zip.':'')+'\n\nPeta ini ditambahkan sebagai peta baru, peta yang sudah ada tidak diubah.'))return;
    const savedPhotos=[];
    try{
        showConversionProgress('Memulihkan '+name,5);
        const md=Object.assign({},manifest.map.meta||{});
        md.id=randomId('map');md.name=name;md.type=manifest.map.type;md.isActive=false;md.restoredAt=new Date().toISOString();
        if(src.file){const blob=await zip.file(src.file).async('blob');md.fileData=md.type==='webp_json'?await blob.arrayBuffer():blob;}
        if(src.webp){md.webpData=await zip.file(src.webp).async('arraybuffer');if(manifest.map.hadTilesData)md.tilesData=md.webpData;}
        // foto: simpan ke penyimpanan aplikasi dengan id baru
        const idMap={},entries=Object.entries(photoMap);
        for(let i=0;i<entries.length;i++){
            const [oldId,path]=entries[i],f=zip.file(path);if(!f)continue;
            showConversionProgress('Memulihkan foto '+(i+1)+'/'+entries.length,10+Math.round(i/Math.max(1,entries.length)*80));
            const blob=await f.async('blob'),newId=randomId('photo');
            await savePhotoToDB({id:newId,blob,created:new Date().toISOString(),originalName:'',size:blob.size});
            savedPhotos.push(newId);idMap[oldId]=newId;
        }
        const features=(notes.points&&notes.points.features)||[];
        features.forEach(feat=>{
            const p=feat.properties=feat.properties||{};
            const ids=getPhotoIds(feat).map(id=>idMap[id]).filter(Boolean);
            delete p.photoId;
            if(ids.length)p.photoIds=ids;else delete p.photoIds;
            if(p.photoMeta){const m={};Object.entries(p.photoMeta).forEach(([k,v])=>{if(idMap[k])m[idMap[k]]=v;});p.photoMeta=m;}
        });
        md.geojson={type:'FeatureCollection',features};
        md.shapes=notes.shapes||[];md.polygonStyles=notes.polygonStyles||{};md.allStyles=notes.allStyles||{};
        await saveMapToDB(md);
        mapCollection.push(md);
        renderLibraryContent();renderPointsView();
        showConversionProgress('Memulihkan',100);
        showNotification('✅ Peta dipulihkan: '+name+'. Aktifkan dari Maps Library.',6000);
    }catch(e){
        console.error(e);
        for(const id of savedPhotos)await deletePhotoQuiet(id);   // batalkan foto setengah jadi
        alert('Pemulihan gagal: '+e.message);
    }
}
window.importBackup=function(){
    const input=document.createElement('input');
    input.type='file';input.accept='.zip,application/zip,application/x-zip-compressed';
    input.onchange=e=>{const f=e.target.files&&e.target.files[0];if(f)restoreBackup(f);};
    input.click();
};
})();
