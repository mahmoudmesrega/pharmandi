import io
p='firestore.transition.rules'
s=open(p).read()
old = """      let ms = d.dayStart is timestamp ? d.dayStart.toMillis() : 0;
      let pNew = /databases/$(database)/documents/counters/$(prefix + '_' + request.auth.uid + '_' + string(ms));
      let pOld = /databases/$(database)/documents/counters/$(prefix + '_' + request.auth.uid + '_' + d.day);
      let newShape = d.dayStart is timestamp
        && ms % 86400000 == 0
        && request.time >= d.dayStart
        && request.time < d.dayStart + duration.value(24, 'h');
      let oldShape = !(d.dayStart is timestamp)
        && d.day is string
        && d.day.matches('[0-9]{4}-[0-9]{2}-[0-9]{2}');"""
new = """      let hasStart = d.keys().hasAny(['dayStart']);
      let ms = hasStart ? d.dayStart.toMillis() : 0;
      let pNew = /databases/$(database)/documents/counters/$(prefix + '_' + request.auth.uid + '_' + string(ms));
      let pOld = /databases/$(database)/documents/counters/$(prefix + '_' + request.auth.uid + '_' + d.day);
      let newShape = hasStart
        && d.dayStart is timestamp
        && ms % 86400000 == 0
        && request.time >= d.dayStart
        && request.time < d.dayStart + duration.value(24, 'h');
      let oldShape = !hasStart
        && d.day is string
        && d.day.matches('[0-9]{4}-[0-9]{2}-[0-9]{2}');"""
assert old in s, 'transition anchor missing'
open(p,'w').write(s.replace(old,new))

p2='firestore.rules'
t=open(p2).read()
old2 = "      let ms = d.dayStart is timestamp ? d.dayStart.toMillis() : 0;"
new2 = "      let ms = d.keys().hasAny(['dayStart']) ? d.dayStart.toMillis() : 0;"
assert old2 in t, 'strict anchor missing'
open(p2,'w').write(t.replace(old2,new2))

for f in ['ph05-transition.test.mjs','ph05-day-cap.test.mjs']:
    u=open(f).read()
    if 'clearFirestore' not in u:
        anchor="let pass = 0, fail = 0;"
        u=u.replace(anchor,"await env.clearFirestore();\n\n"+anchor,1)
        open(f,'w').write(u)
print('patched ok')
