// Checks the team history table (HIST in index.html) against the playoff games in tests/games.csv (1999 onward)
const fs=require('fs'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const H=JSON.parse(html.match(/const HIST=\/\*HIST\*\/(\{.*?\});\n/s)[1]);
const rows=fs.readFileSync(path.join(__dirname,'games.csv'),'utf8').trim().split('\n'),hd=rows.shift().split(',');
const fx={LA:'LAR',WAS:'WSH',OAK:'LV',SD:'LAC',STL:'LAR'},ORD=['WC','DIV','CC','SB'],ST={WC:'WC',DIV:'DIV',CON:'CC',SB:'SB'};
const last={};
for(const line of rows){const r=Object.fromEntries(line.split(',').map((v,i)=>[hd[i],v]));
  if(!ST[r.game_type]||r.home_score==='')continue;const y=+r.season,st=ST[r.game_type],hs=+r.home_score,as=+r.away_score;
  for(const [t,won] of [[fx[r.home_team]||r.home_team,hs>as],[fx[r.away_team]||r.away_team,as>hs]]){const k=t+y;
    if(!last[k]||ORD.indexOf(st)>ORD.indexOf(last[k][0]))last[k]=[st,won?1:0]}}
let ok=0,bad=0;
for(const [t,list] of Object.entries(H)){const w={};for(const [y,st,won] of list)if(y>=1999)w[y]=st+won;
  const years=new Set([...Object.keys(w),...Object.keys(last).filter(k=>k.startsWith(t)&&/^\d{4}$/.test(k.slice(t.length))).map(k=>k.slice(t.length))]);
  for(const y of years){const ref=last[t+y]?last[t+y].join(''):undefined;if(w[y]===ref)ok++;else{bad++;console.log('MISMATCH',t,y,'history',w[y],'games.csv',ref)}}}
const sb=Object.values(H).flat().filter(r=>r[1]==='SB'&&r[2]).length;
console.log(`${ok} team-seasons match, ${bad} mismatches; ${Object.keys(H).length} teams; ${sb} Super Bowl wins`);
process.exit(bad||Object.keys(H).length!==32?1:0);
