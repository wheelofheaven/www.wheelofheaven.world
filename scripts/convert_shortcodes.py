#!/usr/bin/env python3
"""Convert old Zola shortcode calls in Markdown to component calls (Zola 0.23+).

  {% wiki(slug="elohim") %}Elohim{% end %}  ->  {% <wiki slug="elohim"> %}Elohim{% </wiki> %}
  {{ cite(id="1", text="[1]") }}            ->  {{ <cite id="1" text="[1]" /> }}

Usage: python3 scripts/convert_shortcodes.py FILE.md|DIRECTORY ...

Safe to run twice: calls already in the new form are left alone. Anything it
cannot read is printed and left as it is.
"""
import re,sys,pathlib
OP=re.compile(r'\{([{%])(-?)\s*(\w+)\s*\('); ARG=re.compile(r'\s*(\w+)\s*=\s*("[^"]*"|\'[^\']*\'|`[^`]*`|[^,\s)"\'`]+)\s*,?')
CLOSE=re.compile(r'\s*\)\s*(-?)[%}]\}'); END=re.compile(r'\{%(-?)\s*end\s*(-?)%\}')
def convert(t,where=''):
    out=[];p=0;stack=[];bad=[]
    for m in re.finditer(r'\{[{%]',t):
        if m.start()<p: continue
        e=END.match(t,m.start())
        if e:
            if not stack: bad.append((where,'stray end')); continue
            out+=[t[p:m.start()],f'{{%{e[1]} </{stack.pop()}> {e[2]}%}}']; p=e.end(); continue
        if re.match(r'\{[{%]-?\s*</?\w',t[m.start():]): continue
        o=OP.match(t,m.start())
        if not o: bad.append((where,t[m.start():m.start()+60])); continue
        q=o.end(); a=[]
        while (g:=ARG.match(t,q)):
            v=g[2]
            if v[0] in"'`": v='"'+v[1:-1]+'"' if '"' not in v else '{'+v+'}'
            elif v[0]!='"': v='{'+v+'}'
            a.append(f'{g[1]}={v}'); q=g.end()
        c=CLOSE.match(t,q)
        if not c: bad.append((where,t[m.start():m.start()+120])); continue
        s=' '.join([o[3]]+a)
        if o[1]=='{': out+=[t[p:m.start()],f'{{{{{o[2]} <{s} /> {c[1]}}}}}']
        else: out+=[t[p:m.start()],f'{{%{o[2]} <{s}> {c[1]}%}}']; stack.append(o[3])
        p=c.end()
    out.append(t[p:])
    if stack: bad.append((where,f'unclosed {stack}'))
    return ''.join(out),bad
if __name__=='__main__':
    n=0
    for r in sys.argv[1:]:
        for f in ([pathlib.Path(r)] if r.endswith('.md') else pathlib.Path(r).rglob('*.md')):
            t=f.read_bytes().decode()
            if '{{' not in t and '{%' not in t: continue
            o,b=convert(t,str(f)); n+=o!=t
            for x in b: print(*x)
            if o!=t: f.write_bytes(o.encode())
    print(n,'files converted')
