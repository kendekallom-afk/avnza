// ===== Basemap tambahan: XYZ (online) dan PMTiles (file di HP, offline) =====
(function(){
const MAX_Z=22;                                    // batas zoom peta
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');

// ---------- Pembaca PMTiles v3 (hanya membaca bagian file yang dibutuhkan) ----------
const TZ=[0];for(let z=1;z<=27;z++)TZ.push(TZ[z-1]+Math.pow(4,z-1));
function tileId(z,x,y){
    let d=0,xx=x,yy=y;
    for(let s=Math.pow(2,z)/2;s>=1;s/=2){
        const rx=(xx&s)>0?1:0,ry=(yy&s)>0?1:0;
        d+=s*s*((3*rx)^ry);
        if(ry===0){if(rx===1){xx=s*2-1-xx;yy=s*2-1-yy;}const t=xx;xx=yy;yy=t;}
    }
    return TZ[z]+d;
}
function varint(buf,pos){
    let r=0,shift=0;
    for(;;){const b=buf[pos.i++];r+=(b&0x7f)*Math.pow(2,shift);if(b<128)break;shift+=7;}
    return r;
}
async function gunzip(u8){
    if(!('DecompressionStream' in window))throw new Error('Browser belum mendukung dekompresi gzip.');
    const out=new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(out).arrayBuffer());
}
async function decompress(u8,kind){
    if(kind===0||kind===1)return u8;
    if(kind===2)return gunzip(u8);
    throw new Error('Kompresi brotli/zstd belum didukung. Buat ulang PMTiles dengan kompresi gzip.');
}
function parseDir(buf){
    const pos={i:0},n=varint(buf,pos),e=Array.from({length:n},()=>({tileId:0,runLength:0,length:0,offset:0}));
    let last=0;
    for(let i=0;i<n;i++){last+=varint(buf,pos);e[i].tileId=last;}
    for(let i=0;i<n;i++)e[i].runLength=varint(buf,pos);
    for(let i=0;i<n;i++)e[i].length=varint(buf,pos);
    for(let i=0;i<n;i++){const v=varint(buf,pos);e[i].offset=(v===0&&i>0)?e[i-1].offset+e[i-1].length:v-1;}
    return e;
}
function findEntry(entries,id){
    let m=0,n=entries.length-1;
    while(m<=n){
        const k=(n+m)>>1,c=id-entries[k].tileId;
        if(c>0)m=k+1;else if(c<0)n=k-1;else return entries[k];
    }
    if(n>=0){
        if(entries[n].runLength===0)return entries[n];                     // penunjuk ke direktori daun
        if(id-entries[n].tileId<entries[n].runLength)return entries[n];
    }
    return null;
}
const mimeOf=u=>u[0]===0x89&&u[1]===0x50?'image/png':u[0]===0xff&&u[1]===0xd8?'image/jpeg':(u[0]===0x52&&u[8]===0x57)?'image/webp':'application/octet-stream';
class PMTilesReader{
    constructor(blob){this.blob=blob;this.dirs=new Map();this.hdr=null;}
    async bytes(offset,length){return new Uint8Array(await this.blob.slice(offset,offset+length).arrayBuffer());}
    async header(){
        if(this.hdr)return this.hdr;
        const b=await this.bytes(0,127);
        if(b.length<127||String.fromCharCode(...b.slice(0,7))!=='PMTiles')throw new Error('Bukan file PMTiles.');
        if(b[7]!==3)throw new Error('Hanya PMTiles versi 3 yang didukung.');
        const v=new DataView(b.buffer),u=o=>Number(v.getBigUint64(o,true)),i32=o=>v.getInt32(o,true)/1e7;
        const h=this.hdr={rootOffset:u(8),rootLength:u(16),leafOffset:u(40),dataOffset:u(56),
            internalCompression:b[97],tileCompression:b[98],tileType:b[99],minZoom:b[100],maxZoom:b[101],
            bounds:[i32(106),i32(102),i32(114),i32(110)],          // [selatan, barat, utara, timur]
            size:this.blob.size};
        if(h.tileType===1)throw new Error('PMTiles ini berisi peta vektor. Hanya PMTiles raster (PNG/JPG/WebP) yang didukung.');
        return h;
    }
    async dir(offset,length){
        const key=offset+':'+length;
        if(this.dirs.has(key)){const d=this.dirs.get(key);this.dirs.delete(key);this.dirs.set(key,d);return d;}
        const h=await this.header(),raw=await this.bytes(offset,length),d=parseDir(await decompress(raw,h.internalCompression));
        this.dirs.set(key,d);
        if(this.dirs.size>64)this.dirs.delete(this.dirs.keys().next().value);
        return d;
    }
    async tile(z,x,y){
        const h=await this.header();
        if(z<h.minZoom||z>h.maxZoom)return null;
        const id=tileId(z,x,y);
        let offset=h.rootOffset,length=h.rootLength;
        for(let depth=0;depth<4;depth++){
            const e=findEntry(await this.dir(offset,length),id);
            if(!e)return null;
            if(e.runLength>0){
                const raw=await this.bytes(h.dataOffset+e.offset,e.length);
                return decompress(raw,h.tileCompression);
            }
            offset=h.leafOffset+e.offset;length=e.length;
        }
        return null;
    }
}
window.PMTilesReader=PMTilesReader;

// ---------- Layer ----------
const PMLayer=L.TileLayer.extend({
    initialize(reader,options){L.TileLayer.prototype.initialize.call(this,'',options);this.reader=reader;},
    createTile(coords,done){
        const img=document.createElement('img');img.alt='';img.setAttribute('role','presentation');
        this.reader.tile(coords.z,coords.x,coords.y).then(data=>{
            if(!data)return done(null,img);                           // di luar cakupan: kotak kosong
            const url=URL.createObjectURL(new Blob([data],{type:mimeOf(data)}));
            img.onload=()=>{URL.revokeObjectURL(url);done(null,img);};
            img.onerror=e=>{URL.revokeObjectURL(url);done(e,img);};
            img.src=url;
        }).catch(e=>done(e,img));
        return img;
    }
});

// ---------- Penyimpanan ----------
let custom=[];                                                       // deskriptor basemap tambahan
const readers=new Map();
const idbDelete=key=>openDB().then(db=>new Promise((res,rej)=>{const tx=db.transaction('config','readwrite');tx.objectStore('config').delete(key);tx.oncomplete=res;tx.onerror=()=>rej(tx.error);}));
const persist=()=>saveConfig('customBasemaps',custom);
function register(d){
    BASEMAP_PROVIDERS[d.key]={name:d.name,icon:'icon-globe',custom:true,kind:d.kind,desc:d};
}
async function readerFor(d){
    if(readers.has(d.id))return readers.get(d.id);
    const blob=await getConfig('pmtiles:'+d.id);
    if(!blob)throw new Error('File PMTiles "'+d.name+'" tidak ditemukan di penyimpanan. Tambahkan lagi.');
    const r=new PMTilesReader(blob);readers.set(d.id,r);return r;
}
function makeXyz(d){
    const tms=!!d.tms,subs=(d.subdomains||'abc').split('').filter(Boolean);
    return L.tileLayer(d.url,{minZoom:d.minZoom,maxNativeZoom:d.maxNativeZoom,maxZoom:d.maxZoom,subdomains:subs,tms,
        attribution:d.attribution||d.name,updateWhenZooming:false,updateWhenIdle:true,keepBuffer:2,detectRetina:false});
}
const baseSet=window.setBasemap;
window.setBasemap=async function(key){
    const p=BASEMAP_PROVIDERS[key];
    if(!p||!p.custom)return baseSet(key);
    const d=p.desc;
    try{
        const layer=d.kind==='xyz'?makeXyz(d):new PMLayer(await readerFor(d),{minZoom:d.minZoom,maxNativeZoom:d.maxNativeZoom,maxZoom:d.maxZoom,
            attribution:d.attribution||d.name,updateWhenZooming:false,updateWhenIdle:true,keepBuffer:2,detectRetina:false});
        if(activeLayers['basemap'])map.removeLayer(activeLayers['basemap'].layer);
        layer.addTo(map);
        activeLayers['basemap']={name:d.name,layer,type:'basemap',icon:'icon-globe'};
        saveConfig('basemapKey',key).catch(()=>{});
        updateActiveLayersUI();
        if(d.kind==='pmtiles'&&d.bounds){                              // pindah ke area bila posisi sekarang di luar cakupan
            const b=L.latLngBounds([d.bounds[0],d.bounds[1]],[d.bounds[2],d.bounds[3]]);
            if(!b.contains(map.getCenter()))map.fitBounds(b,{maxZoom:Math.min(d.maxNativeZoom,18)});
        }
    }catch(e){
        console.error(e);alert('Basemap tidak bisa dipakai: '+e.message);
        baseSet('osm');
    }
};

// ---------- Jendela Tambah ----------
const dlg=document.createElement('div');
dlg.className='modal-overlay';dlg.style.zIndex=3150;
dlg.innerHTML='<div class="modal-content shape-form"><div class="modal-header"><span>Tambah Basemap</span></div>'+
'<label class="bm-radio"><input type="radio" name="bm-kind" value="xyz" checked><span>XYZ (online)</span></label>'+
'<label class="bm-radio"><input type="radio" name="bm-kind" value="pmtiles"><span>PMTiles (file di HP, offline)</span></label>'+
'<label>Nama<input id="bm-name" placeholder="Contoh: Ortomosaik Blok A"></label>'+
'<div id="bm-xyz"><label>Alamat XYZ<input id="bm-url" placeholder="https://server/{z}/{x}/{y}.png"></label><small>Gunakan {z}, {x}, {y}. Boleh {s} (subdomain) dan {-y} (TMS). Hanya bekerja saat ada internet.</small></div>'+
'<div id="bm-pm" style="display:none"><label>File PMTiles<input type="file" id="bm-file" accept=".pmtiles"></label><small id="bm-info">Hanya PMTiles raster (PNG, JPG, WebP). File disimpan di penyimpanan aplikasi.</small></div>'+
'<div class="bm-zooms"><label>Zoom min<input type="number" id="bm-min" min="0" max="22" value="0"></label><label>Zoom data maks<input type="number" id="bm-native" min="0" max="22" value="19"></label><label>Zoom tampil maks<input type="number" id="bm-max" min="0" max="22" value="22"></label></div>'+
'<small>Zoom data maks = zoom terdalam yang berisi ubin asli. Di atasnya ubin diperbesar.</small>'+
'<label>Atribusi (opsional)<input id="bm-attr"></label>'+
'<div class="sh-buttons"><button class="action-btn" id="bm-cancel">Batal</button><button class="add-btn" id="bm-save">Simpan</button></div></div>';
document.body.appendChild(dlg);
document.head.appendChild(Object.assign(document.createElement('style'),{textContent:
'.bm-radio{flex-direction:row!important;align-items:center;gap:8px}.bm-radio input{margin:0}.bm-zooms{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.bm-zooms input{width:100%;box-sizing:border-box}.bm-note{color:#777;font-size:11px;margin-left:6px}'}));
const q=id=>dlg.querySelector('#bm-'+id);
const kind=()=>dlg.querySelector('input[name=bm-kind]:checked').value;
let picked=null,saving=null;                                          // picked: {file, header}; saving: pekerjaan simpan yang berjalan
dlg.addEventListener('change',async e=>{
    if(e.target.name==='bm-kind'){q('xyz').style.display=kind()==='xyz'?'':'none';q('pm').style.display=kind()==='pmtiles'?'':'none';}
    if(e.target.id==='bm-file'){
        picked=null;const f=e.target.files[0];if(!f)return;
        try{
            const h=await new PMTilesReader(f).header();
            picked={file:f,header:h};
            q('min').value=h.minZoom;q('native').value=Math.min(h.maxZoom,MAX_Z);
            if(!q('name').value)q('name').value=f.name.replace(/\.pmtiles$/i,'');
            q('info').textContent='Raster '+['','','PNG','JPEG','WebP','AVIF'][h.tileType]+' • zoom '+h.minZoom+'–'+h.maxZoom+' • '+(f.size/1048576).toFixed(1)+' MB'+(h.maxZoom>MAX_Z?' • zoom di atas '+MAX_Z+' tidak dipakai':'');
        }catch(err){q('info').textContent='⚠️ '+err.message;e.target.value='';}
    }
});
window.openBasemapDialog=function(){
    picked=null;q('name').value='';q('url').value='';q('attr').value='';q('file').value='';
    q('min').value=0;q('native').value=19;q('max').value=22;
    q('info').textContent='Hanya PMTiles raster (PNG, JPG, WebP). File disimpan di penyimpanan aplikasi.';
    dlg.querySelector('input[name=bm-kind][value=xyz]').checked=true;q('xyz').style.display='';q('pm').style.display='none';
    q('save').disabled=false;q('save').textContent='Simpan';
    dlg.classList.add('active');
};
q('cancel').onclick=()=>{if(saving)saving.cancelled=true;dlg.classList.remove('active');};
q('save').onclick=async()=>{
    const name=q('name').value.trim(),min=+q('min').value,native=+q('native').value,max=+q('max').value;
    if(!name)return alert('Isi nama basemap.');
    if(![min,native,max].every(Number.isInteger)||min<0||native>MAX_Z||max>MAX_Z||min>native||native>max)
        return alert('Zoom tidak valid. Syarat: min ≤ zoom data maks ≤ zoom tampil maks ≤ '+MAX_Z+'.');
    const id='bm_'+Date.now().toString(36)+Math.random().toString(36).substr(2,3);
    const d={id,key:'custom_'+id,kind:kind(),name,minZoom:min,maxNativeZoom:native,maxZoom:max,attribution:q('attr').value.trim()};
    if(d.kind==='xyz'){
        let url=q('url').value.trim();
        if(!/\{z\}/.test(url)||!/\{x\}/.test(url)||!/\{-?y\}/.test(url))return alert('Alamat harus memuat {z}, {x}, dan {y} (atau {-y}).');
        if(/^http:/i.test(url)&&location.protocol==='https:')alert('Peringatan: alamat http tidak bisa dimuat dari aplikasi https. Pakai https bila bisa.');
        if(/\{-y\}/.test(url)){url=url.replace('{-y}','{y}');d.tms=true;}
        d.url=url;
        if(/\{s\}/.test(url))d.subdomains='abc';
    }else{
        if(!picked)return alert('Pilih file PMTiles dulu.');
        d.bounds=picked.header.bounds;d.fileSize=picked.file.size;
        const mb=picked.file.size/1048576;
        if(mb>300&&!confirm('File besar ('+mb.toFixed(0)+' MB). Menyimpannya bisa lama atau gagal di HP dengan penyimpanan terbatas.\n\nSaran: bagi menjadi beberapa file yang lebih kecil. Lanjutkan?'))return;
        const job=saving={cancelled:false};
        q('save').disabled=true;q('save').textContent='Menyimpan…';
        showNotification('⏳ Menyimpan file ke penyimpanan aplikasi'+(mb>100?' (bisa beberapa menit)':'')+'…',0);
        try{await saveConfig('pmtiles:'+id,picked.file);}
        catch(e){q('save').disabled=false;q('save').textContent='Simpan';saving=null;return alert('File tidak bisa disimpan (penyimpanan penuh?): '+e.message);}
        saving=null;q('save').disabled=false;q('save').textContent='Simpan';
        if(job.cancelled){idbDelete('pmtiles:'+id).catch(()=>{});return;}      // dibatalkan selagi menyimpan
    }
    custom.push(d);register(d);
    try{await persist();}catch(e){return alert('Gagal menyimpan daftar basemap: '+e.message);}
    dlg.classList.remove('active');
    renderLibraryBasemaps();
    showNotification('✅ Basemap ditambahkan: '+name,3500);
};

// ---------- Daftar di tab Basemap ----------
const baseRender=window.renderLibraryBasemaps;
window.renderLibraryBasemaps=function(){
    baseRender();
    const c=document.getElementById('library-content');
    c.insertAdjacentHTML('afterbegin','<div class="upload-btn-wrapper"><button class="add-btn" onclick="openBasemapDialog()">+ Tambah Basemap</button></div>');
    c.querySelectorAll('.file-item').forEach(row=>{
        const m=(row.querySelector('.add-btn')?.getAttribute('onclick')||'').match(/setBasemap\('([^']+)'\)/),d=m&&BASEMAP_PROVIDERS[m[1]]?.desc;
        if(!d)return;
        const note=document.createElement('span');note.className='bm-note';
        note.textContent=(d.kind==='xyz'?'XYZ':'PMTiles')+' • z'+d.minZoom+'–'+d.maxNativeZoom+(d.fileSize?' • '+(d.fileSize/1048576).toFixed(1)+' MB':'');
        row.querySelector('.file-name').after(note);
        const del=document.createElement('button');del.className='delete-btn';del.title='Hapus basemap';
        del.innerHTML='<svg class="icon" style="width:14px;height:14px;"><use href="#icon-trash"></use></svg>';
        del.onclick=async()=>{
            if(!confirm('Hapus basemap "'+d.name+'"?'))return;
            const wasActive=activeLayers['basemap']&&activeLayers['basemap'].name===d.name;
            custom=custom.filter(x=>x.id!==d.id);delete BASEMAP_PROVIDERS[d.key];readers.delete(d.id);
            await persist();if(d.kind==='pmtiles')await idbDelete('pmtiles:'+d.id).catch(()=>{});
            if(wasActive)baseSet('osm');
            renderLibraryBasemaps();
        };
        row.appendChild(del);
    });
};

// ---------- Muat saat aplikasi dibuka ----------
(async function init(){
    try{custom=(await getConfig('customBasemaps'))||[];}catch(e){return;}
    custom.forEach(register);
    const saved=await getConfig('basemapKey').catch(()=>null);
    if(saved&&BASEMAP_PROVIDERS[saved]?.custom){
        const wait=setInterval(()=>{if(typeof map!=='undefined'&&map&&map._loaded!==undefined){clearInterval(wait);setBasemap(saved);}},200);
        setTimeout(()=>clearInterval(wait),15000);
    }
})();
})();
