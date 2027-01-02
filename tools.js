'use strict'
const paths={
gem:'M2 9 7 3h10l5 6-10 12zM2 9h20M12 21 8 9l4-6 4 6-4 12M7 3l1 6m9-6-1 6',
sun:'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0',
moon:'M21 14A9 9 0 0 1 10 3a9 9 0 1 0 11 11Z',
grid:'M4 3h5q1 0 1 1v5q0 1-1 1H4q-1 0-1-1V4q0-1 1-1ZM15 3h5q1 0 1 1v5q0 1-1 1h-5q-1 0-1-1V4q0-1 1-1ZM4 14h5q1 0 1 1v5q0 1-1 1H4q-1 0-1-1v-5q0-1 1-1ZM15 14h5q1 0 1 1v5q0 1-1 1h-5q-1 0-1-1v-5q0-1 1-1Z',
list:'M3 5h1m4 0h13M3 12h1m4 0h13M3 19h1m4 0h13',
layers:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
box:'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
bill:'M6 2h8l5 5v13q0 2-2 2H6q-2 0-2-2V4q0-2 2-2ZM14 2v6h5M8 12h7m-7 4h5',
clip:'M9 5H6a2 2 0 0 0-2 2v13q0 2 2 2h12q2 0 2-2V7a2 2 0 0 0-2-2h-3M9 3h6v4H9zM8 12h8m-8 5h6',
tag:'M3 3h9l9 9-9 9-9-9zM9 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
gold:'M5 13h6l2 6H3zM13 13h6l2 6H11zM9 5h6l2 6H7z',
clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l4 2',
chart:'M3 3v17h18M6 14l5-6 4 4 6-7',
scale:'M12 3v18M5 6h14M7 21h10M5 6l-3 9h6zM19 6l-3 9h6z',
swap:'M3 7h17l-4-4M21 17H4l4 4',
sparkle:'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9ZM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9Z'
}
function icon(k){return '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[k]+'"/></svg>'}
const $=id=>document.getElementById(id)
const palette={
 mint:['#108364','#e0f5ed'],blue:['#356cce','#e6efff'],peach:['#d66531','#fff0e5'],purple:['#7855c7','#efe9ff'],gold:['#b47b19','#fff3d7'],teal:['#0b8796','#def5f7']
}
const catalog=[
 ['Manufacturing Stock','layers','mint','manufacturing-stock/index.html'],
 ['Order Update','box','blue','order-update/index.html'],
 ['Invoice','bill','peach','invoice/index.html'],
 ['Narration','clip','purple','NARRATION/index.html'],
 ['Quotation Rate','gem','gold','quotation/index.html'],
 ['Price List','tag','teal','price-list/index.html'],
 ['Gold Loss','gold','gold','gold loss/index.html'],
 ['Overtime','clock','purple','overtime/index.html'],
 ['Price Tracker','chart','blue','price-tracker/index.html'],
 ['Diamond Weight & Rate','gem','teal','diamond/index.html'],
 ['Gold Purity Converter','scale','gold','gold-converter/index.html'],
 ['Rate Conversion','swap','mint','tools/index.html'],
 ['Weekly Cleaning','sparkle','teal','weekly cleaning/dist/index.html']
]
const all=catalog.map((_,i)=>i)
const state={light:true,list:false}
try{
 const saved=JSON.parse(localStorage.getItem('rj13'))
 if(saved&&typeof saved==='object'){
  if(typeof saved.light==='boolean')state.light=saved.light
  if(typeof saved.list==='boolean')state.list=saved.list
 }
}catch{}
function save(){
 try{localStorage.setItem('rj13',JSON.stringify(state))}catch{}
}
function buttons(target,names,icons,handler){
 $(target).innerHTML=names.map((name,i)=>'<button type="button" aria-label="'+name+'" title="'+name+'">'+icon(icons[i])+'</button>').join('')
 Array.from($(target).children).forEach((b,i)=>b.onclick=()=>handler(i))
}
function selectButton(group,index){
 Array.from($(group).children).forEach((b,i)=>b.setAttribute('aria-pressed',i===index))
}
buttons('views',['Grid view','List view'],['grid','list'],i=>{state.list=!!i;save();render()})

function render(){
 document.body.classList.toggle('dark',!state.light)
 const theme=$('theme')
 theme.innerHTML=icon(state.light?'moon':'sun')
 theme.title='Switch to '+(state.light?'dark':'light')+' mode'
 theme.setAttribute('aria-label',theme.title)
 selectButton('views',+state.list)

 const gridClass=state.list?'grid list':'grid'
 $('staffGrid').className=gridClass

 const tc=$('toolCount')
 if(tc)tc.textContent=all.length
 $('results').innerHTML='<div class="'+gridClass+'">'+all.map(i=>{
  const [title,key,color,href]=catalog[i],[fg,bg]=palette[color]||palette.gold
  return '<article><a class="tool" href="'+href+'"><span class="tile" style="--bg:'+bg+';--fg:'+fg+'">'+icon(key)+'</span><span class="text"><strong>'+title+'</strong></span></a></article>'
 }).join('')+'</div>'
 $('status').textContent=all.length+(all.length===1?' tool':' tools')
}

$('theme').onclick=()=>{state.light=!state.light;save();render()}
$('logoutBtn')?.addEventListener('click',()=>{
 if(typeof clearApprovedCache==='function'){
  clearApprovedCache()
 }else{
  try{
   localStorage.removeItem('rj_user_approved')
   localStorage.removeItem('rj_user_approved_email')
   localStorage.removeItem('rj_user_approved_at')
  }catch(e){}
 }
 try{sessionStorage.clear()}catch(e){}
 if(window.location.protocol==='file:'){
  window.location.replace('./login.html?logged_out=1')
  return
 }
 if(typeof addCloak==='function')addCloak()
 if(typeof auth!=='undefined'&&auth&&typeof auth.signOut==='function'){
  auth.signOut().catch(()=>{}).finally(()=>window.location.replace('./login.html?logged_out=1'))
 }else{
  window.location.replace('./login.html?logged_out=1')
 }
})
render()
if(window.location.protocol!=='file:'){
 fetch('./version.json',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(d=>{
  const el=$('appVersion')
  if(!el||!d||!d.version)return
  el.textContent=d.version
  if(d.updatedAt){
   const dt=new Date(d.updatedAt)
   if(!Number.isNaN(dt.getTime()))el.title='Dashboard '+d.version+' · Updated '+dt.toLocaleString()
  }
 }).catch(()=>{})
}
