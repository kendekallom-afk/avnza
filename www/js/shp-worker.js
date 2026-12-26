// Membaca shapefile (zip) di latar belakang: .shp + .dbf + .prj + .cpg, gaya dari .lyrx
importScripts('../libs/jszip/jszip.min.js','../libs/proj4/proj4.js');

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const key=n=>n.replace(/\.[^./\\]+$/,'').toLowerCase();
const base=n=>n.split(/[\\/]/).pop().replace(/\.[^.]+$/,'');
const textOf=async(zip,name)=>zip.files[name].async('string');

// ---------- Sistem koordinat ----------
function crsFromCode(code){
    const c=String(code).trim().replace(/^EPSG:/i,'');
    if(c==='4326'||c==='3857')return 'EPSG:'+c;
    const m=c.match(/^32([67])(\d\d)$/);
    if(m)return '+proj=utm +zone='+(+m[2])+(m[1]==='7'?' +south':'')+' +datum=WGS84 +units=m +no_defs';
    if(/^\+proj=/.test(c))return c;
    throw new Error('Kode koordinat "'+code+'" belum didukung. Pakai EPSG 4326, 326xx/327xx (UTM), atau teks +proj=...');
}
function converter(prj,crs,header,name,warn){
    if(prj){
        if(/D_ID_?1974|Indonesian_1974|ID74/i.test(prj))warn('Datum ID74 terdeteksi pada '+name+': posisi bisa bergeser puluhan meter dari WGS84.');
        try{return /^GEOGCS/i.test(prj.trim())&&/WGS_?1984|D_WGS_1984/i.test(prj)?null:proj4(prj,'EPSG:4326');}
        catch(e){throw new Error('File .prj milik '+name+' tidak terbaca.');}
    }
    if(crs)return crs==='4326'?null:proj4(crsFromCode(crs),'EPSG:4326');
    const [x0,y0,x1,y1]=header;
    if(Math.abs(x0)<=180&&Math.abs(x1)<=180&&Math.abs(y0)<=90&&Math.abs(y1)<=90)return null;   // tampak lintang-bujur
    const err=new Error('NEED_CRS');err.needCrs=name;throw err;
}

// ---------- Gaya dari .lyrx ----------
function color(c){
    if(!c||!c.values)return null;
    const v=c.values;let r,g,b,a=(v[v.length-1]??100)/100;
    if(c.type==='CIMRGBColor'){[r,g,b]=v;a=(v[3]??100)/100;}
    else if(c.type==='CIMGrayColor'){r=g=b=v[0]*2.55;a=(v[1]??100)/100;}
    else if(c.type==='CIMCMYKColor'){const [C,M,Y,K]=v.map(x=>x/100);r=255*(1-C)*(1-K);g=255*(1-M)*(1-K);b=255*(1-Y)*(1-K);a=(v[4]??100)/100;}
    else if(c.type==='CIMHSVColor'){
        const h=v[0]/60,s=v[1]/100,val=v[2]/100,i=Math.floor(h)%6,f=h-Math.floor(h),p=val*(1-s),q=val*(1-f*s),t=val*(1-(1-f)*s);
        [r,g,b]=[[val,t,p],[q,val,p],[p,val,t],[p,q,val],[t,p,val],[val,p,q]][i].map(x=>x*255);a=(v[3]??100)/100;
    }else return null;
    const hex=[r,g,b].map(x=>Math.max(0,Math.min(255,Math.round(x))).toString(16).padStart(2,'0')).join('');
    return{color:'#'+hex,opacity:a};
}
function symbolStyle(ref){
    let sym=ref&&ref.symbol&&ref.symbol.symbolLayers?ref.symbol:ref;       // CIMSymbolReference -> simbol
    if(sym&&sym.symbol&&!sym.symbolLayers)sym=sym.symbol;
    const out={};
    const layers=[];
    const collect=ls=>(ls||[]).forEach(l=>{
        if(l.enable===false)return;
        if(l.type==='CIMVectorMarker')(l.markerGraphics||[]).forEach(g=>collect((g.symbol||{}).symbolLayers));
        else layers.push(l);
    });
    collect(sym&&sym.symbolLayers);
    const stroke=layers.find(l=>l.type==='CIMSolidStroke'),fill=layers.find(l=>l.type==='CIMSolidFill'),hatch=layers.find(l=>l.type==='CIMHatchFill');
    if(stroke){const c=color(stroke.color);if(c)out.line=c;out.weight=Math.max(0.5,(stroke.width??1)*1.333);}
    else out.hasOutline=false;
    if(fill){const c=color(fill.color);if(c)out.poly=c;}
    else if(hatch){const l=(hatch.lineSymbol&&hatch.lineSymbol.symbolLayers||[]).find(x=>x.type==='CIMSolidStroke'),c=l&&color(l.color);if(c)out.poly={color:c.color,opacity:Math.min(c.opacity,0.35)};}
    else out.hasFill=false;
    return out;
}
function rendererFn(def){
    const r=def&&def.renderer||{};
    const simple=sym=>()=>symbolStyle(sym);
    if(r.type==='CIMUniqueValueRenderer'){
        const fields=r.fields||[],table=new Map();
        (r.groups||[]).forEach(g=>(g.classes||[]).forEach(c=>(c.values||[]).forEach(v=>table.set((v.fieldValues||[]).map(x=>String(x).trim()).join('\u0001'),symbolStyle(c.symbol)))));
        const dflt=r.defaultSymbol?symbolStyle(r.defaultSymbol):null,hideRest=r.useDefaultSymbol===false;
        return attrs=>{
            const k=fields.map(f=>{const v=attrs[f];return v===null||v===undefined||v===''?'<Null>':String(v).trim();}).join('\u0001');
            if(table.has(k))return table.get(k);
            // angka 1 vs 1.0
            const kn=fields.map(f=>{const n=Number(attrs[f]);return Number.isFinite(n)?String(n):String(attrs[f]).trim();}).join('\u0001');
            return table.get(kn)||(hideRest&&!dflt?null:dflt||{});
        };
    }
    if(r.type==='CIMClassBreaksRenderer'){
        const f=r.field,breaks=(r.breaks||[]).map(b=>({max:b.upperBound,style:symbolStyle(b.symbol)})).sort((a,b)=>a.max-b.max);
        return attrs=>{const n=Number(attrs[f]);const hit=breaks.find(b=>n<=b.max);return hit?hit.style:(breaks.length&&n>breaks[breaks.length-1].max?{}:{});};
    }
    if(r.symbol)return simple(r.symbol);
    return null;
}
// layer .lyrx yang cocok dengan nama shapefile
function pickLayerDef(docs,name,total){
    const defs=docs.flatMap(d=>(d.layerDefinitions||[]).filter(l=>l.type==='CIMFeatureLayer'));
    const n=name.toLowerCase();
    const same=l=>[l.name,l.featureTable&&l.featureTable.dataConnection&&l.featureTable.dataConnection.dataset].filter(Boolean).some(x=>String(x).toLowerCase().replace(/\.shp$/,'')===n);
    return defs.find(same)||(total===1&&defs.length===1?defs[0]:null);
}

// ---------- DBF ----------
function readDbf(buf,label){
    const v=new DataView(buf),n=v.getUint32(4,true),head=v.getUint16(8,true),len=v.getUint16(10,true),fields=[];
    for(let p=32;p<head-1&&v.getUint8(p)!==0x0d;p+=32){
        let nm='';for(let i=0;i<11;i++){const c=v.getUint8(p+i);if(!c)break;nm+=String.fromCharCode(c);}
        fields.push({name:nm,type:String.fromCharCode(v.getUint8(p+11)),len:v.getUint8(p+16)});
    }
    const bytes=new Uint8Array(buf);let enc=label;
    if(!enc){try{new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(head,Math.min(bytes.length,head+2e6)));enc='utf-8';}catch(e){enc='windows-1252';}}
    let dec;try{dec=new TextDecoder(enc);}catch(e){dec=new TextDecoder('windows-1252');}
    return{count:n,fields,record(i){
        const o=head+i*len;
        if(o+len>bytes.length)return null;
        if(bytes[o]===0x2a)return null;                       // dihapus
        const out={};let p=o+1;
        for(const f of fields){
            let s=dec.decode(bytes.subarray(p,p+f.len)).replace(/\0/g,'').trim();p+=f.len;
            out[f.name]=(f.type==='N'||f.type==='F')&&s!==''&&Number.isFinite(+s)?+s:s;
        }
        return out;
    }};
}
const encLabel=t=>{
    t=(t||'').trim();if(!t)return null;
    if(/^utf-?8$/i.test(t))return 'utf-8';
    if(/^\d{3,5}$/.test(t))return 'windows-'+t;
    if(/ansi|1252/i.test(t))return 'windows-1252';
    return t;
};

// ---------- Hasil ----------
const NAME_FIELDS=['NAMA','NAME','NAMOBJ','NAMA_OBJ','REMARK','KETERANGAN','LABEL','FUNGSI','OBJECTID','FID','ID'];
let batch=[],transfer=[],featureNo=0;
const warnings=[];
const warn=m=>{if(!warnings.includes(m))warnings.push(m);};
function mercator(lon,lat){const s=Math.sin(lat*Math.PI/180);return[(lon+180)/360,0.5-Math.log((1+s)/(1-s))/(4*Math.PI)];}

function emit(type,rings,attrs,name,style,keyBase){
    const total=rings.reduce((s,r)=>s+r.length,0),xy=new Float64Array(total),ends=new Uint32Array(rings.length),box=[1,1,0,0];
    let o=0;
    rings.forEach((r,i)=>{xy.set(r,o);o+=r.length;ends[i]=o;});
    for(let i=0;i<xy.length;i+=2){box[0]=Math.min(box[0],xy[i]);box[1]=Math.min(box[1],xy[i+1]);box[2]=Math.max(box[2],xy[i]);box[3]=Math.max(box[3],xy[i+1]);}
    const f={type,xy,ends,box,name,style,inline:null};
    const n=featureNo++;
    f.key='placemark-'+n+'-'+['point','line','polygon'][type]+'-0';
    {
        f.info='<Placemark><name>'+esc(name)+'</name><ExtendedData><SchemaData schemaUrl="#s">'+
            Object.entries(attrs).map(([k,v])=>'<SimpleData name="'+esc(k)+'">'+esc(v)+'</SimpleData>').join('')+'</SchemaData></ExtendedData></Placemark>';
    }
    batch.push(f);transfer.push(xy.buffer,ends.buffer);
    if(batch.length>=500)flush(null);
}
let progressBase=0,progressSpan=1;
function flush(p){postMessage({batch,progress:p===null?undefined:p},transfer);batch=[];transfer=[];}

const DEFAULT={2:{line:{color:'#1d4ed8',opacity:1},weight:1.5,poly:{color:'#3b82f6',opacity:0.35}},1:{line:{color:'#1d4ed8',opacity:1},weight:2.5},0:{line:{color:'#ffffff',opacity:1},weight:1.5,poly:{color:'#1d4ed8',opacity:1}}};
const GEOM={1:0,11:0,21:0,8:0,18:0,28:0,3:1,13:1,23:1,5:2,15:2,25:2};
const styleIds=new Map(),styles={};
function styleId(obj){const k=JSON.stringify(obj);if(!styleIds.has(k)){styleIds.set(k,'s'+styleIds.size);styles['s'+(styleIds.size-1)]=obj;}return styleIds.get(k);}

async function readShapefile(zip,shpName,files,docs,total,index,crs,hasLyr){
    const k=key(shpName),name=base(shpName);
    const shp=await zip.files[shpName].async('arraybuffer'),v=new DataView(shp);
    if(v.getInt32(0)!==9994)throw new Error(name+'.shp bukan shapefile yang valid.');
    const shapeType=v.getInt32(32,true),geom=GEOM[shapeType];
    if(geom===undefined)throw new Error('Tipe geometri '+shapeType+' di '+name+'.shp belum didukung.');
    const prj=files[k+'.prj']?await textOf(zip,files[k+'.prj']):null;
    const conv=converter(prj,crs,[v.getFloat64(36,true),v.getFloat64(44,true),v.getFloat64(52,true),v.getFloat64(60,true)],name,warn);
    const dbf=files[k+'.dbf']?readDbf(await zip.files[files[k+'.dbf']].async('arraybuffer'),encLabel(files[k+'.cpg']?await textOf(zip,files[k+'.cpg']):'')):null;
    const def=pickLayerDef(docs,name,total),pick=def?rendererFn(def):null;
    if(hasLyr&&!docs.length)warn('Ada file .lyr, tetapi hanya .lyrx yang didukung. Simpan ulang gaya sebagai .lyrx.');
    const pt=(x,y)=>{if(conv){[x,y]=conv.forward([x,y]);}return mercator(x,y);};
    const len=v.getInt32(24)*2;
    let pos=100,rec=0;
    while(pos+8<=len&&pos+8<=shp.byteLength){
        const words=v.getInt32(pos+4),type=v.getInt32(pos+8,true),next=pos+8+words*2;
        if(type!==0){
            const attrs=dbf?dbf.record(rec):{};
            if(attrs!==null){
                const nameField=dbf&&NAME_FIELDS.find(f=>dbf.fields.some(x=>x.name.toUpperCase()===f));
                const real=nameField&&dbf.fields.find(x=>x.name.toUpperCase()===nameField).name;
                const fname=(real&&attrs[real]!==''&&attrs[real]!==undefined?String(attrs[real]):'')||(name+' '+(rec+1));
                const sty=pick?pick(attrs):{};
                if(sty!==null){
                    const sid=styleId(Object.keys(sty).length?sty:DEFAULT[geom]);
                    const o=pos+12;
                    if(geom===0&&(type===1||type===11||type===21)){
                        emit(0,[pt(v.getFloat64(o,true),v.getFloat64(o+8,true))],attrs,fname,sid);
                    }else if(geom===0){                       // multipoint: satu fitur per titik
                        const n=v.getInt32(o+32,true);
                        for(let i=0;i<n;i++)emit(0,[pt(v.getFloat64(o+36+i*16,true),v.getFloat64(o+44+i*16,true))],attrs,fname,sid);
                    }else{
                        const parts=v.getInt32(o+32,true),npts=v.getInt32(o+36,true),pstart=o+40,xstart=pstart+parts*4,rings=[];
                        for(let i=0;i<parts;i++){
                            const a=v.getInt32(pstart+i*4,true),b=i+1<parts?v.getInt32(pstart+(i+1)*4,true):npts,r=[];
                            for(let j=a;j<b;j++){const m=pt(v.getFloat64(xstart+j*16,true),v.getFloat64(xstart+j*16+8,true));r.push(m[0],m[1]);}
                            if(r.length>=(geom===2?6:4))rings.push(r);
                        }
                        if(rings.length)emit(geom,rings,attrs,fname,sid);
                    }
                }
            }
        }
        rec++;pos=next;
        if(rec%2000===0)postMessage({progress:(index+pos/len)/total});
    }
}

onmessage=async e=>{
    try{
        const zip=await JSZip.loadAsync(e.data.blob);
        const names=Object.keys(zip.files).filter(n=>!zip.files[n].dir&&!/__MACOSX|\/\._|^\._/.test(n));
        const files={};names.forEach(n=>{files[key(n)+'.'+n.split('.').pop().toLowerCase()]=n;});
        const shps=names.filter(n=>/\.shp$/i.test(n)),lyrx=names.filter(n=>/\.lyrx$/i.test(n)),hasLyr=names.some(n=>/\.lyr$/i.test(n));
        if(names.includes('manifest.json')&&names.includes('catatan.json'))throw new Error('Ini file cadangan mMaps. Pulihkan lewat Map Features > Import.');
        if(!shps.length)throw new Error('Tidak ada file .shp di dalam zip.');
        if(e.data.probe){postMessage({probe:{layers:shps.map(base),lyrx:lyrx.length>0,lyr:hasLyr}});return;}
        const docs=[];
        for(const n of lyrx){try{docs.push(JSON.parse(await textOf(zip,n)));}catch(err){warn('File '+base(n)+'.lyrx tidak terbaca.');}}
        for(let i=0;i<shps.length;i++)await readShapefile(zip,shps[i],files,docs,shps.length,i,e.data.crs,hasLyr);
        flush(1);
        postMessage({done:true,styles,maps:{},warnings});
    }catch(err){postMessage(err.needCrs?{needCrs:err.needCrs}:{error:err.message});}
};
