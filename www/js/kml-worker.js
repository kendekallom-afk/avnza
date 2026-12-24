// Membaca KML/KMZ bertahap di latar belakang (tanpa DOM), hasilnya array angka yang hemat.
const unxml=s=>s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>|&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi,(m,cdata,e)=>{
    if(cdata!==undefined)return cdata;
    if(e[0]==='#')return String.fromCodePoint(parseInt(e.slice(e[1]==='x'?2:1),e[1]==='x'?16:10));
    return {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"}[e.toLowerCase()];
});
const tag=(x,n)=>{const m=x.match(new RegExp('<(?:\\w+:)?'+n+'(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?'+n+'>'));return m?m[1]:null;};
const all=(x,n)=>x.match(new RegExp('<(?:\\w+:)?'+n+'[\\s>][\\s\\S]*?</(?:\\w+:)?'+n+'>','g'))||[];
const val=(x,n)=>{const v=tag(x,n);return v===null?null:unxml(v).trim();};
function color(kc){
    if(!kc||kc.length!==8)return null;
    return{color:'#'+kc.slice(6,8)+kc.slice(4,6)+kc.slice(2,4),opacity:parseInt(kc.slice(0,2),16)/255};
}
function style(x){
    const s={},line=tag(x,'LineStyle'),poly=tag(x,'PolyStyle');
    if(line){s.line=color(val(line,'color'));const w=parseFloat(val(line,'width'));if(w>=0)s.weight=w;}
    if(poly){s.poly=color(val(poly,'color'));if(val(poly,'fill')==='0')s.hasFill=false;if(val(poly,'outline')==='0')s.hasOutline=false;}
    return s;
}
// Koordinat diproyeksikan ke Web Mercator 0..1 sekali saja
function ring(x){
    const text=tag(x,'coordinates');if(!text)return[];
    const out=[];
    for(const t of text.trim().split(/\s+/)){
        const c=t.split(','),lon=parseFloat(c[0]),lat=parseFloat(c[1]);
        if(!Number.isFinite(lon)||!(Math.abs(lat)<89))continue;
        const s=Math.sin(lat*Math.PI/180);
        out.push((lon+180)/360,0.5-Math.log((1+s)/(1-s))/(4*Math.PI));
    }
    return out;
}
let styles={},maps={},batch=[],transfer=[],count=0;
function add(type,rings,extra){
    rings=rings.filter(r=>r.length);if(!rings.length)return;
    const xy=new Float64Array(rings.reduce((s,r)=>s+r.length,0)),ends=new Uint32Array(rings.length),box=[1,1,0,0];
    let o=0;
    rings.forEach((r,i)=>{xy.set(r,o);o+=r.length;ends[i]=o;});
    for(let i=0;i<xy.length;i+=2){box[0]=Math.min(box[0],xy[i]);box[1]=Math.min(box[1],xy[i+1]);box[2]=Math.max(box[2],xy[i]);box[3]=Math.max(box[3],xy[i+1]);}
    batch.push(Object.assign({type,xy,ends,box},extra));transfer.push(xy.buffer,ends.buffer);
}
function placemark(x){
    const i=count++;
    const head=x.replace(/<(?:\w+:)?(Point|LineString|Polygon|MultiGeometry)[\s>][\s\S]*<\/(?:\w+:)?\1>/g,'');
    const inline=tag(head,'Style');
    const common={name:val(head,'name')||'Elemen '+(i+1),style:(val(x,'styleUrl')||'').split('#').pop(),inline:inline?style(inline):null};
    // info hanya disimpan bila ada data tambahan, agar KML penuh titik tetap hemat memori
    const extra=/<(?:\w+:)?(ExtendedData|description)[\s>]/.test(head)?{info:head}:{};
    all(x,'Point').forEach((p,j)=>add(0,[ring(p)],Object.assign({key:'placemark-'+i+'-point-'+j},extra,common)));
    all(x,'LineString').forEach((p,j)=>add(1,[ring(p)],Object.assign({key:'placemark-'+i+'-line-'+j},extra,common)));
    all(x,'Polygon').forEach((p,j)=>{
        const outer=ring(tag(p,'outerBoundaryIs')||p),holes=all(p,'innerBoundaryIs').map(ring);
        if(outer.length)add(2,[outer,...holes],Object.assign({key:'placemark-'+i+'-polygon-'+j,info:head},common));
    });
}
const START=/<((?:\w+:)?(?:Placemark|StyleMap|Style))(?=[\s>])/g;
function consume(buf){
    let done=0;
    START.lastIndex=0;
    let m;
    while((m=START.exec(buf))){
        const close='</'+m[1]+'>',gt=buf.indexOf('>',m.index);
        if(gt<0)return buf.slice(m.index);
        if(buf[gt-1]==='/'){done=START.lastIndex=gt+1;continue;}
        const end=buf.indexOf(close,gt);
        if(end<0)return buf.slice(m.index);
        const x=buf.slice(m.index,end+close.length),kind=m[1].split(':').pop(),id=(x.match(/^[^>]*\sid\s*=\s*["']([^"']*)/)||[])[1];
        if(kind==='Placemark')placemark(x);
        else if(id&&kind==='Style')styles[id]=style(x);
        else if(id)for(const pair of all(x,'Pair'))if(val(pair,'key')==='normal')maps[id]=(val(pair,'styleUrl')||'').split('#').pop();
        done=START.lastIndex=end+close.length;
    }
    return buf.slice(Math.max(done,buf.lastIndexOf('<')));
}
onmessage=async e=>{
    try{
        let blob=e.data.blob;
        if(e.data.kmz){
            importScripts('../libs/jszip/jszip.min.js');
            const zip=await JSZip.loadAsync(blob),names=Object.keys(zip.files).filter(n=>/\.kml$/i.test(n));
            if(!names.length)throw new Error('Tidak ada KML di KMZ');
            blob=await zip.files[names.find(n=>/(^|\/)doc\.kml$/i.test(n))||names[0]].async('blob');
        }
        const reader=blob.stream().getReader(),decoder=new TextDecoder();
        let buf='',read=0;
        for(;;){
            const {done,value}=await reader.read();
            if(value){read+=value.length;buf=consume(buf+decoder.decode(value,{stream:true}));}
            if(done||batch.length>500){
                postMessage({batch,progress:read/blob.size},transfer);batch=[];transfer=[];
            }
            if(done)break;
        }
        postMessage({done:true,styles,maps});
    }catch(err){postMessage({error:err.message});}
};
