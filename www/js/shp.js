// ===== Impor shapefile (.zip): SHP + DBF + PRJ, gaya dari .lyrx =====
(function(){
const isZip=f=>/\.zip$/i.test(f.name||'');
const loading=new Set();

// Jalankan worker; kalau koordinat tidak diketahui, tanya sekali lalu ulangi.
function runWorker(md,blob,opts,onBatch){
    return new Promise((resolve,reject)=>{
        const worker=new Worker('js/shp-worker.js');
        worker.onerror=e=>{worker.terminate();reject(new Error(e.message||'Gagal memuat pembaca shapefile'));};
        worker.onmessage=async({data})=>{
            if(data.batch&&onBatch)onBatch(data.batch);
            if(data.progress!==undefined&&onBatch)showConversionProgress(md.name,data.progress*100);
            if(data.batch||(data.progress!==undefined&&!data.done))return;
            worker.terminate();
            if(data.needCrs){
                const answer=prompt('Sistem koordinat '+data.needCrs+' tidak diketahui (tidak ada file .prj).\nMasukkan kode EPSG, contoh:\n32750 = UTM 50S\n32650 = UTM 50N\n4326 = lintang-bujur WGS84','32750');
                if(!answer)return reject(new Error('Impor dibatalkan.'));
                md.crs=answer.trim();
                return runWorker(md,blob,Object.assign({},opts,{crs:md.crs}),onBatch).then(resolve,reject);
            }
            if(data.error)return reject(new Error(data.error));
            resolve(data);
        };
        worker.postMessage(Object.assign({blob},opts,md.crs?{crs:md.crs}:{}));
    });
}

// ----- Impor -----
async function importZip(file){
    showConversionProgress(file.name,10);
    const md={id:'map_'+Date.now()+'_'+Math.random().toString(36).substr(2,4),name:file.name,type:'shp',fileData:file,
        geojson:{type:'FeatureCollection',features:[]},created:new Date().toISOString(),isActive:false};
    const res=await runWorker(md,file,{probe:true});            // memastikan zip berisi shapefile
    md.layers=res.probe.layers;md.hasStyle=res.probe.lyrx;
    await saveMapToDB(md);mapCollection.push(md);
    showConversionProgress(file.name,100);
    if(res.probe.lyr&&!res.probe.lyrx)showNotification('⚠️ Hanya .lyrx yang didukung untuk gaya. File .lyr diabaikan.',6000);
    return md;
}
const baseProcess=window.processMapUploadFiles;
window.processMapUploadFiles=async function(files){
    const zips=files.filter(isZip),rest=files.filter(f=>!isZip(f));
    let res=rest.length?await baseProcess(rest):{ok:0,fail:0,maps:[]};
    res.maps=res.maps||[];
    for(const f of zips){
        try{const md=await importZip(f);res.maps.push(md);res.ok++;}
        catch(err){res.fail++;console.error(err);if(err.message!=='Impor dibatalkan.')alert('Gagal memproses '+f.name+': '+err.message);}
    }
    if(zips.length){
        renderLibraryContent();renderPointsView();
        if(res.ok&&!rest.length)showNotification('✅ '+res.ok+' peta berhasil diupload'+(res.fail?' ('+res.fail+' gagal)':''),3500);
    }
    return res;
};
window.uploadMaps=function(){
    const input=document.createElement('input');
    input.type='file';
    input.accept='.kmz,.kml,.pdf,.geopdf,.zip,application/pdf,application/zip,application/x-zip-compressed,application/vnd.google-earth.kmz,application/vnd.google-earth.kml+xml';
    input.multiple=true;
    input.onchange=e=>processMapUploadFiles(Array.from(e.target.files||[]));
    input.click();
};

// ----- Tampil di peta dengan mesin yang sama dengan KML -----
const baseActivate=window.activateMap;
window.activateMap=async function(id){
    const md=mapCollection.find(m=>m.id===id);
    if(!md||md.type!=='shp')return baseActivate(id);
    if(activeLayers[id]||loading.has(id))return;
    loading.add(id);
    try{
        const features=[];
        const res=await runWorker(md,md.fileData,{},b=>b.forEach(f=>features.push(f)));
        if(!features.length)throw new Error('Tidak ada fitur valid.');
        if(!mapCollection.includes(md))return;
        const layer=new KmlLayer(features,res.styles,res.maps,md.id).addTo(map);
        activeLayers[id]={name:md.name,layer};md.isActive=true;activeMapId=id;saveMapToDB(md);
        fitMapToBoundsSafe(layer.getBounds(),18);
        updateActiveLayersUI();renderLibraryContent();renderPointsView();refreshActivePointsLayer();
        showNotification('✅ '+md.name+' diaktifkan ('+features.length+' objek)');
        (res.warnings||[]).forEach(w=>showNotification('⚠️ '+w,7000));
    }catch(err){if(err.message!=='Impor dibatalkan.')alert('Gagal: '+err.message);}
    finally{loading.delete(id);}
};

// Ikon di Library memakai ikon file yang sudah ada (tampilan tidak berubah)
const baseIcon=window.getMapFileIconId;
window.getMapFileIconId=md=>md.type==='shp'?'icon-file-code':baseIcon(md);
})();
