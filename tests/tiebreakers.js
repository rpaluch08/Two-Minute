const fs=require('fs');
const path=require('path'),html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const src=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join('\n');
const grab=re=>src.match(re)[0];
eval(grab(/const DIVS=\{\};[^\n]*\n/).replace('const DIVS','var DIVS'));eval(grab(/const ALIAS=\{[^\n]*\n/).replace('const ALIAS','var ALIAS'));
const fn=src.slice(src.indexOf('function nflStandings('),src.indexOf('function renderComputed('));
const done=g=>true,sc=g=>({h:g.hs,a:g.as}),wk=g=>g._w;
eval(fn);
const lines=fs.readFileSync(path.join(__dirname,'games.csv'),'utf8').trim().split('\n'),hd=lines[0].split(',');
const ix=k=>hd.indexOf(k);
const rows=lines.slice(1).map(l=>l.split(','));
const EXP={
 2020:{AFC:'KC BUF PIT TEN BAL CLE IND',NFC:'GB NO SEA WSH TB LAR CHI'},
 2021:{AFC:'TEN KC BUF CIN LV NE PIT',NFC:'GB TB DAL LAR ARI SF PHI'},
 2022:{AFC:'KC BUF CIN JAX LAC BAL MIA',NFC:'PHI SF MIN TB DAL NYG SEA'},
 2023:{AFC:'BAL BUF KC HOU CLE MIA PIT',NFC:'SF DAL DET TB PHI LAR GB'},
 2024:{AFC:'KC BUF BAL HOU LAC PIT DEN',NFC:'DET PHI TB LAR MIN WSH GB'}};
for(const yr of [2020,2021,2022,2023,2024,2025]){
  const gs=rows.filter(r=>r[ix('season')]==yr&&r[ix('game_type')]=='REG'&&r[ix('home_score')]!=='').map(r=>({_w:+r[ix('week')],date:r[ix('gameday')],homeTeam:{abbreviation:r[ix('home_team')]},awayTeam:{abbreviation:r[ix('away_team')]},hs:+r[ix('home_score')],as:+r[ix('away_score')]}));
  const N=nflStandings(gs);
  for(const cf of ['AFC','NFC']){
    const got=N[cf].rows.slice(0,7).map(e=>e.c.a).join(' ');
    const exp=EXP[yr]?.[cf];
    console.log(yr,cf,got,exp?(got===exp?'MATCH':'EXPECTED '+exp):'(no reference)');
    if(process.argv[2]==yr)for(const n of N[cf].notes)console.log('   ',n.ctx+':',n.c.a,'over',n.over.map(o=>o.a).join(','),'-',n.why);
  }
}
