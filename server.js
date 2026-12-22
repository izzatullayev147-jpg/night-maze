const http=require('http'),fs=require('fs'),crypto=require('crypto'),{Server}=require('socket.io');
const N=15,S=3,rooms={},rnd=n=>crypto.randomInt(n);
const web=http.createServer((q,r)=>{if(q.url==='/health'){r.end('ok');return}r.setHeader('content-type','text/html;charset=utf-8');fs.createReadStream(__dirname+'/index.html').pipe(r)});
function maze(type){let m=[...Array(N)].map(()=>Array(N).fill(1));
(function dig(x,z){m[z][x]=0;[[2,0],[-2,0],[0,2],[0,-2]].sort(()=>Math.random()-.5).forEach(([a,b])=>{const i=x+a,j=z+b;if(i>0&&j>0&&i<N-1&&j<N-1&&m[j][i]){m[z+b/2][x+a/2]=0;dig(i,j)}})})(1,1);
for(let i=0;i<22;i++)m[1+rnd(N-2)][1+rnd(N-2)]=0;
if(type==2){const d=[2,6,10,13];m=m.map((r,z)=>r.map((v,x)=>!x||!z||x==N-1||z==N-1?1:x%4&&z%4?0:(x%4==0&&d.includes(z))||(z%4==0&&d.includes(x))?0:1))}return m}
const cell=v=>Math.max(0,Math.min(N-1,Math.round(v/S)));
function path(m,a,b){const q=[b],from={[b]:null};for(const [x,z] of q)for(const [i,j] of [[x+1,z],[x-1,z],[x,z+1],[x,z-1]])if(m[j]&&m[j][i]===0&&!([i,j] in from)){from[[i,j]]=[x,z];q.push([i,j])}return from[a]}
const send=(p,o)=>p.ws&&p.ws.readyState==1&&p.ws.send(JSON.stringify(o));
const all=(R,o)=>R.p.forEach(p=>send(p,o));
const lobby=R=>R.p.forEach(p=>send(p,{t:'lobby',code:R.code,map:R.map,host:R.p[0].id,you:p.id,token:p.token,players:R.p.map(x=>({id:x.id,name:x.name,c:x.c,on:!!x.ws}))}));
function start(R){const m=maze(R.map),free=[];m.forEach((r,z)=>r.forEach((v,x)=>{if(!v&&x+z>8)free.push([x,z])}));free.sort(()=>Math.random()-.5);
const at=([x,z])=>({x:x*S,z:z*S}),far=free.reduce((a,b)=>b[0]+b[1]>a[0]+a[1]?b:a);
R.g={m,keys:free.filter(c=>c!==far).slice(0,3).map(c=>({...at(c),got:false})),door:at(far),mon:{...at(free[3]),goal:null},wait:6};
R.p.forEach(p=>Object.assign(p,{x:S,z:S,yaw:Math.PI,alive:true,last:Date.now()}));
all(R,{t:'start',map:R.map,grid:m,keys:R.g.keys,door:R.g.door})}
function end(R,win){all(R,{t:'end',win});R.g=null;lobby(R)}
function leave(R,p){R.p=R.p.filter(x=>x!==p);if(!R.p.length)delete rooms[R.code];else if(!R.g)lobby(R)}
setInterval(()=>{for(const R of Object.values(rooms)){const g=R.g;if(!g)continue;const dt=.05,o=g.mon,live=R.p.filter(p=>p.alive);
if(!live.length){end(R,false);continue}
if((g.wait-=dt)<0){const near=live.reduce((a,b)=>Math.hypot(a.x-o.x,a.z-o.z)<Math.hypot(b.x-o.x,b.z-o.z)?a:b),d=Math.hypot(near.x-o.x,near.z-o.z),chase=d<14;
const here=[cell(o.x),cell(o.z)];
if(!o.goal||(here+''==o.goal+'')){const f=[];g.m.forEach((r,z)=>r.forEach((v,x)=>v||f.push([x,z])));o.goal=f[rnd(f.length)]}
const to=chase?[cell(near.x),cell(near.z)]:o.goal,n=path(g.m,here,to);
let tx=n?n[0]*S:near.x,tz=n?n[1]*S:near.z;
// keep to corridor centres before turning
if(n&&Math.abs(o.x-here[0]*S)>.15&&Math.abs(o.z-here[1]*S)>.15){tx=here[0]*S;tz=here[1]*S}
const l=Math.hypot(tx-o.x,tz-o.z),s=Math.min(l,(chase?4.2:2.4)*dt);if(l>.01){o.ry=Math.atan2(tx-o.x,tz-o.z);o.x+=(tx-o.x)/l*s;o.z+=(tz-o.z)/l*s}
for(const p of live)if(Math.hypot(p.x-o.x,p.z-o.z)<1.1){p.alive=false;all(R,{t:'dead',id:p.id})}}
for(const k of g.keys)if(!k.got&&R.p.some(p=>p.alive&&Math.hypot(p.x-k.x,p.z-k.z)<1.1))k.got=true;
const got=g.keys.filter(k=>k.got).length;
if(got==3&&R.p.some(p=>p.alive&&Math.hypot(p.x-g.door.x,p.z-g.door.z)<1.3)){end(R,true);continue}
all(R,{t:'s',mon:{x:o.x,z:o.z,ry:o.ry||0},keys:g.keys.map(k=>k.got),p:R.p.map(p=>({id:p.id,name:p.name,c:p.c,x:p.x,z:p.z,yaw:p.yaw,alive:p.alive,on:!!p.ws}))})}},50);
new Server(web,{cors:{origin:'*'},maxHttpBufferSize:2048}).on('connection',sock=>{
const ws={readyState:1,send:m=>sock.emit('m',m),on:(e,f)=>e=='message'?sock.on('m',f):sock.on('disconnect',()=>{ws.readyState=3;f()})};
let R,p,n=0,t=0;
ws.on('message',raw=>{const now=Date.now();if(now-t>1000){t=now;n=0}if(++n>60)return;let d;try{d=JSON.parse(raw)}catch{return}if(!d)return;
if((d.t=='create'||d.t=='join')&&!R){let r;if(d.t=='create'){let c;do c=crypto.randomBytes(3).toString('hex').toUpperCase();while(rooms[c]);r=rooms[c]={code:c,p:[],map:[0,1,2].includes(d.map)?d.map:0}}
else{const c=String(d.code).toUpperCase();r=Object.hasOwn(rooms,c)?rooms[c]:null}
if(!r)return send({ws},{t:'err',m:'Комната не найдена'});
let old=r.p.find(x=>x.token===d.token);
if(!old){if(r.p.length>3||r.g)return send({ws},{t:'err',m:'Комната заполнена или игра уже идёт'});old={id:rnd(1e9),token:crypto.randomUUID(),name:String(d.name||'Игрок').slice(0,16),c:d.c?1:0};r.p.push(old)}
else clearTimeout(old.timer);
R=r;p=old;p.ws=ws;
if(R.g){send(p,{t:'lobby',code:R.code,map:R.map,you:p.id,token:p.token,players:[]});send(p,{t:'start',map:R.map,grid:R.g.m,keys:R.g.keys,door:R.g.door,x:p.x,z:p.z})}else lobby(R);return}
if(!R)return;
if(d.t=='pos'&&R.g&&p.alive){const dt=Math.min(1,(now-p.last)/1000);if(Number.isFinite(d.x)&&Number.isFinite(d.z)&&Number.isFinite(d.yaw)){
if(Math.hypot(d.x-p.x,d.z-p.z)<=9*dt+.6&&!R.g.m[cell(d.z)][cell(d.x)]){p.x=d.x;p.z=d.z;p.yaw=d.yaw;p.last=now}else send(p,{t:'fix',x:p.x,z:p.z})}}
if(d.t=='go'&&!R.g&&R.p[0]===p)start(R);
if(d.t=='chat')all(R,{t:'chat',from:p.name,m:String(d.m).slice(0,120)});
if(d.t=='leave'){p.alive=false;leave(R,p);R=null}});
ws.on('close',()=>{if(!R||p.ws!==ws)return;p.ws=null;const r=R,q=p;q.timer=setTimeout(()=>{q.alive=false;leave(r,q)},30000);if(!r.g)lobby(r)})});
web.listen(process.env.PORT||8080,'0.0.0.0',()=>console.log('Night Maze server',web.address().port));
