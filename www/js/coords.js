// ===== Format koordinat: ketuk tulisan koordinat untuk memilih =====
(function(){
const FORMATS={dd:'Derajat Desimal (DD)',dmm:'Derajat Menit (DMM)',dms:'Derajat Menit Detik (DMS)',utm:'UTM (WGS 84)',mgrs:'MGRS',tm3:'TM-3 (BPN)'};
let current='dd';
try{const v=localStorage.getItem('mmaps-coord');if(FORMATS[v])current=v;}catch(e){}

function sexa(value,pos,neg,withSeconds){
    const hemi=value<0?neg:pos,scale=withSeconds?360000:600000;   // bulatkan sekali agar tak muncul 60
    const total=Math.round(Math.abs(value)*scale),deg=Math.floor(total/scale),rest=total-deg*scale;
    if(!withSeconds)return deg+'°'+(rest/10000).toFixed(4)+"'"+hemi;
    return deg+'°'+Math.floor(rest/6000)+"'"+((rest%6000)/100).toFixed(2)+'"'+hemi;
}
function utm(lat,lon){
    const zone=Math.min(60,Math.floor((lon+180)/6)+1);
    const [e,n]=proj4('WGS84','+proj=utm +zone='+zone+(lat<0?' +south':'')+' +datum=WGS84 +units=m +no_defs',[lon,lat]);
    return{zone,e,n,band:'CDEFGHJKLMNPQRSTUVWXX'[Math.floor((lat+80)/8)]};
}
function format(lat,lon,type=current){
    lon=((lon+180)%360+360)%360-180;
    if(type==='dmm'||type==='dms')return[sexa(lat,'N','S',type==='dms'),sexa(lon,'E','W',type==='dms')];
    if((type==='utm'||type==='mgrs')&&lat>=-80&&lat<=84){
        const u=utm(lat,lon);
        if(type==='utm')return[u.zone+(lat<0?'S':'N')+' '+Math.round(u.e)+' mE',Math.round(u.n)+' mN'];
        const col=['ABCDEFGH','JKLMNPQR','STUVWXYZ'][(u.zone-1)%3][Math.floor(u.e/100000)-1];
        const row='ABCDEFGHJKLMNPQRSTUV'[(Math.floor(u.n/100000)+(u.zone%2?0:5))%20];
        const five=v=>String(Math.floor(v%100000)).padStart(5,'0');
        return[u.zone+u.band+' '+col+row,five(u.e)+' '+five(u.n)];
    }
    if(type==='tm3'&&lon>=93&&lon<=141){
        const cm=Math.floor(lon/3)*3+1.5,zone=(46+Math.floor((lon-90)/6))+'.'+((lon-90)%6<3?1:2);
        const [x,y]=proj4('WGS84','+proj=tmerc +lat_0=0 +lon_0='+cm+' +k=0.9999 +x_0=200000 +y_0=1500000 +datum=WGS84 +units=m +no_defs',[lon,lat]);
        return['TM3 '+zone+' X '+x.toFixed(1),'Y '+y.toFixed(1)];
    }
    return[lat.toFixed(6),lon.toFixed(6)];
}
window.formatCoord=format;

const center=()=>getCrosshairLatLng()||map.getCenter();
// #lng berada di baris atas: untuk UTM/MGRS/TM-3, zona/easting harus tampil di atas
window.showCoords=function(lat,lng){
    const [a,b]=format(lat,lng),grid=current==='utm'||current==='mgrs'||current==='tm3';
    document.getElementById('lat').innerText=grid?b:a;
    document.getElementById('lng').innerText=grid?a:b;
};
const base=window.updateReticleCoordinates;
window.updateReticleCoordinates=function(){
    base();
    if(!map)return;
    const c=center();showCoords(c.lat,c.lng);
};

const sheet=document.createElement('div');
sheet.className='coord-sheet';
sheet.innerHTML='<div class="coord-panel"><div class="coord-title">Format Koordinat</div><div id="coord-list"></div><div class="coord-foot"><button type="button" id="coord-copy">Salin koordinat</button><button type="button" id="coord-close">Selesai</button></div></div>';
document.body.appendChild(sheet);
const close=()=>sheet.classList.remove('active');
function open(){
    const c=center(),list=sheet.querySelector('#coord-list');
    list.innerHTML='';
    Object.entries(FORMATS).forEach(([key,label])=>{
        const row=document.createElement('button');row.type='button';row.className='coord-row'+(key===current?' selected':'');
        row.innerHTML='<input type="radio" name="coord-format" tabindex="-1"'+(key===current?' checked':'')+'><span><b></b><small></small></span>';
        row.querySelector('b').textContent=label;
        row.querySelector('small').textContent=format(c.lat,c.lng,key).join(', ');
        row.onclick=()=>{
            current=key;try{localStorage.setItem('mmaps-coord',key);}catch(e){}
            updateReticleCoordinates();renderPointsView();close();
        };
        list.appendChild(row);
    });
    // Menempel di kanan atas, tepat di bawah navbar
    sheet.style.paddingTop=document.querySelector('.toolbar').getBoundingClientRect().bottom+'px';
    sheet.classList.add('active');
}
sheet.onclick=e=>{if(e.target===sheet)close();};
sheet.querySelector('#coord-close').onclick=close;
sheet.querySelector('#coord-copy').onclick=()=>{
    const c=center();
    navigator.clipboard.writeText(format(c.lat,c.lng).join(', ')).then(()=>showNotification('📋 Koordinat disalin'),()=>showNotification('⚠️ Gagal menyalin'));
};
const box=document.getElementById('coords-display');
box.style.cursor='pointer';
box.addEventListener('click',e=>{e.stopPropagation();open();});
})();
