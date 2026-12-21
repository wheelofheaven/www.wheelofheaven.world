#!/usr/bin/env python3
"""Emphasis that Markdown leaves as literal asterisks, turned into tags.

CommonMark does not close `**…。**` when a letter follows directly, nor open
`**「…` after one. Chinese, Japanese and Korean pages are full of both, so
readers saw the asterisks. This script finds the pairs that do not render and
writes them as <strong> / <em>; pairs that render stay Markdown.

    python3 scripts/fix_emphasis.py           list what would change
    python3 scripts/fix_emphasis.py --write   change it

Run it after a translation pass, from the root of www.
"""
import collections
import glob
import re
import sys
import unicodedata

W ='--write' in sys.argv
def punct(c): return bool(c) and unicodedata.category(c)[0] in 'PS'
def ws(c): return not c or c.isspace()
def left(p,n): return not ws(n) and (not punct(n) or ws(p) or punct(p))
def right(p,n): return not ws(p) and (not punct(p) or ws(n) or punct(n))
OPAQUE=re.compile(r'(```.*?```|~~~.*?~~~|`[^`\n]+`|\{\{.*?\}\}|\{%.*?%\}|<[a-zA-Z/!][^>]*>|\]\([^)\s]*\))',re.S)
B=re.compile(r'(?<![\\*])\*\*(?=[^\s*])((?:[^*]|\*(?!\*))+?)(?<=[^\s*\\])\*\*(?!\*(?!\S*\*))')
B2=re.compile(r'(?<![\\*])\*\*(?=[^\s*])([^*]+?)(?<=[^\s*\\])\*\*')
# "*h, *ḥ": a star before a Latin letter after a space marks a reconstructed form.
I=re.compile(r'(?<![\\*])\*(?=[^\s*])([^*]+?)(?<=[^\s*\\])\*(?!\*)')
def fix_par(t,stat):
    keep=[]
    def hide(m):
        keep.append(m[0]);return chr(0xE000+len(keep)-1) if len(keep)<6000 else m[0]
    # a hidden piece keeps the class of its outer characters: all are punctuation
    x=OPAQUE.sub(hide,t)
    def ch(c): return '<' if c and 0xE000<=ord(c)<0xF800 else c
    def run(rx,tag,x):
        out=[];pos=0
        for m in rx.finditer(x):
            p=ch(x[m.start()-1]) if m.start() else '';a=ch(m[1][0]);z=ch(m[1][-1]);n=ch(x[m.end()]) if m.end()<len(x) else ''
            if left(p,a) and right(z,n): continue
            if m[1].lstrip().startswith(('h ','ḥ','ḫ','gʷ')): continue  # reconstructed forms, not marks
            stat.append((tag,m[0].replace('\n',' ')[:60],x[m.end():m.end()+4]))
            out.append(x[pos:m.start()]+f'<{tag}>{m[1]}</{tag}>');pos=m.end()
        return ''.join(out)+x[pos:]
    x=run(B2,'strong',x);x=run(I,'em',x)
    return re.sub('[\ue000-\uf7ff]',lambda m:keep[ord(m[0])-0xE000],x)
def fix(s,stat):
    m=re.match(r'\s*\+\+\+\n.*?\n\+\+\+\n',s,re.S)
    if not m: return s
    h,b=s[:m.end()],s[m.end():]
    parts=re.split(r'(\n[ \t]*\n|\n(?=[ \t]*(?:[-*+]|\d+[.)])[ \t]|#{1,6} |\||>[ \t]*\n))',b)
    # Footnotes live in the frontmatter and are Markdown too.
    h=re.sub(r'(\{ content = ")((?:[^"\\\n]|\\.)*)(")',lambda m:m[1]+fix_par(m[2],stat)+m[3],h)
    return h+''.join(p if i%2 else fix_par(p,stat) for i,p in enumerate(parts))
if __name__=='__main__':
    c=collections.Counter();files=0;ex=collections.defaultdict(list)
    for p in sorted(glob.glob('content/**/*.md',recursive=True)):
        s=open(p,encoding='utf8').read();st=[];t=fix(s,st)
        if t!=s:
            files+=1;l=p.split('/')[1];l=l if l in('de','fr','es','ru','ja','zh','zh-Hant','ko','he') else 'en'
            c[l]+=len(st);ex[l]+=[(p.split('/')[-1],)+y for y in st]
            if W: open(p,'w',encoding='utf8').write(t)
    print(files,dict(c))
    for l in ex:
        print('==',l)
        for y in ex[l][::max(1,len(ex[l])//9)][:10]: print('  ',y)
