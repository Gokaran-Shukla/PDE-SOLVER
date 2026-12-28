"""Print the computed output and solutions of a chapter for review."""
import json,re,html,sys
for f in sys.argv[1:]:
    d=json.load(open(f'site/ch/{f}.json')); print('=====',f)
    for s in d['text']:
        for m in re.findall(r'<pre class="out">(.*?)</pre>',s['h'],re.S): print('OUT:',html.unescape(m))
    for p in d['problems']:
        t=re.sub(r'</t[dh]>',' | ',p['a']); t=re.sub(r'</tr>\n?','\n',t); t=re.sub(r'<[^>]+>','',t); print('--',p['t'],'\n',re.sub(r'\n\s*\n+','\n',html.unescape(t)))
