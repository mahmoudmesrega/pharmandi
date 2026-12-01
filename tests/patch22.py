import re
p='/tmp/mainrepo/site/index.html'; s=open(p,encoding='utf-8').read()
cp=s
# images
s=s.replace("{img:'machines/racking.jpg', name:{en:'Cleanroom wipes","{img:'supplies/wipes.jpg', ex:1, name:{en:'Cleanroom wipes",1)
s=s.replace("{img:'machines/palletizer.jpg', name:{en:'Sterile bags","{img:'none', ex:1, name:{en:'Sterile bags",1)
s=s.replace("{img:'machines/sifter.jpg', name:{en:'Filters","{img:'supplies/hepa.jpg', ex:1, name:{en:'Filters",1)
s=s.replace("{cat:'part', img:'machines/mill.jpg', name:","{cat:'part', img:'none', ex:1, name:",1)
# ph
s=s.replace("""function ph(img,alt,label){
  img = img || stockPhoto(alt);""","""function ph(img,alt,label){
  if(img==='none') return '<div class="ph noimg"><span>'+pick(0,'Illustration only. No photo for this example.','توضيحي فقط. مفيش صورة للمثال ده.','Nur Illustration. Kein Foto f\\u00fcr dieses Beispiel.')+'</span></div>';
  img = img || stockPhoto(alt);""",1)
s=s.replace("  .badge.sample{","  .ph.noimg{display:flex;align-items:center;justify-content:center;background:repeating-linear-gradient(45deg,#eef2f8,#eef2f8 12px,#e4eaf3 12px,#e4eaf3 24px);color:#44597a;text-align:center;padding:12px;font-size:13px;font-weight:600}\n  .badge.sample{",1)
# example badge on parts + supplies
ex="'<span class=\"badge sample\">'+pick(0,'Example listing','مثال توضيحي','Beispielanzeige')+'</span>'"
s=s.replace("<span class=\"badge spare\">'+t('spare_badge')+'</span></div><h3>'+sp.name[LANG]","<span class=\"badge spare\">'+t('spare_badge')+'</span> '+"+ex+"+'</div><h3>'+sp.name[LANG]",1)
s=s.replace("html += '<article class=\"card\">'+heartBtn(sid)+ph(s.img,s.name.en)+\n      '<div class=\"bd\"><h3>'","html += '<article class=\"card\">'+heartBtn(sid)+ph(s.img,s.name.en)+\n      '<div class=\"bd\"><div style=\"display:flex;gap:8px\">'+"+ex+"+'</div><h3>'",1)
# optional photos
s=s.replace("  if(!slImgs.length){ err.textContent=t('sell_need_photo'); return; }\n","  err.textContent='';\n",1)
s=s.replace("""    while(JSON.stringify(ad.images).length>700000 && ad.images.length>1) ad.images.pop();
    if(JSON.stringify(ad.images).length>700000){ m.textContent=pick(0,'The picture is too large to store. Try a smaller one.','الصورة كبيرة على التخزين. جرب صورة أصغر.','Das Bild ist zu gro\\u00df zum Speichern. Bitte ein kleineres w\\u00e4hlen.'); return; }
""","",1)
# size checks on add
old=s[s.index("  for(var i=0;i<fl.length;i++){ if(slImgs.length>=4)"):s.index("  slRender();\n});\nvar sellBtns")]
new="""  for(var i=0;i<fl.length;i++){ if(slImgs.length>=4){ err.textContent=pick(0,'Maximum 4 pictures. The others were not added.','أقصى حد 4 صور. الباقي مااتضافش.','Maximal 4 Bilder. Die \\u00fcbrigen wurden nicht hinzugef\\u00fcgt.'); break; }
    if(!/^image\\/(png|jpeg|webp)$/.test(fl[i].type)){ err.textContent=pick(0,'"'+fl[i].name+'" skipped: only PNG, JPG or WebP.','"'+fl[i].name+'" اتخطى: PNG أو JPG أو WebP بس.','"'+fl[i].name+'" \\u00fcbersprungen: nur PNG, JPG oder WebP.'); continue; }
    if(fl[i].size>MAX_SRC){ var mb=(fl[i].size/1048576).toFixed(1); err.textContent=pick(0,'"'+fl[i].name+'" is '+mb+' MB. The limit is 8 MB per picture. It was not added.','"'+fl[i].name+'" حجمها '+mb+' ميجا. الحد 8 ميجا للصورة. ماااتضافتش.','"'+fl[i].name+'" hat '+mb+' MB. Das Limit ist 8 MB pro Bild. Nicht hinzugef\\u00fcgt.'); continue; }
    try{ var u=await shrinkImage(fl[i]); var tot=slImgs.reduce(function(a,b){return a+b.length;},0)+u.length;
      if(tot>MAX_TOT){ err.textContent=pick(0,'"'+fl[i].name+'" was not added: the pictures together would reach '+Math.round(tot/1000)+' KB after shrinking. The limit is '+Math.round(MAX_TOT/1000)+' KB in total. Remove one picture first.','"'+fl[i].name+'" ماااتضافتش: الصور مع بعض هتوصل '+Math.round(tot/1000)+' ك.ب بعد التصغير. الحد '+Math.round(MAX_TOT/1000)+' ك.ب. شيل صورة الأول.','"'+fl[i].name+'" nicht hinzugef\\u00fcgt: zusammen '+Math.round(tot/1000)+' KB nach dem Verkleinern, Limit '+Math.round(MAX_TOT/1000)+' KB. Bitte zuerst ein Bild entfernen.'); continue; }
      slImgs.push(u); }catch(e){ err.textContent=pick(0,'"'+fl[i].name+'" could not be read.','"'+fl[i].name+'" مش قابلة للقراءة.','"'+fl[i].name+'" konnte nicht gelesen werden.'); } }
"""
s=s.replace(old,new,1)
s=s.replace("var slImgs=[];","var slImgs=[]; var MAX_SRC=8*1048576, MAX_TOT=600000;",1)
# hints
s=s.replace('"sell_photos_hint": "Up to 4 pictures (PNG, JPG or WebP). They are shrunk to fit."','"sell_photos_hint": "Optional. Up to 4 pictures (PNG, JPG or WebP), 8 MB each. They are shrunk to about 900 px, and about 600 KB in total is allowed."')
s=s.replace('"sell_photos_hint": "Bis zu 4 Bilder (PNG, JPG oder WebP). Sie werden verkleinert."','"sell_photos_hint": "Optional. Bis zu 4 Bilder (PNG, JPG oder WebP), je 8 MB. Sie werden auf ca. 900 px verkleinert, insgesamt sind ca. 600 KB erlaubt."')
s=s.replace('"sell_photos_hint": "لحد 4 صور (PNG أو JPG أو WebP). بتتصغر تلقائياً."','"sell_photos_hint": "اختياري. لحد 4 صور (PNG أو JPG أو WebP)، 8 ميجا للصورة. بتتصغر لحوالي 900 بكسل، والمجموع المسموح حوالي 600 ك.ب."')
open(p,'w',encoding='utf-8').write(s)
print(cp!=s)
