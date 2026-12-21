// ===== Parser GeoPDF: membaca /VP + /Measure (GPTS/LPTS), halaman tetap utuh =====
(function(){
const legacyConvert=window.convertGeoPDFToWebP;

// Pembaca nilai PDF sederhana: dictionary, array, referensi, nama, string, angka.
function readValue(s,pos){
    const ws=/(?:\s|%[^\n\r]*)*/y;
    const skip=()=>{ws.lastIndex=pos;ws.exec(s);pos=ws.lastIndex;};
    const read=depth=>{
        skip();
        if(depth>40||pos>=s.length)throw new Error('PDF tidak valid');
        if(s.startsWith('<<',pos)){
            pos+=2;const d={};
            for(skip();!s.startsWith('>>',pos);skip()){const k=read(depth+1);d[k&&k.name]=read(depth+1);}
            pos+=2;return d;
        }
        if(s[pos]==='['){pos++;const a=[];for(skip();s[pos]!==']';skip())a.push(read(depth+1));pos++;return a;}
        if(s[pos]==='<'){const e=s.indexOf('>',pos);pos=e+1;return '';}
        if(s[pos]==='('){
            let n=1,i=pos+1;
            for(;i<s.length&&n;i++){if(s[i]==='\\')i++;else if(s[i]==='(')n++;else if(s[i]===')')n--;}
            pos=i;return '';
        }
        const ref=/(\d+)\s+\d+\s+R(?![A-Za-z0-9])/y;ref.lastIndex=pos;
        let m=ref.exec(s);if(m){pos=ref.lastIndex;return{ref:+m[1]};}
        const tok=/\/?[^\s\/<>\[\]()%]*/y;tok.lastIndex=pos;m=tok.exec(s);
        if(!m[0])throw new Error('PDF tidak valid');
        pos=tok.lastIndex;
        if(m[0][0]==='/')return{name:m[0].slice(1)};
        const num=Number(m[0]);return Number.isFinite(num)?num:m[0];
    };
    return read(0);
}
function readObjects(bytes){
    const raw=bytesToLatin1(bytes),objs=new Map(),re=/(\d+)\s+\d+\s+obj\b/g;
    let m;
    while((m=re.exec(raw))){
        let value;try{value=readValue(raw,re.lastIndex);}catch(e){continue;}
        objs.set(+m[1],value);
        const st=/stream\r?\n/g;st.lastIndex=re.lastIndex;
        const endobj=raw.indexOf('endobj',re.lastIndex),found=st.exec(raw);
        if(!found||(endobj>=0&&found.index>endobj))continue;
        const end=raw.indexOf('endstream',st.lastIndex);if(end<0)continue;
        if(value?.Type?.name==='ObjStm'){
            const text=inflatePdfStream(bytes.subarray(st.lastIndex,end));
            if(text){
                const head=text.slice(0,value.First).trim().split(/\s+/).map(Number);
                for(let i=0;i<value.N;i++){try{objs.set(head[i*2],readValue(text,value.First+head[i*2+1]));}catch(e){}}
            }
        }
        re.lastIndex=end+9;
    }
    return objs;
}
function findMainFrame(bytes){
    const objs=readObjects(bytes),get=v=>v&&v.ref!==undefined?get(objs.get(v.ref)):v;
    const catalog=[...objs.values()].reverse().find(o=>o?.Type?.name==='Catalog');
    let page=get(catalog?.Pages);
    for(let i=0;page?.Kids&&i<20;i++)page=get(get(page.Kids)[0]);
    let best=null;
    for(const item of get(page?.VP)||[]){
        const vp=get(item),measure=get(vp?.Measure);
        if(measure?.Subtype?.name!=='GEO')continue;
        const box=get(vp.BBox).map(get),gpts=get(measure.GPTS).map(get);
        const lpts=(get(measure.LPTS)||[0,1,0,0,1,0,1,1]).map(get);
        if(gpts.length<6||gpts.length!==lpts.length)continue;
        const points=[];
        for(let i=0;i<gpts.length;i+=2)points.push({
            x:box[0]+lpts[i]*(box[2]-box[0]),y:box[1]+lpts[i+1]*(box[3]-box[1]),
            lat:gpts[i],lon:gpts[i+1]});
        if(points.some(p=>!(Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180)))continue;
        const area=Math.abs((box[2]-box[0])*(box[3]-box[1]));
        if(!best||area>best.area)best={area,points};   // bingkai terbesar = peta utama
    }
    return best;
}
// Kuadrat terkecil: nilai = a*x + b*y + c
function fit(points,key){
    const n=points.length,mx=points.reduce((s,p)=>s+p.x,0)/n,my=points.reduce((s,p)=>s+p.y,0)/n,mv=points.reduce((s,p)=>s+p[key],0)/n;
    let xx=0,xy=0,yy=0,xv=0,yv=0;
    points.forEach(p=>{const x=p.x-mx,y=p.y-my,v=p[key]-mv;xx+=x*x;xy+=x*y;yy+=y*y;xv+=x*v;yv+=y*v;});
    const det=xx*yy-xy*xy;if(!det)throw new Error('Titik kontrol GeoPDF tidak valid.');
    const a=(xv*yy-yv*xy)/det,b=(yv*xx-xv*xy)/det;
    return(x,y)=>mv+a*(x-mx)+b*(y-my);
}

window.convertGeoPDFToWebP=async function(fileData,filename,onProgress){
    const progress=onProgress||function(){};
    const bytes=new Uint8Array(fileData instanceof Uint8Array?fileData:fileData.slice(0));
    let frame=null;
    try{frame=findMainFrame(bytes);}catch(e){console.warn('[GeoPDF] parser baru gagal:',e);}
    if(!frame)return legacyConvert(fileData,filename,onProgress);
    const lat=fit(frame.points,'lat'),lon=fit(frame.points,'lon');
    progress(30);
    pdfjsLib.GlobalWorkerOptions.workerSrc='libs/pdfjs/pdf.worker.min.js';
    const pdf=await pdfjsLib.getDocument({data:bytes.slice(0)}).promise;
    const page=await pdf.getPage(1),base=page.getViewport({scale:1});
    const scale=Math.min(3,Math.sqrt(16000000/(base.width*base.height)));
    const view=page.getViewport({scale});
    const src=document.createElement('canvas');src.width=Math.ceil(view.width);src.height=Math.ceil(view.height);
    await page.render({canvasContext:src.getContext('2d',{alpha:false}),viewport:view}).promise;
    progress(75);
    const geo=(u,v)=>{const [x,y]=view.convertToPdfPoint(u,v);return[lat(x,y),lon(x,y)];};
    const corners=[geo(0,0),geo(src.width,0),geo(0,src.height),geo(src.width,src.height)];
    const lats=corners.map(c=>c[0]),lons=corners.map(c=>c[1]);
    const bounds=[Math.min(...lats),Math.min(...lons),Math.max(...lats),Math.max(...lons)];
    // Luruskan ke utara-di-atas (menangani peta yang miring/berotasi)
    const o=geo(0,0),px=geo(1000,0),py=geo(0,1000);
    const res=Math.hypot(px[0]-o[0],px[1]-o[1])/1000;
    const out=document.createElement('canvas');
    out.width=Math.round((bounds[3]-bounds[1])/res);out.height=Math.round((bounds[2]-bounds[0])/res);
    const sx=out.width/(bounds[3]-bounds[1]),sy=out.height/(bounds[2]-bounds[0]);
    const to=g=>[(g[1]-bounds[1])*sx,(bounds[2]-g[0])*sy];
    const a=to(o),b=to(px),c=to(py),ctx=out.getContext('2d');
    ctx.setTransform((b[0]-a[0])/1000,(b[1]-a[1])/1000,(c[0]-a[0])/1000,(c[1]-a[1])/1000,a[0],a[1]);
    ctx.drawImage(src,0,0);
    const blob=await canvasToWebP(out,0.92);
    progress(100);
    return{webpData:await blob.arrayBuffer(),metadata:{name:filename,bounds,width:out.width,height:out.height,source:'GeoPDF VP/Measure',format:'webp',scheme:'image-overlay',page:1,pdfPages:pdf.numPages,jsonVersion:1}};
};
})();
