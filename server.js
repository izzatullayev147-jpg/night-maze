const http=require('http'),fs=require('fs'),{Server}=require('socket.io');
const S=3,N=45,R=Math.random;
const srv=http.createServer((q,r)=>{r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});fs.createReadStream(__dirname+'/public/index.html').pipe(r)});
const io=new Server(srv,{cors:{origin:'*'}}),rooms={};
// see: ko'rish masofasi; patrol, chase: tezlik
const DIFF=[{see:0,patrol:1.3,chase:0},{see:11,patrol:1.3,chase:4.4},{see:18,patrol:2.3,chase:6}];
function maze(type){
  let m=[...Array(N)].map(()=>Array(N).fill(1));
  const dig=(x,z)=>{m[z][x]=0;[[2,0],[-2,0],[0,2],[0,-2]].sort(()=>R()-.5).forEach(([a,b])=>{const i=x+a,j=z+b;if(i>0&&j>0&&i<N-1&&j<N-1&&m[j][i]){m[z+b/2][x+a/2]=0;dig(i,j)}})};
  dig(1,1);for(let i=0;i<170;i++)m[1+R()*(N-2)|0][1+R()*(N-2)|0]=0;
  if(type==2){const d=i=>i%4==2||i==N-2;m=m.map((r,z)=>r.map((v,x)=>!x||!z||x==N-1||z==N-1?1:x%4&&z%4?0:(x%4==0&&d(z))||(z%4==0&&d(x))?0:1))}
  return m}
function bfs(m,from){const prev={[from]:from},q=[from];for(let i=0;i<q.length;i++){const [x,z]=q[i];for(const [a,b] of[[1,0],[-1,0],[0,1],[0,-1]]){const u=x+a,v=z+b;if(m[v]&&m[v][u]===0&&!prev[[u,v]]){prev[[u,v]]=q[i];q.push([u,v])}}}return{prev,q}}
const cell=v=>Math.round(v/S),dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const all=(r,o)=>r.players.forEach(p=>p.sock&&p.sock.emit('m',JSON.stringify(o)));
function lobby(r){r.players.forEach(p=>p.sock&&p.sock.emit('m',JSON.stringify({t:'lobby',you:p.id,code:r.code,token:p.token,host:r.host,players:r.players.map(q=>({id:q.id,name:q.name,c:q.c,on:!!q.sock}))})))}
function start(r){
  const grid=maze(r.map),free=bfs(grid,[1,1]).q.filter(([x,z])=>x+z>9&&!(x==N-2&&z==N-2)),at=[[1,1]],keys=[];
  for(let i=0;i<10;i++){const D={},q=at.slice();q.forEach(a=>D[a]=0);for(let j=0;j<q.length;j++){const [x,z]=q[j];for(const [a,b] of[[1,0],[-1,0],[0,1],[0,-1]]){const u=x+a,v=z+b;if(grid[v]&&grid[v][u]===0&&D[[u,v]]===undefined){D[[u,v]]=D[q[j]]+1;q.push([u,v])}}}
  let best,bd=-1;for(const c of free){const d=D[c]+R()*3;if(d>bd){bd=d;best=c}}at.push(best);keys.push({x:best[0]*S,z:best[1]*S})}
  const door={x:(N-2)*S,z:(N-2)*S};
  r.players.forEach(p=>Object.assign(p,{x:S,z:S,yaw:0,alive:true}));
  r.g={grid,keys,door,got:keys.map(()=>false),mon:{x:(N-2)*S,z:S,ry:0},wait:13,tg:null,nx:null,chasing:false};
  all(r,{t:'start',map:r.map,grid,keys,door,x:S,z:S})}
function finish(r,win){r.g=null;all(r,{t:'end',win});lobby(r)}
function tick(r,dt){
  const g=r.g,m=g.mon,D=DIFF[r.diff],live=r.players.filter(p=>p.alive&&p.sock);
  if(!r.players.some(p=>p.alive))return finish(r,false);
  for(const p of live)g.keys.forEach((k,i)=>{if(!g.got[i]&&dist(p,k)<1.5)g.got[i]=true});
  if(g.got.every(Boolean)&&Date.now()-(g.openAt??=Date.now())>3000&&live.some(p=>dist(p,g.door)<1.3))return finish(r,true);
  if((g.wait-=dt)<=0){
    const here=[cell(m.x),cell(m.z)];
    const los=p=>{const n=Math.ceil(dist(m,p)*2);for(let i=1;i<n;i++)if(g.grid[cell(m.z+(p.z-m.z)*i/n)]?.[cell(m.x+(p.x-m.x)*i/n)]!==0)return false;return true};
    const prey=live.filter(p=>dist(m,p)<D.see&&los(p)).sort((a,b)=>dist(m,a)-dist(m,b))[0];
    if(prey){g.tg=[cell(prey.x),cell(prey.z)];g.chasing=true;g.nx=null}
    else if(!g.tg||(here[0]==g.tg[0]&&here[1]==g.tg[1])){g.chasing=false;g.nx=null;const f=bfs(g.grid,[1,1]).q;const h=live[R()*live.length|0];g.tg=D.see&&h&&R()<.5?[cell(h.x),cell(h.z)]:f[R()*f.length|0]}
    if(!g.nx||Math.hypot(g.nx[0]*S-m.x,g.nx[1]*S-m.z)<.15){const {prev}=bfs(g.grid,here);let c=g.tg;if(!prev[c])c=here;while(String(prev[c])!=String(here)&&String(c)!=String(here))c=prev[c];g.nx=c}
    let tx=g.nx[0]*S,tz=g.nx[1]*S;if(prey&&dist(m,prey)<S){tx=prey.x;tz=prey.z}
    const dx=tx-m.x,dz=tz-m.z,l=Math.hypot(dx,dz)||1,s=Math.min(l,(g.chasing?D.chase:D.patrol)*dt);
    m.x+=dx/l*s;m.z+=dz/l*s;m.ry=Math.atan2(dx,dz);
    if(D.see)for(const p of live)if(dist(m,p)<1.1){p.alive=false;g.tg=null;all(r,{t:'dead',id:p.id})}}
  all(r,{t:'s',mon:m,keys:g.got,p:r.players.map(p=>({id:p.id,name:p.name,c:p.c,x:p.x,z:p.z,yaw:p.yaw,alive:p.alive&&!!p.sock}))})}
let last=Date.now();setInterval(()=>{const now=Date.now(),dt=Math.min(.1,(now-last)/1000);last=now;for(const r of Object.values(rooms))if(r.g)tick(r,dt)},66);
let uid=0;
io.on('connection',sock=>{let r,p;
  const err=m=>sock.emit('m',JSON.stringify({t:'err',m}));
  const drop=()=>{if(!p)return;r.players=r.players.filter(q=>q!=p);if(!r.players.length)delete rooms[r.code];else{if(r.host==p.id)r.host=r.players[0].id;if(!r.g)lobby(r)}p=null};
  sock.on('m',raw=>{let d;try{d=JSON.parse(raw)}catch{return}if(!d)return;
    if(d.t=='create'||d.t=='join'){
      const code=String(d.code||'').toUpperCase();
      if(d.t=='create'){const c=R().toString(36).slice(2,8).toUpperCase();r=rooms[c]={code:c,map:[0,1,2].includes(d.map)?d.map:0,diff:[0,1,2].includes(d.diff)?d.diff:1,players:[]}}else r=rooms[code];
      if(!r)return err('Комната не найдена');
      p=r.players.find(q=>d.token&&q.token==d.token);
      if(!p){if(r.g)return err('Игра уже идёт');if(r.players.length>=4)return err('Комната полна');
        p={id:++uid,token:R().toString(36).slice(2),name:String(d.name||'Player').slice(0,16),c:d.c?1:0,alive:false,x:S,z:S,yaw:0};r.players.push(p);r.host??=p.id}
      p.sock=sock;clearTimeout(p.timer);lobby(r);
      if(r.g)sock.emit('m',JSON.stringify({t:'start',map:r.map,grid:r.g.grid,keys:r.g.keys,door:r.g.door,x:p.x,z:p.z}))}
    else if(!p)return;
    else if(d.t=='go'&&p.id==r.host)start(r);
    else if(d.t=='pos'&&r.g&&p.alive&&[d.x,d.z,d.yaw].every(Number.isFinite)&&r.g.grid[cell(d.z)]?.[cell(d.x)]===0){p.x=d.x;p.z=d.z;p.yaw=d.yaw}
    else if(d.t=='chat')all(r,{t:'chat',from:p.name,m:String(d.m).slice(0,120)});
    else if(d.t=='leave')drop()});
  sock.on('disconnect',()=>{if(!p||p.sock!=sock)return;p.sock=null;p.timer=setTimeout(drop,60000)})});
srv.listen(process.env.PORT||3000);
