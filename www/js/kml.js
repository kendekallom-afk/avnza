// ===== Layer KML ringan: digambar per petak, hanya area yang terlihat =====
(function(){
const unproject=(x,y)=>L.latLng(Math.atan(Math.sinh(Math.PI*(1-2*y)))*180/Math.PI,x*360-180);
// Ikon waypoint pada titik KML/SHP (sama dengan jenis titik di aplikasi)
const PIN=new Path2D('M12 2C8 2 5 5 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-4-3-7-7-7z');
function drawIcon(ctx,x,y,t){
    ctx.save();ctx.globalAlpha=1;
    if(t.emoji==='pin'){
        ctx.translate(x-13,y-24);ctx.scale(1.1,1.1);                     // ujung pin tepat di titik
        ctx.shadowColor='rgba(0,0,0,.45)';ctx.shadowBlur=3;ctx.fillStyle=t.color;ctx.fill(PIN);
        ctx.shadowColor='transparent';ctx.lineWidth=1;ctx.strokeStyle='#fff';ctx.stroke(PIN);
        ctx.beginPath();ctx.arc(12,9,2.3,0,2*Math.PI);ctx.fillStyle='#fff';ctx.fill();
    }else{
        ctx.font='22px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
        ctx.shadowColor='rgba(0,0,0,.6)';ctx.shadowBlur=2;ctx.fillText(t.emoji,x,t.emoji==='📍'?y-11:y);
    }
    ctx.restore();
}
const KmlLayer=L.GridLayer.extend({
    initialize(features,styles,maps,mapId){
        L.GridLayer.prototype.initialize.call(this,{maxZoom:22,zIndex:400,updateWhenZooming:false,keepBuffer:1,className:'kml-tiles'});
        this.features=features;this.styles=styles;this.maps=maps;this.mapId=mapId;this.queue=[];
        const b=[1,1,0,0];
        features.forEach(f=>{b[0]=Math.min(b[0],f.box[0]);b[1]=Math.min(b[1],f.box[1]);b[2]=Math.max(b[2],f.box[2]);b[3]=Math.max(b[3],f.box[3]);});
        this.bounds=L.latLngBounds(unproject(b[0],b[3]),unproject(b[2],b[1]));
    },
    getBounds(){return this.bounds;},
    styleOf(f){
        const s=f.inline||this.styles[this.maps[f.style]||f.style]||{},md=mapCollection.find(m=>m.id===this.mapId);
        const line=s.line?.color||'#000000';
        return Object.assign({stroke:s.hasOutline!==false,color:line,opacity:s.line?.opacity??1,weight:s.weight??3,
            fill:true,fillColor:s.poly?.color||line,fillOpacity:s.hasFill===false?0:(s.poly?.opacity??0.6)},
            md?.allStyles?.[f.type===0?'point':f.type===1?'line':''],f.key&&md?.polygonStyles?.[f.key],f.custom);
    },
    createTile(coords,done){
        const tile=document.createElement('canvas'),size=this.getTileSize();
        tile.width=tile.height=size.x*Math.min(window.devicePixelRatio||1,1.5);
        tile.classList.add('leaflet-tile-kml');
        this.queue.push({tile,coords,done});
        if(this.queue.length===1)setTimeout(()=>this.drawNext(),0);
        return tile;
    },
    // Satu petak per giliran agar layar tetap responsif
    drawNext(){
        let job;
        while((job=this.queue.shift())){
            if(this._map&&job.coords.z===this._tileZoom)break;
        }
        if(!job)return;
        this.draw(job.tile,job.coords);job.tile.classList.add('done');job.done(null,job.tile);
        if(this.queue.length)setTimeout(()=>this.drawNext(),0);
    },
    draw(tile,c){
        const ctx=tile.getContext('2d'),size=this.getTileSize().x,world=size*Math.pow(2,c.z);
        ctx.scale(tile.width/size,tile.width/size);ctx.lineJoin='round';
        const ox=c.x*size,oy=c.y*size,pad=12/world;
        const x0=ox/world-pad,y0=oy/world-pad,x1=(ox+size)/world+pad,y1=(oy+size)/world+pad;
        for(const f of this.features){
            const b=f.box;
            if(b[0]>x1||b[2]<x0||b[1]>y1||b[3]<y0)continue;
            const s=this.styleOf(f);
            const tiny=f.type&&(b[2]-b[0])*world<2&&(b[3]-b[1])*world<2;
            if(tiny){ctx.globalAlpha=1;ctx.fillStyle=s.color;ctx.fillRect(b[0]*world-ox,b[1]*world-oy,1.5,1.5);continue;}
            ctx.beginPath();
            if(f.type===0&&s.icon&&POINT_TYPES[s.icon]){drawIcon(ctx,f.xy[0]*world-ox,f.xy[1]*world-oy,POINT_TYPES[s.icon]);continue;}
            if(f.type===0)ctx.arc(f.xy[0]*world-ox,f.xy[1]*world-oy,6,0,2*Math.PI);
            else{
                let start=0;
                for(const end of f.ends){
                    let px=f.xy[start]*world-ox,py=f.xy[start+1]*world-oy;
                    ctx.moveTo(px,py);
                    for(let i=start+2;i<end;i+=2){
                        const x=f.xy[i]*world-ox,y=f.xy[i+1]*world-oy;
                        // lewati simpul yang jaraknya kurang dari ~1 piksel
                        if(i<end-2&&Math.abs(x-px)+Math.abs(y-py)<1.2)continue;
                        ctx.lineTo(x,y);px=x;py=y;
                    }
                    if(f.type===2)ctx.closePath();
                    start=end;
                }
            }
            if(f.type!==1&&s.fill){ctx.globalAlpha=f.type?s.fillOpacity:0.9;ctx.fillStyle=s.fillColor;ctx.fill('evenodd');}
            if(s.stroke){ctx.globalAlpha=s.opacity;ctx.strokeStyle=s.color;ctx.lineWidth=f.type?s.weight:1.5;ctx.stroke();}
        }
    },
    // Cari fitur paling atas di posisi ketukan
    hit(latlng){
        const z=this._map.getZoom(),world=256*Math.pow(2,z),p=this._map.project(latlng,z),x=p.x/world,y=p.y/world,tol=10/world;
        for(let n=this.features.length-1;n>=0;n--){
            const f=this.features[n],b=f.box,a=f.xy;
            if(x<b[0]-tol||x>b[2]+tol||y<b[1]-tol||y>b[3]+tol)continue;
            if(f.type===0){if(Math.hypot(a[0]-x,a[1]-y)<=tol)return f;continue;}
            let inside=false,near=false,start=0;
            for(const end of f.ends){
                for(let i=start,j=end-2;i<end;j=i,i+=2){
                    if((a[i+1]>y)!==(a[j+1]>y)&&x<(a[j]-a[i])*(y-a[i+1])/(a[j+1]-a[i+1])+a[i])inside=!inside;
                    if(f.type===1&&i>start){
                        const dx=a[i]-a[i-2],dy=a[i+1]-a[i-1],t=Math.max(0,Math.min(1,((x-a[i-2])*dx+(y-a[i-1])*dy)/(dx*dx+dy*dy||1)));
                        if(Math.hypot(a[i-2]+t*dx-x,a[i-1]+t*dy-y)<=tol)near=true;
                    }
                }
                start=end;
            }
            if(f.type===2?inside:near)return f;
        }
    },
    openInfo(f,latlng){
        const md=mapCollection.find(m=>m.id===this.mapId);
        if(f.type!==2){
            if(window.openFeatureInfo)return openFeatureInfo(this,f,latlng);
            const el=document.createElement('div'),b=document.createElement('b');
            b.textContent=f.name;el.appendChild(b);                       // teks, bukan HTML
            Object.entries(f.attrs||{}).slice(0,12).forEach(([k,v])=>{    // atribut shapefile
                const line=document.createElement('div');line.style.fontSize='12px';line.textContent=k+': '+v;el.appendChild(line);
            });
            L.popup().setLatLng(latlng).setContent(el).openOn(this._map);return;
        }
        let start=0;
        const rings=Array.from(f.ends,end=>{const r=[];for(let i=start;i<end;i+=2)r.push(unproject(f.xy[i],f.xy[i+1]));start=end;return r;});
        const poly=L.polygon(rings,this.styleOf(f)),layer=this;
        poly._srcFeature=f;poly._srcLayer=this;                  // dipakai tombol "Salin ke Features"
        poly.setStyle=function(s){L.setOptions(this,s);f.custom=s;layer.redraw();return this;};
        const doc=new DOMParser().parseFromString('<x xmlns:kml="k" xmlns:gx="g" xmlns:xsi="x" xmlns:atom="a">'+f.info+'</x>','text/xml');
        openPolygonInfoPopup(latlng,poly,md,f.key,f.name,doc.documentElement.firstElementChild||doc.documentElement);
    }
});

window.KmlLayer=KmlLayer;

function load(md){
    return new Promise((resolve,reject)=>{
        const worker=new Worker('js/kml-worker.js'),features=[];
        worker.onerror=e=>{worker.terminate();reject(new Error(e.message||'Gagal memuat pembaca KML'));};
        worker.onmessage=({data})=>{
            if(data.batch){for(const f of data.batch)features.push(f);showConversionProgress(md.name,data.progress*100);return;}
            worker.terminate();
            if(data.error)return reject(new Error(data.error));
            resolve(new KmlLayer(features,data.styles,data.maps,md.id));
        };
        worker.postMessage({blob:md.fileData,kmz:md.type==='kmz'});
    });
}

const loading=new Set(),baseActivate=window.activateMap;
window.activateMap=async function(mapId){
    const md=mapCollection.find(m=>m.id===mapId);
    if(!md||(md.type!=='kml'&&md.type!=='kmz')||!md.fileData)return baseActivate(mapId);
    if(activeLayers[mapId]||loading.has(mapId))return;
    loading.add(mapId);
    try{
        // Blob tersimpan di disk, jadi file besar tidak terus memakan RAM
        if(!(md.fileData instanceof Blob)){md.fileData=new Blob([md.fileData]);await saveMapToDB(md);}
        const layer=await load(md);
        if(!layer.features.length)throw new Error('Tidak ada fitur valid.');
        if(!mapCollection.includes(md))return;
        layer.addTo(map);
        activeLayers[mapId]={name:md.name,layer};md.isActive=true;activeMapId=mapId;saveMapToDB(md);
        fitMapToBoundsSafe(layer.getBounds(),18);
        updateActiveLayersUI();renderLibraryContent();renderPointsView();refreshActivePointsLayer();
        showNotification('✅ '+md.name+' diaktifkan ('+layer.features.length+' objek)');
    }catch(err){alert('Gagal: '+err.message);}
    finally{loading.delete(mapId);}
};

const baseInit=window.onload;
window.onload=function(){
    baseInit.apply(this,arguments);
    map.on('click',e=>{
        if(window.suppressPolygonPopup)return;
        if(measureActive)return;
        // Ambil urutan dari tab Layers (atas = paling depan)
        const ordered=(typeof getLayerStack==='function'?getLayerStack():Object.keys(activeLayers))
            .map(id=>activeLayers[id]?.layer)
            .filter(l=>l instanceof KmlLayer);
        for(const l of ordered){
            const f=l.hit(e.latlng);
            if(f)return l.openInfo(f,e.latlng);
        }
    });
};
})();