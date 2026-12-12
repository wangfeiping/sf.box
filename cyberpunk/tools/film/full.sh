./p pt/tone.py init
[ -z "$NB" ] && SK=$SK ./p pt/bake.py 2>/dev/null | tail -1 && ./p pt/circ.py app/assets | tail -1
node tool/export.mjs | grep -E 'strands'; ./p pt/relight.py | tail -1; bash tool/pub.sh </dev/null
BARE=2 PRE=bare node tool/cmp.mjs v134,v152,v164,v176,v192,v208,v238 x.png | grep -v 404; ./p pt/tone.py fit; bash tool/pub.sh </dev/null
BARE=1 PRE=bare node tool/cmp.mjs v134,v152,v164,v176,v192,v208,v238 x.png | grep -v 404; ./p pt/tone.py again; bash tool/pub.sh </dev/null
node tool/cmp.mjs v134,v170,v200,dark c1.png | grep -v 404
node tool/cmp.mjs f00,f06,f20,smile c2.png | grep -v 404
