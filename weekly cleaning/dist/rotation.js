'use strict';
const MAX_SCHEDULE_WEEKS=520
const first='2027-01-02',day=86400000,add=(d,n)=>new Date(+new Date(d)+day*n).toISOString().slice(0,10),date=w=>add(first,7*w)
function seed(){return {team:'Nirmal Shankar Athira Belram Rohith Rubak Jangu Sagar Surya Pradeesh'.split(' ').map(name=>({name,start:first})),areas:['Carpet & Furniture','Washing Area','Handrail, Basin & Sink','Kitchen Area & Windows'],leave:[{i:4,start:first,end:''},{i:5,start:date(2),end:''}]}}
const active=(p,d)=>p.start<=d&&(!p.stop||p.stop>d),away=(l,d)=>l.start<=d&&(!l.end||l.end>=d)
function permutations(a){return a.length?a.flatMap(x=>permutations(a.filter(y=>x!==y)).map(p=>[x,...p])):[[]]}
const orders=permutations([3,2,1,0])
function schedule(db,last,asOf=new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Kolkata"})){
const safeLast=Number.isFinite(last)?Math.max(-1,Math.min(Math.floor(last),MAX_SCHEDULE_WEEKS)):0
let stats=db.team.map(()=>({count:0,base:0,miss:0,paid:0,planned:0,last:-10,make:-10,area:-1,h:[0,0,0,0]})),weeks=[],queue=[],normal=[]
for(let w=0;w<=safeLast;w++){
let d=date(w),ids=db.team.map((_,i)=>i).filter(i=>active(db.team[i],d)),available=i=>!db.leave.some(l=>l.i===i&&away(l,d))
function sync(q){return q.filter(i=>ids.includes(i)).concat(ids.filter(i=>!q.includes(i)))}
normal=sync(normal);queue=sync(queue)
let due=normal.splice(0,4);normal.push(...due)
for(let i of due)stats[i].base++
let sick=db.leave.filter(l=>l.start===d&&l.end===d).map(l=>l.i)
let missed=due.filter(i=>!available(i)&&!sick.includes(i))
let picks=[],makeup=[]
// Give a returning member an extra turn only when behind and spaced from previous work.
let debt=i=>stats[i].miss-stats[i].planned
let extras=queue.filter(i=>(available(i)||sick.includes(i))&&debt(i)>0&&stats[i].last<w-1&&stats[i].make<=w-3&&!due.includes(i)).sort((a,b)=>stats[a].count-stats[a].base-(stats[b].count-stats[b].base))
let pool=queue.filter(available)
if(extras.some(available))makeup.push(extras.find(available))
// Preserve queue order for ties, resting those who have covered more shifts.
const rank=(priority)=>(a,b)=>Number(priority===b)-Number(priority===a)||Number(stats[a].last===w-1)-Number(stats[b].last===w-1)||stats[a].count-stats[a].base-(stats[b].count-stats[b].base)
if(sick.length){
let would=queue.filter(i=>available(i)||sick.includes(i)).sort(rank(extras[0])).slice(0,4)
missed.push(...would.filter(i=>sick.includes(i)))
}
for(let i of missed)stats[i].miss++
pool.sort(rank(makeup[0]))
picks=pool.slice(0,4)
if(picks.length===4&&stats[picks[0]].area>=0&&picks.every(i=>stats[i].area===stats[picks[0]].area)){
let alt=pool.find(i=>stats[i].area!==stats[picks[0]].area)
picks.pop()
if(alt!==undefined)picks.push(alt)
}
queue=queue.filter(i=>!picks.includes(i)).concat(picks)
let best=Infinity,areas
for(let o of orders){
let score=picks.reduce((s,i,k)=>s+(!w&&i<4&&o[k]!==3-i?1000:0)+(stats[i].area===o[k]?1e6:0)+stats[i].h[o[k]],0)
if(score<best){best=score;areas=o}
}
let jobs=picks.map((i,k)=>{
let s=stats[i],a=areas[k],done=d<=asOf,extra=makeup.includes(i)
s.count++;s.last=w;s.area=a;s.h[a]++
if(extra){s.planned++;s.make=w;if(done)s.paid++}
if(done)s.completed=(s.completed||0)+1
return {i,a,done,extra}
})
jobs.absences=missed
weeks.push(jobs)
}
return {weeks,stats}
}
