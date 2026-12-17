# -*- coding: utf-8 -*-
"""2026 교직원 워크숍 원본(hwpx 변환본) → 실명 0건 · 치환 토큰 기본 양식(workshop-base.hwpx)
 · 입력: documents/workshop-2026-template.hwpx (rhwp export-hwpx 결과)
 · 출력: work/jurye/board/templates/workshop-base.hwpx
 · 실명 제거는 사람 이름 목록을 쓰지 않고 '표·행·열 위치'로 지운다(스크립트에 이름이 남지 않게).
"""
import io, os, re, sys, zipfile, html
from pathlib import Path

_HERE = Path(__file__).resolve()
SRC = sys.argv[1] if len(sys.argv) > 1 else str(_HERE.parents[4] / 'documents' / 'workshop-2026-template.hwpx')
OUT = sys.argv[2] if len(sys.argv) > 2 else str(_HERE.parents[1] / 'templates' / 'workshop-base.hwpx')

TOK_YEAR = '{{YEAR}}'
TOK_SCHOOL = '{{SCHOOL}}'
TOK_SCHOOL_SP = '{{SCHOOL_SP}}'


def esc(t):
    return html.escape(str(t), quote=False).replace('&gt;', '&gt;')


def unesc(t):
    return html.unescape(t)


# ── xml helpers ────────────────────────────────────────────
def find_tables(s):
    out, pos = [], 0
    while True:
        m = re.search(r'<hp:tbl ', s[pos:])
        if not m:
            break
        a = pos + m.start()
        depth, j = 0, a
        while True:
            x = s.find('<hp:tbl ', j)
            y = s.find('</hp:tbl>', j)
            if x != -1 and x < y:
                depth += 1
                j = x + 8
            else:
                depth -= 1
                j = y + 9
                if depth == 0:
                    break
        out.append((a, j))
        pos = j
    return out


def split_table(seg):
    """seg: '<hp:tbl ...>...rows...</hp:tbl>' → head(tbl open..first tr), rows, tail(after last tr)"""
    trs = list(re.finditer(r'<hp:tr>.*?</hp:tr>', seg, re.S))
    head = seg[:trs[0].start()]
    tail = seg[trs[-1].end():]
    return head, [m.group(0) for m in trs], tail


def split_cells(tr):
    ms = list(re.finditer(r'<hp:tc .*?</hp:tc>', tr, re.S))
    if not ms:
        return tr, [], ''
    pre = tr[:ms[0].start()]
    post = tr[ms[-1].end():]
    return pre, [m.group(0) for m in ms], post


def cell_text(tc):
    return ''.join(unesc(t) for t in re.findall(r'<hp:t>(.*?)</hp:t>', tc, re.S))


def cell_addr(tc):
    m = re.search(r'<hp:cellAddr colAddr="(\d+)" rowAddr="(\d+)"', tc)
    return (int(m.group(1)), int(m.group(2))) if m else None


def set_cell_text(tc, text):
    """첫 문단(first run)의 모양은 그대로 두고 글자만 바꾼다. \n 은 문단 여러 개로."""
    sub_m = re.search(r'<hp:subList [^>]*>(.*?)</hp:subList>', tc, re.S)
    if not sub_m:
        return tc
    inner = sub_m.group(1)
    pm = re.search(r'(<hp:p [^>]*>)(.*?)</hp:p>', inner, re.S)
    if not pm:
        return tc
    p_open = pm.group(1)
    body = pm.group(2)
    rm = re.search(r'(<hp:run [^>]*>)(.*?)</hp:run>', body, re.S)
    if rm:
        run_open = rm.group(1)
    else:
        run_open = '<hp:run charPrIDRef="277">'
    lines = str(text).split('\n')
    paras = []
    first_id = re.search(r'id="([^"]*)"', p_open)
    pid = first_id.group(1) if first_id else ''
    for i, line in enumerate(lines):
        if i == 0:
            po = p_open
        else:
            po = re.sub(r'id="[^"]*"', 'id=""', p_open) if 'id=' in p_open else p_open
        paras.append(po + run_open + '<hp:t>' + esc(line) + '</hp:t></hp:run></hp:p>')
    new_inner = ''.join(paras)
    return tc[:sub_m.start(1)] + new_inner + tc[sub_m.end(1):]


def edit_table(s, idx, fn):
    tabs = find_tables(s)
    a, b = tabs[idx]
    seg = s[a:b]
    newseg = fn(seg)
    return s[:a] + newseg + s[b:]


def edit_cells(seg, mapping):
    """mapping: {(col,row): text}"""
    head, rows, tail = split_table(seg)
    out_rows = []
    for tr in rows:
        pre, cells, post = split_cells(tr)
        new_cells = []
        for tc in cells:
            ad = cell_addr(tc)
            if ad in mapping:
                tc = set_cell_text(tc, mapping[ad])
            new_cells.append(tc)
        out_rows.append(pre + ''.join(new_cells) + post)
    return head + ''.join(out_rows) + tail


def blank_rows_cols(seg, spec):
    """spec: {row: [cols] or None(=모든 비어있지 않은 칸)}"""

    def fn(tr):
        pre, cells, post = split_cells(tr)
        out = []
        for tc in cells:
            ad = cell_addr(tc)
            if ad and ad[1] in spec:
                cols = spec[ad[1]]
                if cols is None:
                    if cell_text(tc).strip():
                        tc = set_cell_text(tc, '')
                elif ad[0] in cols:
                    tc = set_cell_text(tc, '')
            out.append(tc)
        return pre + ''.join(out) + post

    head, rows, tail = split_table(seg)
    rows = [fn(tr) for tr in rows]
    return head + ''.join(rows) + tail


def map_text_nodes(seg, fn):
    def rep(m):
        inner = m.group(1)
        if '<' in inner:
            return m.group(0)
        new = fn(unesc(inner))
        return '<hp:t>' + esc(new) + '</hp:t>'
    return re.sub(r'<hp:t>(.*?)</hp:t>', rep, seg, flags=re.S)


# ── main ───────────────────────────────────────────────────
z = zipfile.ZipFile(SRC)
entries = {i.filename: z.read(i.filename) for i in z.infolist()}
order = [i.filename for i in z.infolist()]

s0 = entries['Contents/section0.xml'].decode('utf-8')
s1 = entries['Contents/section1.xml'].decode('utf-8')
hdr = entries['Contents/header.xml'].decode('utf-8')

# ---- 0) 표 번호(최상위) 확인용 (section0) ----
tabs0 = find_tables(s0)

# ---- 1) 학사일정 달력(T18~T22) 제거 → 일정 표(스켈레톤 행)로 교체 ----
#  T17 머리글 표는 남기고, 그 문단 바로 뒤에 일정 표를 넣는다. T23 앞까지 지운다.
def container_para(s, a, b):
    pa = s.rfind('<hp:p ', 0, a)
    pb = s.find('</hp:p>', b) + len('</hp:p>')
    return pa, pb

pa17, pb17 = container_para(s0, *tabs0[17])
pa18, _ = container_para(s0, *tabs0[18])
_, pb22 = container_para(s0, *tabs0[22])
assert pb17 == pa18, (pb17, pa18)

SCHED_W = [3200, 5200, 33942, 8400]
SCHED_HDR = ['월', '일자', '행사', '구분']
SCHED_TOK = ['{{S_MONTH}}', '{{S_DATE}}', '{{S_TITLE}}', '{{S_KIND}}']


def tc_xml(col, row, w, h, text, header=False):
    if header:
        bf = '146' if col == 0 else '147'
        pp, st, cp = '124', '155', '154'
        margin = '0'
    else:
        bf = '5'
        pp, st, cp = '125', '66', '277'
        margin = '141'
    return (
        f'<hp:tc name="" header="0" hasMargin="1" protect="0" editable="0" dirty="0" borderFillIDRef="{bf}">'
        f'<hp:subList id="" textDirection="HORIZONTAL" lineWrap="SQUEEZE" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">'
        f'<hp:p id="" paraPrIDRef="{pp}" styleIDRef="{st}" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="{cp}"><hp:t>{esc(text)}</hp:t></hp:run></hp:p>'
        f'</hp:subList><hp:cellAddr colAddr="{col}" rowAddr="{row}"/><hp:cellSpan colSpan="1" rowSpan="1"/>'
        f'<hp:cellSz width="{w}" height="{h}"/><hp:cellMargin left="{margin}" right="{margin}" top="{margin}" bottom="{margin}"/></hp:tc>'
    )


H1 = 1283
H2 = 1082
hdr_row = '<hp:tr>' + ''.join(tc_xml(c, 0, SCHED_W[c], H1, SCHED_HDR[c], header=True) for c in range(4)) + '</hp:tr>'
skel_row = '<hp:tr>' + ''.join(tc_xml(c, 1, SCHED_W[c], H2, SCHED_TOK[c], header=False) for c in range(4)) + '</hp:tr>'
sched_tbl = (
    '<hp:p paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="1">'
    '<hp:tbl id="1887069001" zOrder="9" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="2" colCnt="4" cellSpacing="0" borderFillIDRef="2" noAdjust="1">'
    f'<hp:sz width="{sum(SCHED_W)}" widthRelTo="ABSOLUTE" height="{H1 + H2}" heightRelTo="ABSOLUTE" protect="0"/>'
    '<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="PARA" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>'
    '<hp:outMargin left="141" right="141" top="141" bottom="141"/><hp:inMargin left="0" right="0" top="0" bottom="0"/>'
    + hdr_row + skel_row +
    '</hp:tbl></hp:run></hp:p>'
)
s0 = s0[:pa18] + sched_tbl + s0[pb22:]

# 표 번호가 바뀌었으므로 다시 잡는다
tabs0 = find_tables(s0)

# ---- 2) 표별 편집 (달력 5개를 지웠으므로 원래 표번호 ≥18은 -5) ----
IX = lambda old: old if old < 18 else old - 4
# T1 표지 날짜/장소
def ed_t1(seg):
    return edit_cells(seg, {
        (1, 0): '{{WS_DATE}}',
        (1, 2): '{{WS_PLACE}}',
    })
s0 = edit_table(s0, 1, ed_t1)

# T4 운영계획 표: 날짜 3개 + 장소
def ed_t4(seg):
    def fix(t):
        t = t.replace('2.10(화)', '{{WS_D1}}').replace('2.11(수)', '{{WS_D2}}').replace('2.12(목)', '{{WS_D3}}')
        t = re.sub(r'도서실\s*/\s*교무실', '{{WS_PLACE}}', t)
        return t
    return map_text_nodes(seg, fix)
s0 = edit_table(s0, 4, ed_t4)

# T6 부서장 명단: 성명 칸을 BOSS 토큰으로
def ed_t6(seg):
    return edit_cells(seg, {
        (1, 2): '{{BOSS:교무기획부}}', (4, 2): '{{BOSS:문화체육교육부}}',
        (1, 3): '{{BOSS:교육과정부}}', (4, 3): '{{BOSS:진로방과후교육부}}',
        (1, 4): '{{BOSS:생활교육부}}', (4, 4): '{{BOSS:학년부}}',
        (1, 5): '{{BOSS:영재교육부}}',
    })
s0 = edit_table(s0, 6, ed_t6)

# T7 담임 배정: 성명 칸을 HR 토큰으로
def ed_t7(seg):
    return edit_cells(seg, {
        (2, 2): '{{HR:1-1}}', (6, 2): '{{HR:2-1}}', (10, 2): '{{HR:3-1}}',
        (2, 3): '{{HR:1-2}}', (6, 3): '{{HR:2-2}}', (10, 3): '{{HR:3-2}}',
        (6, 4): '{{HR:2-3}}', (10, 4): '{{HR:3-3}}',
    })
s0 = edit_table(s0, 7, ed_t7)

# T10 업무분장: 머리행(0) + 스켈레톤행(1, 원래 1행) + 꼬리 특이행(26)만 남긴다
def ed_t10(seg):
    head, rows, tail = split_table(seg)
    sk = rows[1]
    pre, cells, post = split_cells(sk)
    toks = ['{{D_DEPT}}', '{{D_TASK}}', '{{D_NAME}}', '{{D_HOME}}', '{{D_NOTE}}']
    new_cells = [set_cell_text(tc, toks[i]) for i, tc in enumerate(cells)]
    sk = pre + ''.join(new_cells) + post
    note = rows[-1]
    new_head = re.sub(r'rowCnt="\d+"', 'rowCnt="3"', head)
    return new_head + rows[0] + sk + note + tail
s0 = edit_table(s0, 10, ed_t10)

assert '입학허가' in ''.join(html.unescape(x) for x in re.findall(r'<hp:t>(.*?)</hp:t>', s0[find_tables(s0)[IX(30)][0]:find_tables(s0)[IX(30)][1]]))
# T30 입학식 업무분장: 담당자(열1) 이름 비우기
s0 = edit_table(s0, IX(30), lambda seg: blank_rows_cols(seg, {r: [1] for r in range(1, 13)}))

assert ' PW ' in ' '.join(html.unescape(x) for x in re.findall(r'<hp:t>(.*?)</hp:t>', s0[find_tables(s0)[IX(35)][0]:find_tables(s0)[IX(35)][1]]))
# T35 계정 표: ID(2)·PW(3) 비우기
s0 = edit_table(s0, IX(35), lambda seg: blank_rows_cols(seg, {r: [2, 3] for r in range(1, 5)}))

assert '(예시)' in ''.join(html.unescape(x) for x in re.findall(r'<hp:t>(.*?)</hp:t>', s0[find_tables(s0)[IX(44)][0]:find_tables(s0)[IX(44)][1]]))
# T44/T46 예시 이름 → 자리표시자
s0 = edit_table(s0, IX(44), lambda seg: edit_cells(seg, {(2, 1): '교사 A'}))
s0 = edit_table(s0, IX(46), lambda seg: edit_cells(seg, {(1, 1): '교사 A'}))

assert '연수자' in ''.join(html.unescape(x) for x in re.findall(r'<hp:t>(.*?)</hp:t>', s0[find_tables(s0)[IX(47)][0]:find_tables(s0)[IX(47)][1]]))
# T47 연수자(열1·열4) 이름 비우기 — '교감'은 직위라 남김
def ed_t47(seg):
    head, rows, tail = split_table(seg)
    out = []
    for tr in rows:
        pre, cells, post = split_cells(tr)
        nc = []
        for tc in cells:
            ad = cell_addr(tc)
            if ad and ad[0] in (1, 4) and cell_text(tc).strip() not in ('', '연수자', '교감'):
                tc = set_cell_text(tc, '')
            nc.append(tc)
        out.append(pre + ''.join(nc) + post)
    return head + ''.join(out) + tail
s0 = edit_table(s0, IX(47), ed_t47)

# T48 전문적학습공동체 회장(열1) 이름 비우기
s0 = edit_table(s0, IX(48), lambda seg: blank_rows_cols(seg, {1: [1], 2: [1]}))

# ---- 2.5) 본문 폭(50742)보다 넓은 원본 표 5개를 50600으로 살짝 줄여 표 잘림 신호 제거 ----
def fix_wide_tables(s):
    tabs = find_tables(s)
    for a, b in reversed(tabs):
        seg = s[a:b]
        m = re.search(r'<hp:sz width="(\d+)"', seg)
        if not m:
            continue
        w = int(m.group(1))
        if w <= 50742:
            continue
        f = 50600.0 / w
        def sc(mm):
            return 'width="' + str(max(1, int(round(int(mm.group(1)) * f)))) + '"'
        newseg = re.sub(r'width="(\d+)"', sc, seg)
        s = s[:a] + newseg + s[b:]
    return s
s0 = fix_wide_tables(s0)

# ---- 3) 전역 토큰화(학년도·학교명) : <hp:t> 글자만 ----
def global_tok(t):
    t = re.sub(r'20\d\d학년도', TOK_YEAR + '학년도', t)
    t = t.replace('2026 교육계획서', TOK_YEAR + ' 교육계획서')
    t = t.replace('2026 취합자료', TOK_YEAR + ' 취합자료')
    t = t.replace('주 례 여 자 중 학 교', TOK_SCHOOL_SP)
    t = t.replace('주례여자중학교', TOK_SCHOOL)
    return t
s0 = map_text_nodes(s0, global_tok)
s1 = map_text_nodes(s1, global_tok)

# ---- 4) section1 교무실 배치도(T1) 이름 줄(3·8·12·16행) 전부 비우기 ----
s1 = edit_table(s1, 1, lambda seg: blank_rows_cols(seg, {3: None, 8: None, 12: None, 16: None}))

# ---- 5) linesegarray 제거 (내용이 바뀐 뒤 레이아웃은 여는 프로그램이 다시 계산) ----
s0 = re.sub(r'<hp:linesegarray>.*?</hp:linesegarray>', '', s0, flags=re.S)
s1 = re.sub(r'<hp:linesegarray>.*?</hp:linesegarray>', '', s1, flags=re.S)

entries['Contents/section0.xml'] = s0.encode('utf-8')
entries['Contents/section1.xml'] = s1.encode('utf-8')

# content.hpf 제목 비우기(원래 빈칸)
# ---- zip 쓰기 ----
import os
os.makedirs(os.path.dirname(OUT), exist_ok=True)
with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as zo:
    for name in order:
        zi = zipfile.ZipInfo(name)
        zi.compress_type = zipfile.ZIP_STORED if name == 'mimetype' else zipfile.ZIP_DEFLATED
        zo.writestr(zi, entries[name])

print('wrote', OUT, os.path.getsize(OUT))
print('tokens:', {k: (s0 + s1).count(k) for k in ['{{YEAR}}', '{{SCHOOL}}', '{{SCHOOL_SP}}', '{{WS_DATE}}', '{{WS_PLACE}}', '{{WS_D1}}', '{{WS_D2}}', '{{WS_D3}}', '{{BOSS:', '{{HR:', '{{D_DEPT}}', '{{S_MONTH}}']})
