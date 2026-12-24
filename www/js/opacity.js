// ===== Kontrol transparansi: bekerja pada peta teratas di tab Layers (PDF, KML, atau SHP) =====
(function(){
const KEY='mmaps-layer-opacity';
let store={};
try{store=JSON.parse(localStorage.getItem(KEY)||'{}')||{};}catch(e){}
const persist=()=>{try{localStorage.setItem(KEY,JSON.stringify(store));}catch(e){}};
const topId=()=>{
    const fn=window.getLayerStack||(()=>Object.keys(activeLayers).filter(id=>id!=='basemap').reverse());
    return fn()[0]||null;
};
const labelOf=id=>{
    const t=mapCollection.find(m=>m.id===id)?.type;
    return t==='webp_json'?'PDF':t==='shp'?'SHP':t==='kmz'?'KMZ':t==='kml'?'KML':'Peta';
};
function applyOne(id){
    const l=activeLayers[id]&&activeLayers[id].layer;
    if(l&&typeof l.setOpacity==='function')l.setOpacity(store[id]??1);
}
function sync(){
    Object.keys(activeLayers).forEach(id=>{if(id!=='basemap')applyOne(id);});
    const id=topId(),slider=document.getElementById('opacity-slider'),text=document.getElementById('opacity-value');
    if(!slider)return;
    const label=document.querySelector('label[for="opacity-slider"]'),box=document.getElementById('opacity-control');
    const pct=Math.round((id?(store[id]??1):1)*100);
    slider.value=pct;slider.disabled=!id;if(text)text.textContent=pct+'%';
    if(label)label.textContent=id?labelOf(id):'—';
    if(box)box.title=id?'Transparansi: '+(activeLayers[id].name||''):'Transparansi peta';
}
window.setWebPOpacity=function(pct){
    const id=topId();if(!id)return;
    const v=Math.max(0,Math.min(100,Number(pct)));
    store[id]=v/100;persist();applyOne(id);
    if(activeLayers[id].type==='webp_json')webpOpacity=v/100;     // PDF baru ikut nilai terakhir
    const text=document.getElementById('opacity-value');if(text)text.textContent=v+'%';
};
const base=window.updateActiveLayersUI;
window.updateActiveLayersUI=function(){base.apply(this,arguments);sync();};
sync();
})();
