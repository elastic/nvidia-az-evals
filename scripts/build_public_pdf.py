#!/usr/bin/env python3
"""Build the public report from sanitized measurement data and setup text.

Requires reportlab. Run from any directory; no private source tree is needed.
"""
import json
import re
from html import escape, unescape
from html.parser import HTMLParser
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.graphics.shapes import Drawing, Rect, String, Line, Polygon
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak,
    KeepTogether, Preformatted, Image,
)

ROOT = Path(__file__).resolve().parents[1]
REPORT = ROOT / 'nvidia'
DATA = json.loads((REPORT / 'data/brief-data.json').read_text())
NARRATIVE = json.loads((REPORT / 'data/presentation-text.json').read_text())['replacements']
INK = colors.HexColor('#163f4b')
TEAL = colors.HexColor('#007f86')
GREEN = colors.HexColor('#76b900')
PALE = colors.HexColor('#edf4f5')
GRAY = colors.HexColor('#51636b')
WIDTH = A4[0] - 36 * mm
styles = getSampleStyleSheet()
styles.add(ParagraphStyle(name='BodyPublic', fontName='Helvetica', fontSize=9,
                          leading=13, textColor=INK, spaceAfter=7))
styles.add(ParagraphStyle(name='SmallPublic', parent=styles['BodyPublic'], fontSize=7.5, leading=10))
styles.add(ParagraphStyle(name='TitlePublic', fontName='Helvetica-Bold', fontSize=25,
                          leading=29, textColor=INK, spaceAfter=14))
styles.add(ParagraphStyle(name='H1Public', fontName='Helvetica-Bold', fontSize=17,
                          leading=21, textColor=INK, spaceAfter=12, keepWithNext=True))
styles.add(ParagraphStyle(name='H2Public', fontName='Helvetica-Bold', fontSize=11,
                          leading=15, textColor=TEAL, spaceBefore=10, spaceAfter=7, keepWithNext=True))
styles.add(ParagraphStyle(name='CodePublic', fontName='Courier', fontSize=8,
                          leading=10.5, textColor=INK, backColor=PALE, borderPadding=6,
                          spaceAfter=9))

def clean(text):
    if isinstance(text,str):text=NARRATIVE.get(text,text)
    text = unescape(str(text)).replace('\u00a0', ' ')
    return text.translate(str.maketrans({'\u2011':'-', '\u2013':'-', '\u2014':' - ', '\u2192':' > ', '\u00d7':' x ', '\u2264':'<=', '\u2265':'>=', '\u2026':'...', '\u2022':'-'}))

def p(text, style='BodyPublic'):
    return Paragraph(escape(clean(text)).replace('\n', '<br/>'), styles[style])

def h(text): return p(text, 'H1Public')

def table(rows, widths=None, header=True):
    rows = [[p(v, 'SmallPublic') for v in row] for row in rows]
    t = Table(rows, colWidths=widths, repeatRows=1 if header else 0, hAlign='LEFT')
    cmds = [('VALIGN',(0,0),(-1,-1),'TOP'), ('LEFTPADDING',(0,0),(-1,-1),7),
            ('RIGHTPADDING',(0,0),(-1,-1),7), ('TOPPADDING',(0,0),(-1,-1),7),
            ('BOTTOMPADDING',(0,0),(-1,-1),7), ('LINEBELOW',(0,0),(-1,0),0.8,TEAL),
            ('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.white,PALE])]
    if header: cmds.append(('BACKGROUND',(0,0),(-1,0),PALE))
    t.setStyle(TableStyle(cmds))
    return t

def architecture():
    d = Drawing(WIDTH, 210)
    boxes = [
        (0,146,WIDTH,48,'Elastic Security / AlertZero','Triage | AD | Tuning | Coverage | Hunt | Forensics'),
        (0,83,WIDTH,44,'Elastic inference endpoint > authenticated HTTPS','Dynamo KV-aware routing + etcd / event discovery'),
        (0,6,WIDTH/2-7,58,'NIM replica A - Ultra 550B','B200 GPUs 0-3 | TP4 / EP4'),
        (WIDTH/2+7,6,WIDTH/2-7,58,'NIM replica B - Ultra 550B','B200 GPUs 4-7 | TP4 / EP4'),
    ]
    for x,y,w,hh,title,sub in boxes:
        d.add(Rect(x,y,w,hh,rx=5,ry=5,fillColor=PALE,strokeColor=TEAL,strokeWidth=0.8))
        d.add(String(x+w/2,y+hh-19,title,fontName='Helvetica-Bold',fontSize=9.3,textAnchor='middle',fillColor=INK))
        d.add(String(x+w/2,y+12,sub,fontName='Helvetica',fontSize=7.7,textAnchor='middle',fillColor=GRAY))
    for x,y1,y2 in [(WIDTH/2,146,127),(WIDTH/4,83,64),(WIDTH*3/4,83,64)]:
        d.add(Line(x,y1,x,y2,strokeColor=TEAL))
        d.add(Polygon([x-3,y2+5,x+3,y2+5,x,y2],fillColor=TEAL,strokeColor=TEAL))
    return d

class Node:
    def __init__(self, tag='', attrs=None):
        self.tag, self.attrs, self.children = tag, dict(attrs or []), []
    def text(self):
        return ''.join(c if isinstance(c,str) else c.text() for c in self.children)
    def find(self, ident):
        if self.attrs.get('id') == ident: return self
        for c in self.children:
            if isinstance(c,Node):
                r=c.find(ident)
                if r is not None: return r
        return None

class Tree(HTMLParser):
    void={'area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr'}
    def __init__(self, html):
        super().__init__(convert_charrefs=True)
        self.root=Node('root'); self.stack=[self.root]; self.feed(html)
    def handle_starttag(self, tag, attrs):
        n=Node(tag,attrs); self.stack[-1].children.append(n)
        if tag not in self.void:self.stack.append(n)
    def handle_endtag(self, tag):
        for i in range(len(self.stack)-1,0,-1):
            if self.stack[i].tag==tag:
                self.stack=self.stack[:i];break
    def handle_data(self, data):self.stack[-1].children.append(data)

def blocks(node):
    """Readable setup export with wrapping code, tables and ordered headings."""
    out=[]
    if node is None:return out
    for c in node.children:
        if not isinstance(c,Node):continue
        t=c.tag
        if t in ['script','style','svg','img','figure','button','nav']:continue
        txt=re.sub(r'\s+',' ',c.text()).strip()
        if not txt:continue
        if t in ['h1','h2']:out.append(h(txt))
        elif t in ['h3','h4']:out.append(p(txt,'H2Public'))
        elif t in ['p','li','dt','dd','figcaption']:
            def rich(n):
                if isinstance(n,str):return escape(clean(n))
                content=''.join(rich(ch) for ch in n.children)
                if n.tag=='a' and n.attrs.get('href','').startswith('https://'):
                    return '<link color="#007f86" href="'+escape(n.attrs['href'],quote=True)+'">'+content+'</link>'
                if n.tag in ['strong','b']:return '<b>'+content+'</b>'
                if n.tag=='br':return '<br/>'
                return content
            out.append(Paragraph(('- ' if t=='li' else '')+rich(c),styles['BodyPublic']))
        elif t=='pre':
            # Code text wraps instead of shrinking or overflowing the page.
            code=clean(c.text())
            lines=[]
            import textwrap
            for line in code.splitlines():
                lines.extend(textwrap.wrap(line,99,replace_whitespace=False,drop_whitespace=False) or [''])
            out.append(Preformatted('\n'.join(lines),styles['CodePublic'],maxLineLength=100))
        elif t=='table':
            rows=[]
            def tr(n):
                if n.tag=='tr':
                    cells=[re.sub(r'\s+',' ',z.text()).strip() for z in n.children if isinstance(z,Node) and z.tag in ['th','td']]
                    if cells:rows.append(cells)
                else:
                    for z in n.children:
                        if isinstance(z,Node):tr(z)
            tr(c)
            if rows:
                n=max(map(len,rows));rows=[r+['']*(n-len(r)) for r in rows]
                out.append(table(rows,[WIDTH/n]*n))
                out.append(Spacer(1,8))
        else:out.extend(blocks(c))
    return out

def footer(canvas, doc):
    canvas.saveState()
    canvas.setStrokeColor(TEAL);canvas.line(18*mm,17*mm,A4[0]-18*mm,17*mm)
    canvas.setFillColor(GRAY);canvas.setFont('Helvetica',7)
    canvas.drawString(18*mm,12*mm,'Elastic + NVIDIA | Public evaluation edition | 30 November 2026')
    canvas.drawRightString(A4[0]-18*mm,12*mm,str(doc.page))
    canvas.restoreState()

def build():
    logos=[]
    for filename in ['elastic-pdf.png','nvidia-pdf.png']:
        img=Image(str(REPORT/'assets'/filename))
        scale=min(115/img.imageWidth,32/img.imageHeight)
        img.drawWidth=img.imageWidth*scale;img.drawHeight=img.imageHeight*scale
        logos.append(img)
    brand=Table([logos],colWidths=[WIDTH/2,WIDTH/2])
    brand.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'MIDDLE'),('ALIGN',(0,0),(0,0),'LEFT'),('ALIGN',(1,0),(1,0),'RIGHT'),('LEFTPADDING',(0,0),(-1,-1),0),('RIGHTPADDING',(0,0),(-1,-1),0)]))
    story=[brand,Spacer(1,20),p('AlertZero on NVIDIA NIM','TitlePublic'),p('Deployment, measured performance and customer setup','H2Public'),
           p('Evaluated by Elastic and validated by NVIDIA. Public edition of the reference configuration, measurements and setup guidance; no vendor certification or customer SLA is claimed.'),
           architecture(), Spacer(1,10),
           p('One 8 x B200 node runs two full Nemotron 3 Ultra replicas. Each 550B-A55B NVFP4 replica spans four GPUs. NIM 3.0 and Dynamo provide KV-aware routing; all six AlertZero workers can use the local model through Elastic inference.'),
           p('Native functional checks used the restored eight-GPU baseline. The separate synthetic AD load tests used candidate settings that were subsequently rolled back. Keep these evidence sets separate.'),
           p('Customer guidance','H2Public'),
           p('Use the eight-B200 deployment as the reference starting point. Size a customer pilot using actual pipeline arrival rates, prompt sizes and latency/quality targets. Replay customer workloads before changing the context limit, concurrency or model.'),
           p('The public website includes the interactive workload estimator, golden synthetic expectations, per-test token records, comparison results and the configuration kit. Internal host details, source environment links, raw traces and unredacted product captures are excluded.'),
           p('https://nvidia-az.secpms.co/','SmallPublic'), PageBreak(),
           h('Measured synthetic AD workload'),
           p('End-to-end synthetic Attack Discovery: generation > persistence > review. Each listed eight-GPU arm completed 20 pipelines. The admission cap is pipelines, not simultaneous model requests.'),
    ]
    prof={p['id']:p for p in DATA['profiles']}
    rows=[['Pipelines in flight','Pipelines / hour','Mean','Sample p95','Peak model RPCs']]
    for ident,peak in [('ultra8',15),('ultra8batch',20)]:
        x=prof[ident]
        rows.append([str(x['concurrency']),f"{x['rate']*60:.1f}",f"{x['mean_s']:.1f} s",f"{x['p95_s']:.1f} s",str(peak)])
    story += [table(rows,[WIDTH*.20,WIDTH*.23,WIDTH*.18,WIDTH*.18,WIDTH*.21]),Spacer(1,12),
              p('Observed throughput, not maximum capacity','H2Public'),
              p('The achieved completion rate rose when the admission cap increased from 5 to 10. These are observed achieved rates, not measurements of maximum sustainable capacity. They are subject to the quality limitations below and do not guarantee correct completed investigations.'),
              p('At 10 pipelines in flight, the recorded run averaged about 35 model requests per minute and 913 output tokens per second. Fan-out produced up to 20 simultaneous model requests. GPU busy time is NVML time-active; it does not measure compute saturation.'),
              p('Exact model-call token totals','H2Public')]
    rows=[['Load','Calls','Input tokens','Output tokens*','Cached input subset']]
    for ident in ['ultra8','ultra8batch']:
        x=prof[ident];u=x['token_usage']
        rows.append([f"{x['concurrency']} pipelines",f"{u['model_RPCs']:,}",f"{u['input_tokens']:,}",f"{u['output_tokens_including_reasoning']:,}",f"{u['cached_input_tokens_subset']:,}"])
    selected=[prof[k] for k in ['ultra8','ultra8batch']]
    total_pipelines=sum(x['completed'] for x in selected)
    def total(key):return sum(x['token_usage'][key] for x in selected)
    per_pipeline=(f"Across both arms: {total('model_RPCs')/total_pipelines:.1f} model calls, "
                  f"{total('input_tokens')/total_pipelines:,.0f} input and "
                  f"{total('output_tokens_including_reasoning')/total_pipelines:,.0f} output tokens per pipeline. "
                  f"{100*total('cached_input_tokens_subset')/total('input_tokens'):.1f}% of input tokens were reported as cached.")
    story += [table(rows,[WIDTH*.17,WIDTH*.11,WIDTH*.24,WIDTH*.24,WIDTH*.24]),
              p('*Output includes reported reasoning. Cached input is part of input, not additional tokens. Each arm has 20 pipelines; totals include every actual model RPC in its window.','SmallPublic'),
              p(per_pipeline),
              p('Quality gate and configuration boundary','H2Public'),
              p('All four historical load profiles failed the historical quality gate. Completion and speed do not imply semantic correctness. The smaller two-GPU arm used Super 120B; the four/eight-GPU arms used Ultra 550B with differing flags and fixed admission caps. Those arms do not establish GPU scaling, cost optimality or users per node.'),
              PageBreak(),h('Six-worker functional results'),
              p('These are retained case-based reviewer capability scores on authored synthetic checks, not accuracy percentages or a full-worker capacity benchmark. Native workflow completion is distinct from the correctness of the model response.')]
    rows=[['Worker','NIM score / 10','Observed result and limit']]
    for w in DATA['worker_summary']:
        rows.append([w['worker'],str(w.get('aggregate_rating','-')),NARRATIVE.get(w['outcome'],w['outcome'])+' '+NARRATIVE.get(w['limitation'],w['limitation'])])
    story += [table(rows,[WIDTH*.14,WIDTH*.14,WIDTH*.72]),Spacer(1,12),
              p('How to read the comparison','H2Public'),
              p('NIM and frontier results retain their original input, stage and timing boundaries. Differing inputs, tool fan-out, caching and stage coverage prevent a simple speed ratio. The public per-test ledger preserves input/output token counts and reviewer findings; private run/chat links have been removed.'),
              PageBreak(),h('Context length and capacity interpretation'),
              p('The restored baseline is configured for 1,048,576 tokens. That setting is not evidence of validated quality at one million tokens. The retained audited NIM calls were much shorter.'),
              table([['Audited evidence scope','Largest input tokens'],['All audited retained NIM per-call records','64,541'],['Native worker usage records','53,776 (AD)'],['Native Forensics usage records','43,323'],['Selected eight-GPU AD load arms','16,637']],[WIDTH*.72,WIDTH*.28]),
              p('The 64,541-token call was from a partial diagnostic run. The audit covers retained records, not every request ever served. Existing history and tool schemas are included in reported input tokens; the context budget must also allow output and future conversation/tool-result growth.','SmallPublic'),
              p('256K is a proposed test option','H2Public'),
              p('The observed prompt sizes justify testing a 262,144-token maximum for higher request concurrency. It has not been validated by a full native replay on that configuration. Do not silently replace the restored baseline. Replay all six workers, long investigations, structured outputs, streaming and tool calls; measure quality, queueing and GPU memory before promotion.'),
              p('Separate NVIDIA-supplied serving benchmark','H2Public'),
              p('NVIDIA supplied an AIPerf observation of 8,125 aggregate output tokens/s at 94 concurrent requests with a 256K configuration, 745 ms TTFT p50 and 9.6 ms inter-token latency p50. It was not reproduced in this evaluation; the underlying artifact and prompt/output distribution were not supplied. It is not comparable directly to the prefill-heavy, multi-stage AD workload. No one-million-context throughput result is asserted.'),
              p('Hardware applicability','H2Public'),
              p('Blackwell provides native FP4 execution. Do not extrapolate the B200 measurements to H100/H200 or infer that their throughput, memory fit or concurrency will match. Different hardware requires its own supported profile and workload validation.'),
              p('Public evidence boundaries','H2Public'),
              p('This edition preserves aggregate measurements and sanitized authored synthetic expectations. It excludes unredacted in-product screenshots, private execution and conversation links, raw trace exports, internal host/network identities and local source paths. The original private evidence package remains separate.'),
              PageBreak()]
    tree=Tree((REPORT/'report.html').read_text()).root
    pages=DATA.get('customer_setup',{}).get('pages',[])
    for i,pg in enumerate(pages):
        node=tree.find(pg['id'])
        if node:
            if i:story.append(PageBreak())
            story.extend(blocks(node))
    story += [PageBreak(),h('Sanitized test summary'),
              p('The complete structured test comparison is supplied in the public data files. This appendix summarizes the retained cases; authored fixtures and reviewer judgments remain separate from source facts.')]
    cases=DATA.get('scenarios',[])
    for worker in ['Triage','AD','Tuning','Coverage','Hunt','Forensics']:
        selected=[c for c in cases if c.get('worker')==worker]
        if not selected:continue
        story += [p(worker,'H2Public')]
        for c in selected:
            title=c.get('title') or c.get('case_id','Test')
            exp=c.get('expected',{}).get('display_expected',[])
            nim=c.get('nim',{}).get('actual_summary') or c.get('scenario','')
            front=c.get('frontier',{}).get('actual_summary') or c.get('frontier',{}).get('outcome','See structured comparison.')
            story.append(KeepTogether([p(title,'H2Public'),p('Expected: '+' '.join(NARRATIVE.get(v,v) for v in exp))] if exp else [p(title,'H2Public')]))
            story.append(p('NIM: '+str(NARRATIVE.get(nim,nim))))
            story.append(p('Frontier: '+str(NARRATIVE.get(front,front))))
    doc=SimpleDocTemplate(str(REPORT/'alertzero-customer-brief.pdf'),pagesize=A4,
                          rightMargin=18*mm,leftMargin=18*mm,topMargin=18*mm,bottomMargin=23*mm,
                          title='AlertZero on NVIDIA NIM - Public evaluation',author='Elastic',
                          subject='Sanitized deployment, measured synthetic AD throughput, results and setup')
    doc.build(story,onFirstPage=footer,onLaterPages=footer)

if __name__=='__main__':build()
