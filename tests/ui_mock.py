import os
HERE=os.path.dirname(os.path.abspath(__file__))
import asyncio,json,csv,datetime as dt,random
from playwright.async_api import async_playwright
rows=[r for r in csv.DictReader(open(os.path.join(HERE,'games.csv'))) if r['season']=='2025' and r['game_type']=='REG']
fx=lambda a:{'LA':'LAR','WAS':'WSH'}.get(a,a)
def ev(r,i):
    w=int(r['week']);d=dt.datetime.strptime(r['gameday']+' '+(r['gametime'] or '13:00'),'%Y-%m-%d %H:%M')+dt.timedelta(days=371,hours=5)
    st={'state':'post','name':'STATUS_FINAL','shortDetail':'Final'} if w<13 else {'state':'pre','name':'STATUS_SCHEDULED','shortDetail':'TBD'}
    status={'period':4 if w<13 else 0,'displayClock':'0:00','type':st}
    sit=None
    if w==13 and i%5==0:
        status={'period':3,'displayClock':'8:23','type':{'state':'in','name':'STATUS_IN_PROGRESS','shortDetail':'8:23 - 3rd'}}
        sit={'downDistanceText':'2nd & 7 at X 34','possession':'H','isRedZone':i%10==0,'possessionText':'X 34' if i%10 else 'Y 14','down':2,'distance':7,'homeTimeouts':2,'awayTimeouts':3,'lastPlay':{'text':'(Shotgun) P.Mahomes pass short right to T.Kelce to KC 34 for 9 yards (F.Warner).','type':{'text':'Pass Reception'}}}
    def comp(team,ha,score):
        c={'homeAway':ha,'score':str(score),'team':{'id':team if ha=='home' else 'A'+team,'abbreviation':team,'displayName':team+' Team','shortDisplayName':team,'logo':''},'records':[{'summary':'9-3'}]}
        if w<13:c['linescores']=[{'value':score//4}]*3+[{'value':score-3*(score//4)}]
        return c
    hs=int(r['home_score'] or 0) if w<=13 else 0;as_=int(r['away_score'] or 0) if w<=13 else 0
    c={'timeValid':not w>=17,'venue':{'fullName':'Stadium','address':{'city':'City'}},'competitors':[comp(fx(r['home_team']),'home',hs),comp(fx(r['away_team']),'away',as_)],'status':{'isTBDFlex':w==17}}
    if sit:
        sit['possession']=fx(r['home_team']);sit['possessionText']=sit['possessionText'].replace('X',fx(r['away_team'])).replace('Y',fx(r['home_team']));sit['downDistanceText']='2nd & 7 at '+sit['possessionText'];c['situation']=sit
        d=dt.datetime.utcnow()-dt.timedelta(hours=1)
    return {'id':str(5000+i),'date':(dt.datetime.utcnow()-dt.timedelta(hours=1)).strftime('%Y-%m-%dT%H:%MZ') if sit else d.strftime('%Y-%m-%dT%H:%MZ'),'week':{'number':w},'season':{'type':2,'year':2026},'status':status,'competitions':[c]}
EV=[ev(r,i) for i,r in enumerate(rows)]
summary={'boxscore':{'teams':[{'team':{'abbreviation':'X'},'statistics':[{'name':'totalYards','label':'Total Yards','displayValue':'350'},{'name':'turnovers','label':'Turnovers','displayValue':'1'}]},{'team':{'abbreviation':'Y'},'statistics':[{'name':'totalYards','label':'Total Yards','displayValue':'280'},{'name':'turnovers','label':'Turnovers','displayValue':'2'}]}]},
 'leaders':[{'team':{'abbreviation':'X'},'leaders':[{'displayName':'Passing Yards','leaders':[{'athlete':{'displayName':'A. Passer'},'displayValue':'21/30, 245 YDS'}]}]}],
 'scoringPlays':[{'team':{'abbreviation':'X'},'type':{'text':'Passing Touchdown'},'text':'A. Passer 12 yd pass to B. Catcher','period':{'number':1},'clock':{'displayValue':'4:12'},'awayScore':7,'homeScore':0}],
 'drives':{'previous':[{'team':{'abbreviation':'X'},'displayResult':'Touchdown','description':'8 plays, 75 yards, 4:12','isScore':True,'plays':[{'text':'Pass for 12 yards'}]}]}}

def synth(gid,H,A):
    R=random.Random(int(gid));drives=[];sp=[];sc={H:0,A:0};tid={H:H,A:'A'+A}
    for q in range(1,5):
        for k in range(R.randint(5,6)):
            off=H if (k+q)%2 else A;pos=R.choice([20,25,25,30,35,40]) if R.random()<.85 else R.randint(45,70)
            bias={H:1.15,A:.9}[off]*(1.3 if q in(2,4) else 1)
            plays=[{'type':{'text':'Kickoff'},'period':{'number':q},'start':{'yardsToEndzone':65,'team':{'id':'x'}}}];res='PUNT';isS=False
            while True:
                g=max(-5,int(R.gauss(5*bias,7)));ty=R.choice(['Rush','Pass Reception']);rb=R.choice(['R.Runner','B.Back']);rc=R.choice(['W.Receiver','T.End','O.Other'])
                txt=lambda end:('(Shotgun) S.Quarterback pass short right to %s to X 40 for %d yards%s.'%(rc,g,end)) if ty!='Rush' else ('%s left tackle for %d yards%s.'%(rb,g,end))
                p={'text':txt(''),'type':{'text':ty},'period':{'number':q},'start':{'yardsToEndzone':100-pos,'team':{'id':tid[off]}},'scoringPlay':False}
                if pos+g>=100:p['type']['text']='Passing Touchdown' if ty!='Rush' else 'Rushing Touchdown';p['scoringPlay']=True;g=100-pos;p['text']=txt(', TOUCHDOWN');plays.append(p);res='TD';isS=True;break
                plays.append(p);pos+=g
                if R.random()<.12:
                    if pos>=60 and R.random()<.8:plays.append({'type':{'text':'Field Goal Good'},'period':{'number':q},'start':{'yardsToEndzone':100-pos,'team':{'id':tid[off]}},'scoringPlay':True});res='FG';isS=True
                    else:plays.append({'type':{'text':'Punt'},'period':{'number':q},'start':{'yardsToEndzone':100-pos,'team':{'id':tid[off]}}})
                    break
            drives.append({'team':{'abbreviation':off,'id':tid[off]},'isScore':isS,'result':res,'plays':plays})
            if isS:sc[off]+=7 if res=='TD' else 3;sp.append({'team':{'abbreviation':off},'period':{'number':q},'homeScore':sc[H],'awayScore':sc[A],'type':{'text':res}})
    return {'drives':{'previous':drives},'scoringPlays':sp,'header':{'competitions':[{'competitors':[{'homeAway':'home','team':{'abbreviation':H}},{'homeAway':'away','team':{'abbreviation':A}}]}]}}
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch();pg=await b.new_page(viewport={'width':390,'height':800},device_scale_factor=2)
        errs=[];pg.on('pageerror',lambda e:errs.append(str(e)))
        H={'access-control-allow-origin':'*','access-control-allow-headers':'*'}
        P={'111':('Sam Quarterback','QB'),'112':('Will Receiver','WR'),'113':('Ron Runner','RB'),'114':('Tom End','TE')}
        kc=[e for e in EV if any(c['team']['abbreviation']=='KC' for c in e['competitions'][0]['competitors']) and e['status']['type']['state']=='post']
        async def espn(route):
            u=route.request.url
            if '/scoreboard' in u:
                st=int(u.split('seasontype=')[1].split('&')[0]);w=int(u.split('week=')[1].split('&')[0])
                body={'events':[e for e in EV if st==2 and e['week']['number']==w]}
            elif '/summary' in u:
                g=[e for e in EV if e['id']==u.split('event=')[1]][0];hm=g['competitions'][0]['competitors']
                body=synth(g['id'],hm[0]['team']['abbreviation'],hm[1]['team']['abbreviation'])
            elif '/gamelog' in u:
                body={'labels':['YDS'],'names':['x'],'events':{e['id']:{'week':e['week']['number'],'atVs':'vs','opponent':{'abbreviation':'X'}} for e in kc},'seasonTypes':[{'displayName':'2026 Regular Season','categories':[{'events':[{'eventId':e['id'],'stats':['1']} for e in kc]}]}]}
            elif '/athletes/' in u and '/stats' in u: body={'categories':[]}
            elif '/athletes/' in u:
                aid=u.split('/athletes/')[1].split('/')[0].split('?')[0];nm,ps=P[aid]
                body={'athlete':{'displayName':nm,'position':{'displayName':ps,'abbreviation':ps},'jersey':'9','team':{'abbreviation':'KC','displayName':'Chiefs'}}}
            else: body={}
            await route.fulfill(status=200,content_type='application/json',headers=H,body=json.dumps(body))
        await pg.route('https://site.api.espn.com/**',espn);await pg.route('https://site.web.api.espn.com/**',espn);await pg.route('https://american-football.highlightly.net/**',lambda r:r.fulfill(status=200,headers=H,body='{}'))
        await pg.goto('file://'+os.path.join(HERE,'..','index.html'));await pg.evaluate("localStorage.clear()");await pg.reload();await pg.wait_for_timeout(2500)
        print('tab:',await pg.inner_text('#t-live'))
        await pg.evaluate("location.hash='#live'");await pg.wait_for_timeout(800);print('back hidden:',await pg.evaluate("document.getElementById('hback').hidden"))
        await pg.screenshot(path='/tmp/live.png',full_page=True);print(await pg.eval_on_selector_all('h2',"e=>e.map(x=>x.textContent)"),await pg.eval_on_selector_all('.lcard',"e=>e.length"))
        print(errs);await b.close()
asyncio.run(main())
