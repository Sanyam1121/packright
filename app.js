/* PackRight: builds a packing list from the trip, the people and the real weather at the destination. */
'use strict';
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const store={get(k,d){try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v)}catch(e){return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};
let toastT;function toast(m){const t=$('toast');t.textContent=m;t.style.display='block';clearTimeout(toastT);toastT=setTimeout(()=>t.style.display='none',2600)}

/* ---------- the form ---------- */
const form={place:null,types:new Set(),mode:'',stay:'',extras:new Set(),adults:1,kids:0,babies:0};
const iso=d=>d.toISOString().slice(0,10);
const addDays=(d,n)=>{const x=new Date(d);x.setDate(x.getDate()+n);return x};
const today=()=>{const d=new Date();d.setHours(12,0,0,0);return d};
$('from').value=iso(addDays(today(),7));$('to').value=iso(addDays(today(),10));
$('from').min=iso(today());
$('from').onchange=()=>{if($('to').value<$('from').value)$('to').value=iso(addDays(new Date($('from').value+'T12:00'),3));$('to').min=$('from').value};

function chipGroup(id,single,onset){
  const box=$(id);
  box.querySelectorAll('button').forEach(b=>{b.setAttribute('aria-pressed','false');b.onclick=()=>{
    const on=b.getAttribute('aria-pressed')!=='true';
    if(single)box.querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed','false'));
    b.setAttribute('aria-pressed',String(single?true:on));onset();
  }});
}
const readChips=id=>[...$(id).querySelectorAll('button[aria-pressed=true]')].map(b=>b.dataset.v);
chipGroup('types',false,()=>{form.types=new Set(readChips('types'))});
chipGroup('mode',true,()=>{form.mode=readChips('mode')[0]||''});
chipGroup('stay',true,()=>{form.stay=readChips('stay')[0]||''});
chipGroup('extras',false,()=>{form.extras=new Set(readChips('extras'))});
document.querySelectorAll('[data-step]').forEach(b=>b.onclick=()=>{
  const k=b.dataset.step,min=k==='adults'?1:0;form[k]=Math.max(min,Math.min(12,form[k]+ +b.dataset.d));$(k).textContent=form[k];
});
function setChips(id,vals){const s=new Set(vals);$(id).querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(s.has(b.dataset.v))))}

/* place search (Open-Meteo geocoding: free, no key) */
let acT,acItems=[],acSel=-1;
// Popular trips where the place search alone gets it wrong (states and regions like Goa or Ladakh, or a town that
// shares its name with a bigger one, like Manali in Himachal and Manali near Chennai).
const POPULAR=[
 ['Goa','Goa',15.4909,73.8278,7,'goa,panaji,north goa,south goa'],['Manali','Himachal Pradesh',32.2432,77.1892,2050,'manali'],
 ['Leh','Ladakh',34.1526,77.5771,3500,'leh,ladakh'],['Srinagar','Jammu and Kashmir',34.0837,74.7973,1585,'srinagar,kashmir'],
 ['Gulmarg','Jammu and Kashmir',34.0484,74.3805,2650,'gulmarg'],['Pahalgam','Jammu and Kashmir',34.0161,75.3150,2200,'pahalgam'],
 ['Shimla','Himachal Pradesh',31.1048,77.1734,2205,'shimla'],['Kasol','Himachal Pradesh',32.0099,77.3149,1580,'kasol'],
 ['Kaza (Spiti)','Himachal Pradesh',32.2276,78.0710,3800,'spiti,kaza'],['McLeod Ganj','Himachal Pradesh',32.2426,76.3213,2082,'mcleod ganj,mcleodganj,dharamshala,dharamsala'],
 ['Rishikesh','Uttarakhand',30.0869,78.2676,372,'rishikesh'],['Mussoorie','Uttarakhand',30.4598,78.0644,2005,'mussoorie'],
 ['Nainital','Uttarakhand',29.3919,79.4542,2084,'nainital'],['Auli','Uttarakhand',30.5286,79.5679,2800,'auli'],
 ['Kedarnath','Uttarakhand',30.7346,79.0669,3583,'kedarnath'],['Badrinath','Uttarakhand',30.7433,79.4938,3133,'badrinath'],
 ['Katra (Vaishno Devi)','Jammu and Kashmir',32.9916,74.9318,875,'katra,vaishno devi'],['Darjeeling','West Bengal',27.0410,88.2663,2042,'darjeeling'],
 ['Gangtok','Sikkim',27.3389,88.6065,1650,'gangtok,sikkim'],['Munnar','Kerala',10.0889,77.0595,1532,'munnar'],
 ['Kochi','Kerala',9.9312,76.2673,1,'kochi,cochin,kerala'],['Ooty','Tamil Nadu',11.4102,76.6950,2240,'ooty'],
 ['Kodaikanal','Tamil Nadu',10.2381,77.4892,2133,'kodaikanal'],['Madikeri (Coorg)','Karnataka',12.4244,75.7382,1150,'coorg,madikeri'],
 ['Port Blair','Andaman and Nicobar',11.6234,92.7265,16,'andaman,port blair'],['Havelock (Swaraj Dweep)','Andaman and Nicobar',11.9761,92.9876,10,'havelock,swaraj dweep'],
 ['Mount Abu','Rajasthan',24.5926,72.7156,1220,'mount abu'],['Lonavala','Maharashtra',18.7546,73.4062,622,'lonavala'],
 ['Jaisalmer','Rajasthan',26.9157,70.9083,225,'jaisalmer'],['Udaipur','Rajasthan',24.5854,73.7125,598,'udaipur']
].map(([name,admin,lat,lon,elev,keys])=>({name,admin,country:'India',cc:'IN',lat,lon,elev,keys:keys.split(',')}));
async function geo(q,cc){
  const r=await fetch('https://geocoding-api.open-meteo.com/v1/search?count=8&language=en&format=json&name='+encodeURIComponent(q)+(cc?'&countryCode='+cc:''));
  if(!r.ok)throw new Error('search');const d=await r.json();
  return (d.results||[]).map(x=>({name:x.name,admin:x.admin1||'',country:x.country||'',cc:x.country_code||'',lat:x.latitude,lon:x.longitude,elev:x.elevation||0,pop:x.population||0}));
}
async function searchPlace(q){
  const ql=q.toLowerCase().trim();
  const top=POPULAR.filter(p=>p.keys.some(k=>k.startsWith(ql)||(ql.length>=4&&ql.startsWith(k))));
  // rank by size with a boost for India: Leh beats Le Havre, but Dubai (UAE) still beats a village called Dubai
  const [inR,allR]=await Promise.all([geo(q,'IN').catch(()=>[]),geo(q).catch(()=>[])]);
  const score=p=>(p.pop+1000)*(p.cc==='IN'?10:1);
  const rest=[...inR,...allR].sort((a,b)=>score(b)-score(a));
  const out=[],seen=[];
  for(const p of [...top,...rest]){
    if(seen.some(s=>Math.abs(s.lat-p.lat)<.15&&Math.abs(s.lon-p.lon)<.15))continue;
    seen.push(p);out.push(p);if(out.length>=6)break;
  }
  return out;
}
function showAc(items){
  acItems=items;acSel=-1;const ul=$('placeList');
  if(!items.length){ul.hidden=true;$('place').setAttribute('aria-expanded','false');return}
  ul.innerHTML=items.map((p,i)=>'<li role="option" id="ac'+i+'" data-i="'+i+'">'+esc(p.name)+'<small>'+esc([p.admin,p.country].filter(Boolean).join(', '))+'</small></li>').join('');
  ul.hidden=false;$('place').setAttribute('aria-expanded','true');
}
$('place').oninput=()=>{
  form.place=null;clearTimeout(acT);const q=$('place').value.trim();
  if(q.length<2)return showAc([]);
  acT=setTimeout(async()=>{try{showAc(await searchPlace(q))}catch(e){showAc([])}},280);
};
$('place').onkeydown=e=>{
  if($('placeList').hidden)return;
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();acSel=(acSel+(e.key==='ArrowDown'?1:-1)+acItems.length)%acItems.length;
    $('placeList').querySelectorAll('li').forEach((li,i)=>li.setAttribute('aria-selected',String(i===acSel)));$('place').setAttribute('aria-activedescendant','ac'+acSel)}
  else if(e.key==='Enter'&&acSel>=0){e.preventDefault();pickPlace(acItems[acSel])}
  else if(e.key==='Escape')showAc([]);
};
$('placeList').onmousedown=e=>{const li=e.target.closest('li');if(li){e.preventDefault();pickPlace(acItems[+li.dataset.i])}};
$('place').onblur=()=>setTimeout(()=>showAc([]),150);
function pickPlace(p){form.place=p;$('place').value=p.name+(p.admin?', '+p.admin:'');showAc([])}

/* ---------- weather ---------- */
async function getWeather(p,from,to){
  const days=Math.round((to-from)/864e5)+1,last=addDays(from,Math.min(days,30)-1);
  const horizon=addDays(today(),15);
  const daily='temperature_2m_max,temperature_2m_min,precipitation_sum';
  let url,src;
  if(from<=horizon){
    const end=last>horizon?horizon:last;
    url='https://api.open-meteo.com/v1/forecast?latitude='+p.lat+'&longitude='+p.lon+'&daily='+daily+',precipitation_probability_max&timezone=auto&start_date='+iso(from)+'&end_date='+iso(end);src='forecast';
  }else{
    // too far ahead for a forecast: use the same dates last year as a guide
    const f=addDays(from,-365),t=addDays(last,-365);
    url='https://archive-api.open-meteo.com/v1/archive?latitude='+p.lat+'&longitude='+p.lon+'&daily='+daily+'&timezone=auto&start_date='+iso(f)+'&end_date='+iso(t);src='lastyear';
  }
  const r=await fetch(url);if(!r.ok)throw new Error('weather');const d=(await r.json()).daily;
  const mx=d.temperature_2m_max.filter(v=>v!=null),mn=d.temperature_2m_min.filter(v=>v!=null),pr=d.precipitation_sum.map(v=>v||0);
  const pp=d.precipitation_probability_max||[];
  if(!mx.length)throw new Error('no data');
  const rainDays=pr.filter((v,i)=>v>=2||(pp[i]||0)>=60).length;
  return{src,max:Math.round(Math.max(...mx)),min:Math.round(Math.min(...mn)),rainDays,n:mx.length,partial:src==='forecast'&&last>horizon};
}

/* ---------- the rules ---------- */
// [section, item, show when, quantity (number or text, optional), each person? , why (optional)]
const CATS=[['docs','🪪','Documents and money'],['clothes','👕','Clothes'],['shoes','👟','Footwear'],['wash','🧴','Toiletries'],['health','💊','Health'],['tech','🔌','Electronics'],['trip','🧳','For the journey'],['act','🎒','For what you\'re doing'],['kids','🧒','Kids'],['baby','🍼','Baby'],['go','✅','Before you leave'],['mine','📝','My own items']];
const R=[];
// each item's id comes from its section and name, so adding or removing items in an update never moves a saved tick to another item
const hid=t=>{let h=2166136261;for(const ch of t){h^=ch.charCodeAt(0);h=Math.imul(h,16777619)>>>0}return 'k'+h.toString(36)};
const r=(cat,name,when,q,each,why)=>R.push({id:hid(cat+'|'+name),cat,name,when,q,each,why});
const A=()=>true;
// documents and money
r('docs','ID card (Aadhaar, driving licence or passport)',A,null,true);
r('docs','Photocopies of your ID',A,null,false,'Hotels and permits often ask for one');
r('docs','Tickets saved offline (PNR or boarding pass)',c=>['flight','train','bus'].includes(c.mode));
r('docs','Hotel booking confirmation',c=>c.stay==='hotel');
r('docs','Cash in small notes (₹10–₹100)',A,null,false,'Small shops, autos and tolls often have no change');
r('docs','Debit or credit card',A);
r('docs','Driving licence, RC, insurance and PUC for the car',c=>c.mode==='car');
r('docs','Check FASTag balance',c=>c.mode==='car');
r('docs','Driving licence, RC, insurance and PUC for the bike',c=>c.mode==='bike');
r('docs','Check if the area needs a permit',c=>c.types.has('hills')||c.types.has('trek'),null,false,'Some border and mountain areas need an Inner Line Permit');
r('docs','Invitation card or venue address',c=>c.types.has('wedding'));
r('docs','Gift or shagun envelopes',c=>c.types.has('wedding'));
r('docs','Office ID card and visiting cards',c=>c.types.has('work'));
r('docs','Kids\' ID or birth certificate',c=>(c.kids||c.babies)&&c.mode==='flight',null,false,'Airlines can ask for a child\'s age proof');
// clothes
r('clothes','Underwear',A,c=>c.outfits+1,true);
r('clothes','Socks (pairs)',c=>!(c.onlyBeach&&c.hot),c=>c.outfits,true);
r('clothes','T-shirts or tops',A,c=>c.outfits,true);
r('clothes','Jeans or trousers',c=>!(c.onlyBeach&&c.hot),c=>Math.max(1,Math.ceil(c.outfits/3)),true);
r('clothes','Shorts',c=>c.hot||c.types.has('beach'),c=>Math.min(3,Math.max(1,Math.ceil(c.outfits/3))),true);
r('clothes','Nightwear',A,c=>c.days>4?2:1,true);
r('clothes','Light jacket or hoodie',c=>!c.cold&&(c.cool||c.mode==='flight'||c.mode==='train'||c.mode==='bus'),1,true,'Planes, AC coaches and evenings get cold');
r('clothes','Warm jacket',c=>c.cold,1,true);
r('clothes','Thermals (sets)',c=>c.cold,c=>Math.min(3,Math.ceil(c.days/3)),true);
r('clothes','Sweater or fleece',c=>c.cold,1,true);
r('clothes','Woollen cap, gloves and muffler',c=>c.cold,1,true);
r('clothes','Down jacket for snow',c=>c.freezing,1,true,'It drops below 0 °C there');
r('clothes','Raincoat or umbrella',c=>c.rainy,1,true,c=>c.freezing?'Rain or snow is expected':'Rain is expected');
r('clothes','Swimwear',c=>c.types.has('beach')||c.ex.has('swim'),1,true);
r('clothes','Formal outfits',c=>c.types.has('work'),c=>Math.min(c.days,4),false);
r('clothes','Traditional outfits (one per function)',c=>c.types.has('wedding'));
r('clothes','Outfit for going out',c=>c.ex.has('party')||c.types.has('wedding'),1,true);
r('clothes','Modest clothes covering shoulders and knees',c=>c.types.has('pilgrim'));
r('clothes','Head cover (scarf, dupatta or patka)',c=>c.types.has('pilgrim'),1,true,'Needed in gurdwaras and many temples');
r('clothes','Quick-dry T-shirts and track pants',c=>c.types.has('trek'),2,true);
r('clothes','Workout clothes',c=>c.ex.has('gym'),c=>Math.max(1,Math.ceil(c.days/2)),false);
r('clothes','Cap or hat',c=>c.hot||c.types.has('beach')||c.types.has('trek'),1,true);
r('clothes','Sunglasses',c=>c.hot||c.types.has('beach')||c.types.has('hills'),1,true,c=>c.types.has('hills')?'Snow and high-altitude sun are harsh on the eyes':'');
// footwear
r('shoes','Comfortable walking shoes',A,1,true);
r('shoes','Slippers or flip-flops',A,1,true,'For bathrooms and short walks');
r('shoes','Sandals',c=>c.hot||c.types.has('beach'),1,true);
r('shoes','Trekking shoes with good grip',c=>c.types.has('trek')||c.freezing,1,true);
r('shoes','Formal shoes',c=>c.types.has('work'),1,true);
r('shoes','Ethnic footwear for the functions',c=>c.types.has('wedding'),1,true);
r('shoes','Easy slip-on shoes',c=>c.types.has('pilgrim'),1,true,'You\'ll take them off at every shrine');
r('shoes','Sports shoes',c=>c.ex.has('gym')&&!c.types.has('trek'),1,true);
// toiletries
r('wash','Toothbrush and toothpaste',A,null,true);
r('wash','Soap or body wash',c=>c.stay!=='hotel');
r('wash','Shampoo',c=>c.stay!=='hotel'||c.days>3);
r('wash','Towel',c=>c.stay!=='hotel',1,true,c=>c.stay==='camp'?'A quick-dry one packs small':'');
r('wash','Comb or hairbrush',A);
r('wash','Deodorant',A);
r('wash','Face wash',A);
r('wash','Moisturiser',c=>c.cold||c.types.has('hills'),null,false,'Cold air dries skin fast');
r('wash','Lip balm',c=>c.cold||c.hot||c.types.has('hills'));
r('wash','Sunscreen (SPF 30 or more)',c=>c.hot||c.types.has('beach')||c.types.has('hills')||c.types.has('trek'),null,false,c=>c.types.has('hills')?'UV is stronger at altitude':'');
r('wash','Hand sanitiser and tissues',A);
r('wash','Wet wipes',c=>['train','bus','car','bike'].includes(c.mode)||c.kids||c.babies);
r('wash','Shaving kit',c=>c.ex.has('shave'));
r('wash','Makeup and makeup remover',c=>c.ex.has('makeup'));
r('wash','Period products',c=>c.ex.has('period'));
r('wash','Contact lens case, solution and spare glasses',c=>c.ex.has('lenses'));
r('wash','Liquids over 100 ml go in the checked bag',c=>c.mode==='flight',null,false,'Airport security rule for cabin bags');
// health
r('health','Your daily medicines',c=>c.ex.has('meds'),null,false,'Enough for the trip plus 3 extra days, in the cabin bag');
r('health','Doctor\'s prescription copy',c=>c.ex.has('meds'));
r('health','Band-aids and antiseptic cream',A);
r('health','Paracetamol',A);
r('health','ORS packets',c=>c.hot||c.types.has('trek')||c.days>3);
r('health','Something for an upset stomach',A,null,false,'New food and water catch most travellers once');
r('health','Motion sickness tablets',c=>c.types.has('hills')||c.mode==='bus',null,false,'Hill roads are winding');
r('health','Mosquito repellent',c=>!c.cold&&(c.types.has('beach')||c.stay!=='hotel'||c.rainy||c.hot));
r('health','Cold and cough medicine',c=>c.cold);
r('health','Talk to a doctor about altitude sickness',c=>c.elev>=2500,null,false,c=>'The destination is about '+c.elev.toLocaleString('en-IN')+' m high. Rest on day one and drink plenty of water');
// electronics
r('tech','Phone and charger',A,null,true);
r('tech','Power bank',A,null,false,c=>c.mode==='flight'?'Cabin bag only: power banks aren\'t allowed in checked bags':'');
r('tech','Earphones',A,null,true);
r('tech','Extension board or multi-plug charger',c=>c.people>1||c.ex.has('laptop'),null,false,'Hotel rooms rarely have enough sockets');
r('tech','Laptop and charger',c=>c.ex.has('laptop')||c.types.has('work'));
r('tech','Camera, charger and spare memory cards',c=>c.ex.has('camera'));
r('tech','Torch or headlamp',c=>c.types.has('trek')||c.stay==='camp'||c.types.has('hills'),null,false,'For power cuts and dark trails');
r('tech','Download offline maps',c=>c.types.has('hills')||c.types.has('trek')||['car','bike'].includes(c.mode),null,false,'Signal drops in the hills and on highways');
// journey
r('trip','Water bottle',A,1,true);
r('trip','Snacks for the way',c=>c.mode!=='flight'||c.kids);
r('trip','Neck pillow',c=>['flight','train','bus'].includes(c.mode));
r('trip','Eye mask and earplugs',c=>['train','bus'].includes(c.mode)||(c.mode==='flight'&&c.days>1));
r('trip','Chain and small lock for bags',c=>['train','bus'].includes(c.mode),null,false,'To lock bags to the berth');
r('trip','Bedsheet and light blanket',c=>c.mode==='train',null,false,'Bedding is only provided in AC coaches');
r('trip','Shows and music downloaded',c=>['flight','train','bus'].includes(c.mode));
r('trip','Bag for dirty clothes',A);
r('trip','Plastic or zip bags for wet things',c=>c.rainy||c.types.has('beach')||c.ex.has('swim'));
r('trip','Phone holder and car charger',c=>c.mode==='car');
r('trip','Check tyres, spare tyre and tool kit',c=>c.mode==='car');
r('trip','Helmet (and one for the pillion)',c=>c.mode==='bike');
r('trip','Riding gloves and jacket',c=>c.mode==='bike');
r('trip','Rain cover for luggage and bungee cords',c=>c.mode==='bike');
r('trip','Puncture repair kit',c=>c.mode==='bike');
// activities
r('act','Backpack (40–60 L) with rain cover',c=>c.types.has('trek'));
r('act','Sleeping bag',c=>c.stay==='camp');
r('act','Trekking pole',c=>c.types.has('trek'));
r('act','Energy bars and dry fruits',c=>c.types.has('trek'));
r('act','Beach bag and waterproof phone pouch',c=>c.types.has('beach'));
r('act','Swimming goggles',c=>c.ex.has('swim'));
r('act','Iron or steamer (or ask the hotel)',c=>c.types.has('wedding')||c.types.has('work'));
r('act','Safety pins and a small sewing kit',c=>c.types.has('wedding'));
// kids
r('kids','Clothes',c=>c.kids,c=>c.outfits+2,'kid','Kids need more changes');
r('kids','Their favourite snacks',c=>c.kids);
r('kids','Toy, book or tablet with games',c=>c.kids);
r('kids','Kids\' fever medicine',c=>c.kids||c.babies,null,false,'Ask your doctor for the right dose before you go');
r('kids','A spare set of clothes in the hand bag',c=>c.kids);
// babies
r('baby','Diapers',c=>c.babies,c=>c.days*6+4,'baby');
r('baby','Baby wipes (packs)',c=>c.babies,c=>Math.max(2,Math.ceil(c.days/2)),false);
r('baby','Formula or baby food',c=>c.babies);
r('baby','Feeding bottles',c=>c.babies,2,'baby');
r('baby','Baby clothes',c=>c.babies,c=>c.days*2,'baby');
r('baby','Baby blanket',c=>c.babies,1,'baby');
r('baby','Diaper rash cream',c=>c.babies);
r('baby','Changing mat',c=>c.babies);
r('baby','Baby carrier',c=>c.babies);
// before you leave
r('go','Web check-in',c=>c.mode==='flight');
r('go','Share your plan and stay address with family',A);
r('go','Switch off the geyser and main switches',A);
r('go','Close the gas cylinder knob',A);
r('go','Ask a neighbour to water plants and collect parcels',c=>c.days>3);
r('go','Empty the dustbin and fridge leftovers',c=>c.days>2);
r('go','Set an out-of-office reply',c=>c.types.has('work')||c.ex.has('laptop'));
r('go','Charge your phone, power bank and camera',A);

function buildCtx(t){
  const days=t.days,w=t.wx;
  const hot=w?w.max>=30:t.types.includes('beach')&&!t.types.includes('hills');
  const cool=w?w.min<16:t.types.includes('hills');
  const cold=w?w.min<9:t.types.includes('hills');
  const freezing=w?w.min<=0:false;
  const rainy=w?w.rainDays>=Math.max(1,Math.round(w.n*.25)):false;
  const ex=new Set(t.extras),types=new Set(t.types);
  const outfits=ex.has('laundry')?Math.min(days,4):Math.min(days,10);
  return{days,outfits,hot,cool,cold,freezing,rainy,ex,types,mode:t.mode,stay:t.stay||'hotel',adults:t.adults,kids:t.kids,babies:t.babies,
    people:t.adults+t.kids,elev:Math.round(t.place&&t.place.elev||0),onlyBeach:types.size===1&&types.has('beach')};
}
function buildList(t){
  const c=buildCtx(t),out=[];
  R.forEach((x,i)=>{
    let on=false;try{on=!!x.when(c)}catch(e){}
    if(!on)return;
    let q=typeof x.q==='function'?x.q(c):x.q;
    let each='';
    if(q!=null){
      if(x.each==='kid'){each=c.kids>1?' each for '+c.kids+' kids':''}
      else if(x.each==='baby'){if(c.babies>1)q=q*c.babies}
      else if(x.each&&c.people>1)each=' each';
    }else if(x.each===true&&c.people>1){q='';each='one each'}
    const why=typeof x.why==='function'?x.why(c):x.why||'';
    out.push({id:x.id,cat:x.cat,name:x.name,q,each,why});
  });
  return out;
}

/* ---------- trips ---------- */
// trips saved before item ids were name-based used the item's position ('r12'); the list hadn't changed since, so map them across once
const OLD_ORDER=R.map(x=>x.id);
function upgradeTrip(t){
  if(!t||t.idv===2)return t;
  const fix=a=>(a||[]).map(id=>/^r\d+$/.test(id)?OLD_ORDER[+id.slice(1)]||id:id);
  t.checked=fix(t.checked);t.removed=fix(t.removed);t.idv=2;return t;
}
let trip=null;   // the open trip
function saveTrip(){
  if(!trip)return;const all=store.get('pr-trips',[]).filter(x=>x.id!==trip.id);
  all.unshift(trip);store.set('pr-trips',all.slice(0,20));$('tripsBtn').hidden=false;
}
const CODES={delhi:'DEL','new delhi':'DEL',mumbai:'BOM',goa:'GOI',panaji:'GOI',bengaluru:'BLR',bangalore:'BLR',chennai:'MAA',kolkata:'CCU',hyderabad:'HYD',amritsar:'ATQ',jaipur:'JAI',manali:'KUU',kullu:'KUU',leh:'IXL',srinagar:'SXR',shimla:'SLV',dehradun:'DED',rishikesh:'DED',varanasi:'VNS',udaipur:'UDR',kochi:'COK',pune:'PNQ',ahmedabad:'AMD',chandigarh:'IXC',agra:'AGR',darjeeling:'IXB',jalandhar:'JUC',lucknow:'LKO',indore:'IDR',bhopal:'BHO',port_blair:'IXZ','port blair':'IXZ',mysuru:'MYQ',mysore:'MYQ'};
const tagCode=p=>CODES[p.name.toLowerCase()]||p.name.replace(/[^A-Za-z]/g,'').slice(0,3).toUpperCase()||'TRP';
const fmtDate=s=>new Date(s+'T12:00').toLocaleDateString('en-IN',{day:'numeric',month:'short'});

async function makeList(){
  $('formErr').textContent='';
  const from=$('from').value,to=$('to').value;
  if(!$('place').value.trim())return $('formErr').textContent='Type where you\'re going.';
  if(!from||!to||to<from)return $('formErr').textContent='Check the dates: coming back must be on or after leaving.';
  if(!form.mode)return $('formErr').textContent='Pick how you\'re getting there.';
  const btn=$('makeBtn');btn.disabled=true;btn.textContent='Checking the weather…';
  try{
    if(!form.place){const res=await searchPlace($('place').value.trim()).catch(()=>[]);if(res.length)pickPlace(res[0]);else form.place={name:$('place').value.trim(),admin:'',country:'',lat:null,lon:null,elev:0}}
    const f=new Date(from+'T12:00'),tt=new Date(to+'T12:00'),days=Math.round((tt-f)/864e5)+1;
    let wx=null;
    if(form.place.lat!=null){try{wx=await getWeather(form.place,f,tt)}catch(e){wx=null}}
    const prev=trip&&trip.place&&trip.place.name===form.place.name&&trip.from===from?trip:null;
    trip={id:prev?prev.id:Date.now().toString(36),place:form.place,from,to,days,wx,types:[...form.types],mode:form.mode,stay:form.stay,extras:[...form.extras],
      adults:form.adults,kids:form.kids,babies:form.babies,checked:prev?prev.checked:[],custom:prev?prev.custom:[],removed:prev?prev.removed:[],made:Date.now(),idv:2};
    saveTrip();showTrip();
  }finally{btn.disabled=false;btn.textContent='Make my packing list'}
}

function wxText(w){
  if(!w)return'';
  const wet=w.min<=0?'rain or snow':'rain';
  const rain=w.rainDays?(w.rainDays===1?', '+wet+' likely on 1 day':', '+wet+' likely on '+w.rainDays+' days'):', little or no '+wet;
  return w.min+'° to '+w.max+'°C'+rain;
}
function showTrip(){
  const t=trip;
  $('form').hidden=true;$('result').hidden=false;
  $('tCode').textContent=tagCode(t.place);
  $('tPlace').textContent=t.place.name+(t.place.admin?', '+t.place.admin:'');
  $('tDates').textContent=fmtDate(t.from)+(t.to!==t.from?' – '+fmtDate(t.to):'')+' · '+t.days+(t.days===1?' day':' days')+' · '+(t.adults+t.kids+t.babies)+((t.adults+t.kids+t.babies)===1?' person':' people');
  $('tDates').textContent+=tripWhen(t);
  $('tWeather').textContent=t.wx?'🌡️ '+wxText(t.wx):'';
  const n=$('wxNote');
  if(!t.wx){n.hidden=false;n.textContent='Couldn\'t get the weather for this place, so the list goes by your trip type. Check the forecast a few days before you leave.'}
  else if(t.wx.src==='lastyear'){n.hidden=false;n.textContent='Your trip is too far ahead for a forecast, so this uses the weather on the same dates last year. Open this list again closer to the date for the real forecast.'}
  else if(t.wx.partial){n.hidden=false;n.textContent='The forecast only covers the first part of your trip. Check again closer to the date.'}
  else n.hidden=true;
  render();window.scrollTo({top:0,behavior:'smooth'});
  history.replaceState(null,'','#trip='+t.id);
}
function tripWhen(t){
  const d0=new Date(),today=new Date(d0.getFullYear(),d0.getMonth(),d0.getDate());
  const p=s=>{const [y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
  const a=Math.round((p(t.from)-today)/864e5),b=Math.round((p(t.to)-today)/864e5);
  return a>1?' · in '+a+' days':a===1?' · tomorrow':a===0?' · today':b>=0?' · on now':'';
}
function waText(t,items,done){
  const left=items.filter(x=>!done.has(x.id));
  const lines=CATS.map(([cat,icon,title])=>{const its=left.filter(x=>x.cat===cat);return its.length?'\n'+icon+' '+title+'\n'+its.map(x=>'☐ '+x.name+(x.q!=null&&x.q!==''?' × '+x.q+(x.each||''):'')).join('\n'):''}).filter(Boolean);
  return '🧳 Packing list for '+t.place.name+(left.length<items.length?' (still to pack: '+left.length+' of '+items.length+')':'')+'\n'+lines.join('\n');
}
function render(){
  const t=trip,items=buildList(t).filter(x=>!t.removed.includes(x.id)).concat(t.custom.map(x=>({...x,q:null,each:'',why:''})));
  const done=new Set(t.checked);let html='';
  for(const [cat,icon,title] of CATS){
    const its=items.filter(x=>x.cat===cat);if(!its.length)continue;
    const nDone=its.filter(x=>done.has(x.id)).length;
    html+='<div class="group"><h3><span aria-hidden="true">'+icon+'</span>'+esc(title)+'<span class="n">'+nDone+'/'+its.length+'</span></h3><ul>';
    for(const x of its){
      const q=x.q!=null&&x.q!==''?'<span class="q">× '+esc(x.q)+esc(x.each)+'</span>':x.each?'<span class="q">'+esc(x.each)+'</span>':'';
      html+='<li class="item'+(done.has(x.id)?' done':'')+'"><input type="checkbox" id="c_'+x.id+'" data-id="'+x.id+'"'+(done.has(x.id)?' checked':'')+'><label class="txt" for="c_'+x.id+'"><span class="nm">'+esc(x.name)+'</span>'+q+(x.why?'<span class="why">'+esc(x.why)+'</span>':'')+'</label><button class="del" data-del="'+x.id+'" aria-label="Remove '+esc(x.name)+'" title="Remove">×</button></li>';
    }
    html+='</ul></div>';
  }
  $('lists').innerHTML=html;
  const total=items.length,nd=items.filter(x=>done.has(x.id)).length;
  $('pBar').style.width=(total?nd/total*100:0)+'%';$('pText').textContent=nd+' of '+total+' packed';
  if(total&&nd===total)toast('All packed. Have a great trip!');
  $('waBtn').href='https://wa.me/?text='+encodeURIComponent(waText(t,items,done).slice(0,3500));
  $('addCat').innerHTML=CATS.filter(c=>c[0]!=='go').map(c=>'<option value="'+c[0]+'"'+(c[0]==='mine'?' selected':'')+'>'+esc(c[2])+'</option>').join('');
}
$('lists').addEventListener('change',e=>{
  const id=e.target.dataset.id;if(!id)return;
  const s=new Set(trip.checked);e.target.checked?s.add(id):s.delete(id);trip.checked=[...s];
  e.target.closest('.item').classList.toggle('done',e.target.checked);
  saveTrip();
  const items=document.querySelectorAll('#lists .item'),nd=document.querySelectorAll('#lists .item.done').length;
  $('pBar').style.width=(nd/items.length*100)+'%';$('pText').textContent=nd+' of '+items.length+' packed';
  const g=e.target.closest('.group');g.querySelector('.n').textContent=g.querySelectorAll('.item.done').length+'/'+g.querySelectorAll('.item').length;
  if(nd===items.length)toast('All packed. Have a great trip!');
});
$('lists').addEventListener('click',e=>{
  const id=e.target.dataset&&e.target.dataset.del;if(!id)return;
  if(id.startsWith('u'))trip.custom=trip.custom.filter(x=>x.id!==id);else trip.removed.push(id);
  trip.checked=trip.checked.filter(x=>x!==id);saveTrip();render();toast('Removed');
});
$('addForm').onsubmit=e=>{
  e.preventDefault();const v=$('addIn').value.trim();if(!v)return;
  trip.custom.push({id:'u'+Date.now().toString(36),cat:$('addCat').value,name:v.slice(0,80)});$('addIn').value='';saveTrip();render();
};
$('editBtn').onclick=()=>{loadForm(trip);$('result').hidden=true;$('form').hidden=false;window.scrollTo({top:0})};
$('printBtn').onclick=()=>window.print();
$('waBtn').onclick=()=>{const t=trip,items=buildList(t).filter(x=>!t.removed.includes(x.id)).concat(t.custom.map(x=>({...x,q:null,each:'',why:''})));$('waBtn').href='https://wa.me/?text='+encodeURIComponent(waText(t,items,new Set(t.checked)).slice(0,3500))};
let undoTicks=null;
function resetReturn(){const b=$('returnBtn');clearTimeout(b._t);b.textContent='Packing to come home';undoTicks=null}
$('returnBtn').onclick=()=>{
  const b=$('returnBtn');
  if(undoTicks){trip.checked=undoTicks;saveTrip();render();resetReturn();toast('Ticks are back.');return}
  if(!trip.checked.length){toast('Nothing ticked yet.');return}
  undoTicks=[...trip.checked];trip.checked=[];saveTrip();render();
  toast('Everything unticked for the trip home. Tap Undo if that was a mistake.');
  b.textContent='Undo';clearTimeout(b._t);b._t=setTimeout(resetReturn,10000);
};
$('hideBtn').onclick=()=>{const on=$('hideBtn').getAttribute('aria-pressed')!=='true';$('hideBtn').setAttribute('aria-pressed',String(on));$('lists').classList.toggle('hidepacked',on)};
function loadForm(t){
  form.place=t.place;$('place').value=t.place.name+(t.place.admin?', '+t.place.admin:'');$('from').value=t.from;$('to').value=t.to;
  form.types=new Set(t.types);form.mode=t.mode;form.stay=t.stay;form.extras=new Set(t.extras);
  setChips('types',t.types);setChips('mode',[t.mode]);setChips('stay',[t.stay]);setChips('extras',t.extras);
  ['adults','kids','babies'].forEach(k=>{form[k]=t[k];$(k).textContent=t[k]});
}

/* share: the whole trip travels in the link, so nothing is stored on a server */
const b64e=s=>btoa(unescape(encodeURIComponent(s))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const b64d=s=>decodeURIComponent(escape(atob(s.replace(/-/g,'+').replace(/_/g,'/'))));
$('shareBtn').onclick=async()=>{
  const {id,made,...rest}=trip;const url=location.origin+location.pathname+'#s='+b64e(JSON.stringify(rest));
  const text='Packing list for '+trip.place.name;
  if(navigator.share){try{await navigator.share({title:text,text,url});return}catch(e){if(e.name==='AbortError')return}}
  try{await navigator.clipboard.writeText(url);toast('Link copied. Anyone with it gets their own copy of this list.')}catch(e){prompt('Copy this link',url)}
};

/* my trips */
function openTrips(){
  const all=store.get('pr-trips',[]);
  $('tripsList').innerHTML=all.length?all.map(t=>'<li><span><b>'+esc(t.place.name)+'</b><small>'+fmtDate(t.from)+' · '+t.days+(t.days===1?' day':' days')+' · '+t.checked.length+' packed</small></span><button class="ghost small" data-open="'+t.id+'">Open</button><button class="ghost small" data-rm="'+t.id+'" aria-label="Delete trip to '+esc(t.place.name)+'">Delete</button></li>').join(''):'<li>No saved trips yet.</li>';
  $('tripsModal').hidden=false;
}
$('tripsBtn').onclick=openTrips;$('closeTrips').onclick=()=>$('tripsModal').hidden=true;
$('newTrip').onclick=()=>{$('tripsModal').hidden=true;trip=null;history.replaceState(null,'','./');$('result').hidden=true;$('form').hidden=false;window.scrollTo({top:0})};
$('tripsList').onclick=e=>{
  const o=e.target.dataset.open,rm=e.target.dataset.rm;
  if(o){trip=upgradeTrip(store.get('pr-trips',[]).find(x=>x.id===o));if(trip){$('tripsModal').hidden=true;showTrip()}}
  if(rm){store.set('pr-trips',store.get('pr-trips',[]).filter(x=>x.id!==rm));if(trip&&trip.id===rm){trip=null;$('result').hidden=true;$('form').hidden=false}openTrips()}
};
$('tripsModal').onclick=e=>{if(e.target===$('tripsModal'))$('tripsModal').hidden=true};
document.addEventListener('keydown',e=>{if(e.key==='Escape')$('tripsModal').hidden=true});
$('makeBtn').onclick=makeList;

/* boot */
(function(){
  const all=store.get('pr-trips',[]).map(upgradeTrip);if(all.length)store.set('pr-trips',all);$('tripsBtn').hidden=!all.length;
  const h=location.hash;
  if(h.startsWith('#s=')){
    try{const t=upgradeTrip(JSON.parse(b64d(h.slice(3))));trip={...t,id:Date.now().toString(36),made:Date.now()};saveTrip();showTrip();toast('Here\'s the shared list. It\'s now saved on this device too.');return}catch(e){toast('That link is broken.')}
  }
  if(h.startsWith('#trip=')){const t=all.find(x=>x.id===h.slice(6));if(t){trip=t;showTrip();return}}
})();
if('serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));
