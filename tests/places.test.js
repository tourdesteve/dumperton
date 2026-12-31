const P=require('../places.js'),a=require('assert');
const d=(s)=>new Date(s); // 2026-12-23 is a Wednesday
const T=[['24/7','2026-12-23T03:00',true],['Mo-Fr 08:00-18:00','2026-12-23T09:00',true],['Mo-Fr 08:00-18:00','2026-12-26T09:00',false],
['Mo-Su 16:00-02:00','2026-12-23T01:00',true],['Mo-Su 16:00-02:00','2026-12-23T03:00',false],['Tu 16:00-26:00','2026-12-23T01:30',true],
['Fr-Mo 10:00-12:00','2026-12-27T11:00',true],['Mo-Su 09:00-17:00; We off','2026-12-23T11:00',false],['Mo-Sa 09:00-12:00,13:00-17:00; PH off','2026-12-23T12:30',false],
['sunrise-sunset','2026-12-23T12:00',null],['Mo-Fr 10:00+','2026-12-23T12:00',null],['Apr-Oct 08:00-20:00','2026-12-23T12:00',null],['Mo-Fr 10:00-12:00, Sa 09:00-11:00','2026-12-23T11:00',true],['Mo-We 16:00-24:00, Th 16:00-01:00, Fr,Sa 14:00-02:00, Su 14:00-24:00','2026-12-27T01:00',true],['Tu-Th 16:00-01:00+, Fr 16:00-03:00','2026-12-23T17:00',null],['10:00-20:00','2026-12-23T11:00',true],[undefined,'2026-12-23T11:00',null]];
for(const [s,t,w] of T)a.strictEqual(P.isOpen(s,d(t)),w,s+' '+t);
const u=(s,t)=>{const x=P.openUntil(s,d(t));return x instanceof Date?x.getDate()+' '+x.getHours()+':'+x.getMinutes():x};
a.equal(u('Mo-Fr 08:00-16:00','2026-12-23T14:07'),'23 16:0');a.equal(u('Mo-Su 16:00-02:00','2026-12-23T23:00'),'24 2:0');a.equal(u('24/7','2026-12-23T23:00'),Infinity);a.equal(u('Mo-Fr 08:00-16:00','2026-12-23T17:00'),null);
for(const[la,lo,w]of[[1,0,0],[0,1,90],[-1,0,180],[0,-1,270]])a.equal(Math.round(P.bearing({lat:0,lon:0},{lat:la,lon:lo})),w);
const o=(s,t)=>{const x=P.opensAt(s,d(t));return x&&x.getDate()+' '+x.getHours()+':'+x.getMinutes()};
a.equal(o('Mo-Fr 08:30-16:00','2026-12-25T17:00'),'28 8:30');a.equal(o('Mo-Su 08:00-16:00','2026-12-23T06:00'),'23 8:0');a.equal(o('closed','2026-12-23T06:00'),null);a.equal(o('24/7','2026-12-23T06:00'),null);a.equal(P.isOpen('"Temporarily closed"',d('2026-12-23T06:00')),false);
const nm=(q,n)=>new RegExp(P.namePattern(q),'i').test(n);
a(nm('luckys',"Lucky's"));a(nm("Lucky's",'Luckys'));a(nm('bausch lomb','Bausch & Lomb Public Library'));a(nm('cafe rio','Café Rio'));a(nm('Café','Cafe'));a(!nm('luck','Potluck'));a(!/["\\]/.test(P.namePattern('a"b\\c d')));
const h={lat:40,lon:-75},n=new Date(),mk=tags=>P.toPlace({type:'node',id:1,lat:40,lon:-75.01,tags},h,n);
a.equal(mk({amenity:'toilets',access:'private'}),null);a.equal(mk({amenity:'bar',toilets:'no'}),null);
a.equal(mk({amenity:'bar'}).sure,false);a.equal(mk({amenity:'restaurant'}).icon,'restaurant');a.equal(mk({amenity:'fuel'}).type,'Gas station');a.equal(mk({shop:'supermarket'}).icon,'shop');a.equal(mk({leisure:'park',toilets:'yes'}).kind,'free');a.equal(mk({tourism:'hotel',toilets:'yes'}).kind,'buy');a.equal(mk({amenity:'pub','toilets:access':'customers'}).sure,true);a.equal(mk({amenity:'toilets',access:'customers'}).kind,'buy');
a.equal(mk({amenity:'library'}).kind,'free');a.equal(mk({amenity:'cafe'}).kind,'buy');a.equal(mk({amenity:'fast_food',takeaway:'only'}),null);a.equal(mk({amenity:'pub','toilets:access':'yes'}).kind,'free');
// one answer: a sure thing a little farther beats a gamble; bars never beat a public one nearby
const p=(id,kind,metres,o={})=>({id,kind,metres,icon:kind=='free'?'toilet':'bar',sure:true,open:null,...o}),ids=(l,n)=>P.pick(l,n).map(x=>x.id).join();
a.equal(ids([p('a','buy',60,{sure:false}),p('b','buy',85,{sure:false,open:true}),p('c','free',130)]),'c,b');
a.equal(ids([p('a','free',2000),p('b','buy',300)]),'b,a');a.equal(ids([p('a','free',100,{open:false}),p('b','buy',300)]),'b,a');
a.equal(ids([p('a','free',100),p('b','free',200)],{a:'no'}),'b');a.equal(ids([p('a','free',100),p('b','buy',200)],{a:'no'}),'b,a');a.equal(ids([]),'');
a(Math.abs(mk({amenity:'bar'}).metres-852)<3);
// what visitors share: most reports win, the latest breaks a tie, and needing a purchase means it isn't free
const hr=(said,kind='free')=>P.hear(p('a',kind,100),said);
a.equal(hr({code:{yes:1,no:0,last:'yes'}}).kind,'buy');a.equal(hr({code:{yes:1,no:2,last:'yes'}}).code,false);a.equal(hr({code:{yes:1,no:1,last:'no'}}).kind,'free');a.equal(hr().code,null);a.equal(hr({code:{yes:0,no:1,last:'no'}},'buy').kind,'buy');
const back=hr({code:{yes:1,no:0,last:'yes'}});P.hear(back,{code:{yes:1,no:2,last:'no'}});a.equal(back.kind,'free');
a.deepEqual(hr({ratings:{hover:2,throne:1}}).rating,{key:'hover',count:3});a.equal(hr().rating,null);
(async()=>{const q=[];const r=await P.findPlaces(h,n,async s=>{q.push(s);return q.length==1?[{type:'node',id:1,lat:40,lon:-75,tags:{amenity:'bar'}}]:[{type:'way',id:2,center:{lat:40.02,lon:-75},tags:{amenity:'toilets'}}]});
a.equal(q.length,2);a(!q[1].includes('biergarten'));a.equal(r.length,2);
await a.rejects(P.findPlaces(h,n,async()=>{throw new Error('x')}));console.log('ok',q[0])})();
