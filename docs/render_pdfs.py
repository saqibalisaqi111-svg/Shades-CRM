#!/usr/bin/env python3
"""Convert Shades Oman CRM Markdown deployment manuals into styled PDFs.

Features:
- Pure Python stdlib Markdown parser (headings, GFM tables, fenced code blocks,
  callout alerts, lists, task checkboxes, inline formatting, links).
- Full Markdown footnotes (`[^1]` inline superscripts + rendered Footnotes section).
- Headless Google Chrome / Microsoft Edge print-to-PDF rendering.
- PyMuPDF (`pymupdf`) per-page running footer (document title, version/date, Page X of Y).

Usage:
    python docs/render_pdfs.py
"""
import html
import os
import re
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))

MANUALS = [
    {
        'md': os.path.join(HERE, 'DEPLOY_HOSTINGER.md'),
        'pdf': os.path.join(HERE, 'DEPLOY_HOSTINGER.pdf'),
        'footer_title': 'Shades Oman CRM  |  Hostinger Deployment Manual',
        'version_date': 'v1.0  |  December 2026',
        'badge': 'HOSTINGER VPS GUIDE',
    },
    {
        'md': os.path.join(HERE, 'DEPLOY_GODADDY.md'),
        'pdf': os.path.join(HERE, 'DEPLOY_GODADDY.pdf'),
        'footer_title': 'Shades Oman CRM  |  GoDaddy Deployment Manual',
        'version_date': 'v1.0  |  December 2026',
        'badge': 'GODADDY VPS & cPANEL GUIDE',
    },
]

CSS = r"""
@page {
    size: A4;
    margin: 13mm 13mm 18mm 13mm;
}
* { box-sizing: border-box; }
html, body {
    margin: 0;
    padding: 0;
    font-family: "Segoe UI", Inter, -apple-system, BlinkMacSystemFont, Roboto, Arial, sans-serif;
    font-size: 8.8pt;
    line-height: 1.42;
    color: #162235;
    background: #ffffff;
}
.cover-banner {
    background: linear-gradient(135deg, #0b1f3a 0%, #153e78 65%, #1d5bbf 100%);
    color: #ffffff;
    border-radius: 10px;
    padding: 17px 22px 15px 22px;
    margin: 0 0 13px 0;
    border-bottom: 4px solid #f0b44c;
    break-inside: avoid;
}
.cover-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 10px;
}
.brand-row {
    display: flex;
    align-items: center;
    gap: 10px;
}
.brand-name {
    font-size: 10pt;
    font-weight: 700;
    letter-spacing: 0.4px;
    color: #f8fafc;
}
.cover-badge {
    font-size: 7.2pt;
    font-weight: 700;
    letter-spacing: 0.8px;
    color: #0b1f3a;
    background: #f0b44c;
    padding: 3px 9px;
    border-radius: 999px;
}
.cover-banner h1 {
    margin: 0 0 6px 0;
    font-size: 19pt;
    font-weight: 800;
    line-height: 1.18;
    color: #ffffff;
    border: none;
    padding: 0;
}
.cover-meta {
    margin: 0;
    font-size: 8.6pt;
    color: #dbeafe;
}
h2 {
    font-size: 11.6pt;
    font-weight: 700;
    color: #0b1f3a;
    margin: 12px 0 5.5px 0;
    padding: 0 0 3px 0;
    border-bottom: 2px solid #1d5bbf;
    break-after: avoid;
    page-break-after: avoid;
}
h3 {
    font-size: 9.7pt;
    font-weight: 700;
    color: #153e78;
    margin: 9.5px 0 4px 0;
    break-after: avoid;
    page-break-after: avoid;
}
h4 {
    font-size: 9.4pt;
    font-weight: 700;
    color: #1e3a5f;
    margin: 9px 0 4px 0;
    break-after: avoid;
    page-break-after: avoid;
}
p {
    margin: 0 0 6.5px 0;
    orphans: 3;
    widows: 3;
}
hr {
    border: none;
    border-top: 1px solid #cbd5e1;
    margin: 12px 0;
}
ul, ol {
    margin: 3px 0 7px 0;
    padding-left: 18px;
}
li {
    margin: 2px 0;
}
li.task {
    list-style: none;
    margin-left: -14px;
}
.chk {
    display: inline-block;
    width: 10px;
    height: 10px;
    border: 1.3px solid #1d5bbf;
    border-radius: 2px;
    margin-right: 6px;
    vertical-align: -1px;
    text-align: center;
    line-height: 9px;
    font-size: 7.5pt;
    color: #1d5bbf;
}
code {
    font-family: "Cascadia Code", Consolas, "Courier New", monospace;
    font-variant-ligatures: none;
    font-feature-settings: "liga" 0, "calt" 0;
    font-size: 7.8pt;
    background: #eef2f7;
    color: #0f294d;
    padding: 0.5px 3.5px;
    border-radius: 3px;
    border: 1px solid #dbe3ee;
}
.code-wrap {
    margin: 4.5px 0 7px 0;
    border-radius: 6px;
    overflow: hidden;
    border: 1px solid #1e293b;
    break-inside: avoid;
    page-break-inside: avoid;
}
.code-lang {
    background: #1e293b;
    color: #93c5fd;
    font-family: "Cascadia Code", Consolas, monospace;
    font-size: 6.6pt;
    font-weight: 700;
    letter-spacing: 0.6px;
    text-transform: uppercase;
    padding: 2.5px 9px;
    border-bottom: 1px solid #334155;
}
pre {
    margin: 0;
    padding: 6.5px 10px;
    background: #0f172a;
    color: #e2e8f0;
    font-family: "Cascadia Code", Consolas, "Courier New", monospace;
    font-variant-ligatures: none;
    font-feature-settings: "liga" 0, "calt" 0;
    font-size: 7.4pt;
    line-height: 1.38;
    white-space: pre-wrap;
    word-break: break-word;
}
pre code {
    background: transparent;
    border: none;
    padding: 0;
    color: inherit;
    font-size: inherit;
}
table {
    width: 100%;
    border-collapse: collapse;
    margin: 7px 0 10px 0;
    font-size: 8.4pt;
    break-inside: auto;
}
thead { display: table-header-group; }
tr { break-inside: avoid; page-break-inside: avoid; }
th {
    background: #0b1f3a;
    color: #ffffff;
    font-weight: 700;
    text-align: left;
    padding: 6px 8px;
    border: 1px solid #0b1f3a;
}
td {
    padding: 5.5px 8px;
    border: 1px solid #cbd5e1;
    vertical-align: top;
}
tbody tr:nth-child(even) td {
    background: #f4f7fb;
}
.callout {
    border-left: 4px solid #1d5bbf;
    background: #eff6ff;
    border-top: 1px solid #bfdbfe;
    border-right: 1px solid #bfdbfe;
    border-bottom: 1px solid #bfdbfe;
    border-radius: 0 6px 6px 0;
    padding: 8px 12px;
    margin: 8px 0 10px 0;
    break-inside: avoid;
    page-break-inside: avoid;
}
.callout.warning {
    border-left-color: #c07a16;
    background: #fffbeb;
    border-color: #fde68a;
    border-left-width: 4px;
    border-left-color: #c07a16;
}
.callout.important {
    border-left-color: #b91c1c;
    background: #fef2f2;
    border-color: #fecaca;
    border-left-width: 4px;
    border-left-color: #b91c1c;
}
.callout-title {
    font-size: 7.5pt;
    font-weight: 800;
    letter-spacing: 0.6px;
    text-transform: uppercase;
    margin-bottom: 3px;
    color: #1d5bbf;
}
.callout.warning .callout-title { color: #9a5b08; }
.callout.important .callout-title { color: #991b1b; }
a {
    color: #1d5bbf;
    text-decoration: none;
}
sup.fn-sup {
    line-height: 0;
    font-size: 6.8pt;
    vertical-align: super;
    margin-left: 1px;
}
a.fn-ref {
    color: #1d5bbf;
    font-weight: 700;
    text-decoration: none;
    padding: 0 1px;
}
.footnotes-box {
    margin-top: 11px;
    padding-top: 8px;
    border-top: 1.5px solid #94a3b8;
    font-size: 7.7pt;
    line-height: 1.38;
    color: #334155;
    break-inside: avoid;
    page-break-inside: avoid;
}
.footnotes-box ol {
    margin: 3px 0 0 0;
    padding-left: 16px;
}
.footnotes-box li {
    margin: 2.5px 0;
    break-inside: avoid;
}
.fn-back {
    color: #1d5bbf;
    font-size: 7.8pt;
    margin-left: 4px;
}
"""

LOGO_SVG = (
    '<svg width="26" height="26" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg">'
    '<rect width="40" height="40" rx="9" fill="#1d5bbf" fill-opacity="0.35" stroke="#f0b44c" stroke-width="1.5"/>'
    '<path d="M7 26C10.5 14 29.5 14 33 26" stroke="#f0b44c" stroke-width="2.6" stroke-linecap="round"/>'
    '<path d="M10 26C13 18 27 18 30 26Z" fill="#ffffff" fill-opacity="0.94"/>'
    '<path d="M20 9V13M11.5 12L14 14.5M28.5 12L26 14.5" stroke="#f0b44c" stroke-width="2" stroke-linecap="round"/>'
    '<path d="M9 28H31" stroke="#60a5fa" stroke-width="2.2" stroke-linecap="round"/>'
    '</svg>'
)


def parse_inline(text, fn_order):
    placeholders = {}

    def stash(html_snip):
        key = f'\x00{len(placeholders)}\x00'
        placeholders[key] = html_snip
        return key

    # Inline code first (protect content from markdown parsing)
    text = re.sub(r'`([^`]+)`', lambda m: stash(f'<code>{html.escape(m.group(1))}</code>'), text)
    # Footnote references [^id]
    def fn_repl(m):
        fid = m.group(1)
        if fid not in fn_order:
            fn_order.append(fid)
        num = fn_order.index(fid) + 1
        return stash(f'<sup class="fn-sup"><a class="fn-ref" href="#fn-{html.escape(fid)}" id="fnref-{html.escape(fid)}">[{num}]</a></sup>')
    text = re.sub(r'\[\^([^\]]+)\]', fn_repl, text)
    # Markdown links [label](url)
    text = re.sub(
        r'\[([^\]]+)\]\((https?://[^)\s]+|[^)\s]+)\)',
        lambda m: stash(f'<a href="{html.escape(m.group(2), quote=True)}">{html.escape(m.group(1))}</a>'),
        text,
    )
    # Escape remaining HTML
    text = html.escape(text)
    # Bold + italic
    text = re.sub(r'\*\*\*(.+?)\*\*\*', r'<strong><em>\1</em></strong>', text)
    text = re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', text)
    text = re.sub(r'(?<!\*)\*([^*]+)\*(?!\*)', r'<em>\1</em>', text)
    # Restore stashed snippets
    for k, v in placeholders.items():
        text = text.replace(k, v)
    return text


def is_table_sep(line):
    s = line.strip()
    return '|' in s and bool(re.match(r'^\|?[\s:\-]+\|[\s:\-|]+\|?$', s))


def split_table_row(line):
    s = line.strip()
    if s.startswith('|'):
        s = s[1:]
    if s.endswith('|'):
        s = s[:-1]
    return [c.strip() for c in s.split('|')]


def md_to_html(md_text, badge):
    raw_lines = md_text.replace('\r\n', '\n').replace('\r', '\n').split('\n')

    # Extract footnote definitions first
    footnotes = {}
    lines = []
    i = 0
    while i < len(raw_lines):
        m = re.match(r'^\[\^([^\]]+)\]:\s*(.*)$', raw_lines[i])
        if m:
            fid, content = m.group(1), m.group(2)
            i += 1
            while i < len(raw_lines) and (raw_lines[i].startswith('    ') or raw_lines[i].startswith('\t')):
                content += ' ' + raw_lines[i].strip()
                i += 1
            footnotes[fid] = content.strip()
        else:
            lines.append(raw_lines[i])
            i += 1

    fn_order = []
    out = []
    title = ''
    meta_line = ''
    i = 0
    n = len(lines)

    while i < n:
        line = lines[i]
        stripped = line.strip()

        if not stripped:
            i += 1
            continue

        # Capture H1 and immediate Edition/Date line into cover banner
        if line.startswith('# ') and not title:
            title = line[2:].strip()
            i += 1
            while i < n and not lines[i].strip():
                i += 1
            if i < n and lines[i].strip().startswith('**Edition:**'):
                meta_line = lines[i].strip()
                i += 1
            out.append(
                f'<div class="cover-banner">'
                f'<div class="cover-top"><div class="brand-row">{LOGO_SVG}<span class="brand-name">Shades Oman CRM</span></div>'
                f'<span class="cover-badge">{html.escape(badge)}</span></div>'
                f'<h1>{parse_inline(title, fn_order)}</h1>'
                f'{f"<p class=\"cover-meta\">{parse_inline(meta_line, fn_order)}</p>" if meta_line else ""}'
                f'</div>'
            )
            continue

        # Skip redundant "## Footnotes" heading; we render our styled box at the end
        if re.match(r'^##\s+Footnotes\s*$', stripped, re.I):
            i += 1
            continue

        # Fenced code block
        fm = re.match(r'^```([A-Za-z0-9_+\-]*)\s*$', stripped)
        if fm:
            lang = fm.group(1) or 'text'
            code_lines = []
            i += 1
            while i < n and not lines[i].strip().startswith('```'):
                code_lines.append(lines[i])
                i += 1
            i += 1
            code_esc = html.escape('\n'.join(code_lines))
            out.append(f'<div class="code-wrap"><div class="code-lang">{html.escape(lang)}</div><pre><code>{code_esc}</code></pre></div>')
            continue

        # Horizontal rule
        if re.match(r'^(-{3,}|\*{3,}|_{3,})$', stripped):
            out.append('<hr>')
            i += 1
            continue

        # Headings
        hm = re.match(r'^(#{2,4})\s+(.*)$', line)
        if hm:
            lvl = len(hm.group(1))
            out.append(f'<h{lvl}>{parse_inline(hm.group(2).strip(), fn_order)}</h{lvl}>')
            i += 1
            continue

        # Blockquote / Alert callout
        if stripped.startswith('>'):
            bq_lines = []
            while i < n and lines[i].strip().startswith('>'):
                bq_lines.append(re.sub(r'^>\s?', '', lines[i].strip()))
                i += 1
            first = bq_lines[0] if bq_lines else ''
            am = re.match(r'^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$', first, re.I)
            if am:
                kind = am.group(1).lower()
                cls = 'warning' if kind in ('warning', 'caution') else ('important' if kind == 'important' else 'note')
                body = ' '.join(x for x in bq_lines[1:] if x)
                out.append(f'<div class="callout {cls}"><div class="callout-title">{html.escape(am.group(1).upper())}</div><p style="margin:0">{parse_inline(body, fn_order)}</p></div>')
            else:
                body = ' '.join(x for x in bq_lines if x)
                out.append(f'<div class="callout note"><p style="margin:0">{parse_inline(body, fn_order)}</p></div>')
            continue

        # GFM Table
        if '|' in line and i + 1 < n and is_table_sep(lines[i + 1]):
            headers = split_table_row(line)
            i += 2
            rows = []
            while i < n and '|' in lines[i] and lines[i].strip():
                rows.append(split_table_row(lines[i]))
                i += 1
            tbl = ['<table><thead><tr>']
            for h in headers:
                tbl.append(f'<th>{parse_inline(h, fn_order)}</th>')
            tbl.append('</tr></thead><tbody>')
            for r in rows:
                tbl.append('<tr>')
                for c in r:
                    tbl.append(f'<td>{parse_inline(c, fn_order)}</td>')
                tbl.append('</tr>')
            tbl.append('</tbody></table>')
            out.append(''.join(tbl))
            continue

        # Unordered / Ordered list (supports one nested indented sub-table/sub-list cleanly)
        ulm = re.match(r'^(\s*)([-*])\s+(.*)$', line)
        olm = re.match(r'^(\s*)(\d+)\.\s+(.*)$', line)
        if ulm or olm:
            is_ol = bool(olm)
            base_indent = len((olm or ulm).group(1))
            tag = 'ol' if is_ol else 'ul'
            items_html = []
            while i < n:
                cur = lines[i]
                if not cur.strip():
                    # Look ahead: stop list if next non-blank line isn't a list item or indented block
                    j = i + 1
                    while j < n and not lines[j].strip():
                        j += 1
                    if j < n and (
                        (is_ol and re.match(rf'^\s{{{base_indent}}}\d+\.\s+', lines[j]))
                        or (not is_ol and re.match(rf'^\s{{{base_indent}}}[-*]\s+', lines[j]))
                    ):
                        i = j
                        continue
                    break
                cur_m = re.match(r'^(\s*)(\d+\.|[-*])\s+(.*)$', cur)
                if cur_m and len(cur_m.group(1)) == base_indent:
                    item_text = cur_m.group(3)
                    tm = re.match(r'^\[([ xX])\]\s+(.*)$', item_text)
                    if tm:
                        mark = '&#10003;' if tm.group(1).lower() == 'x' else ''
                        item_html = f'<span class="chk">{mark}</span>{parse_inline(tm.group(2), fn_order)}'
                        cls = ' class="task"'
                    else:
                        item_html = parse_inline(item_text, fn_order)
                        cls = ''
                    i += 1
                    # Consume indented continuation lines / nested bullets / nested code / nested table
                    extras = []
                    while i < n:
                        nxt = lines[i]
                        if not nxt.strip():
                            j = i + 1
                            while j < n and not lines[j].strip():
                                j += 1
                            if j < n and len(nxt) == 0 and nxt == '' and re.match(r'^\s{2,}\S', lines[j]):
                                i = j
                                continue
                            break
                        if len(nxt) - len(nxt.lstrip()) >= base_indent + 2:
                            ns = nxt.strip()
                            nfm = re.match(r'^```([A-Za-z0-9_+\-]*)\s*$', ns)
                            if nfm:
                                lang = nfm.group(1) or 'text'
                                cl = []
                                i += 1
                                while i < n and not lines[i].strip().startswith('```'):
                                    cl.append(re.sub(r'^\s{0,3}', '', lines[i]))
                                    i += 1
                                i += 1
                                extras.append(f'<div class="code-wrap"><div class="code-lang">{html.escape(lang)}</div><pre><code>{html.escape(chr(10).join(cl))}</code></pre></div>')
                            elif '|' in ns and i + 1 < n and is_table_sep(lines[i + 1]):
                                nh = split_table_row(ns)
                                i += 2
                                nrows = []
                                while i < n and '|' in lines[i] and lines[i].strip():
                                    nrows.append(split_table_row(lines[i].strip()))
                                    i += 1
                                st = ['<table><thead><tr>'] + [f'<th>{parse_inline(h, fn_order)}</th>' for h in nh] + ['</tr></thead><tbody>']
                                for rr in nrows:
                                    st.append('<tr>' + ''.join(f'<td>{parse_inline(cc, fn_order)}</td>' for cc in rr) + '</tr>')
                                st.append('</tbody></table>')
                                extras.append(''.join(st))
                            elif re.match(r'^[-*]\s+', ns):
                                bullets = []
                                while i < n and lines[i].strip() and len(lines[i]) - len(lines[i].lstrip()) >= base_indent + 2 and re.match(r'^[-*]\s+', lines[i].strip()):
                                    bullets.append(f'<li>{parse_inline(re.sub(r"^[-*]\s+", "", lines[i].strip()), fn_order)}</li>')
                                    i += 1
                                extras.append('<ul>' + ''.join(bullets) + '</ul>')
                            else:
                                extras.append(f'<p style="margin:2px 0">{parse_inline(ns, fn_order)}</p>')
                                i += 1
                        else:
                            break
                    items_html.append(f'<li{cls}>{item_html}{"".join(extras)}</li>')
                else:
                    break
            out.append(f'<{tag}>{"".join(items_html)}</{tag}>')
            continue

        # Regular paragraph
        para_lines = [stripped]
        i += 1
        while i < n and lines[i].strip() and not re.match(r'^(#{1,4}\s|```|>|-{3,}|\*{3,}|[-*]\s|\d+\.\s)', lines[i].strip()):
            if '|' in lines[i] and i + 1 < n and is_table_sep(lines[i + 1]):
                break
            para_lines.append(lines[i].strip())
            i += 1
        out.append(f'<p>{parse_inline(" ".join(para_lines), fn_order)}</p>')

    # Render Footnotes section in order of appearance (then any unreferenced)
    ordered_ids = list(fn_order) + [k for k in footnotes if k not in fn_order]
    if ordered_ids:
        fn_items = []
        for idx, fid in enumerate(ordered_ids, 1):
            if fid not in footnotes:
                continue
            body_html = parse_inline(footnotes[fid], [])
            fn_items.append(
                f'<li id="fn-{html.escape(fid)}">{body_html}'
                f' <a class="fn-back" href="#fnref-{html.escape(fid)}">&#8617;</a></li>'
            )
        if fn_items:
            out.append(f'<div class="footnotes-box"><h2 style="margin-top:0;font-size:10.5pt;border-bottom:1.5px solid #94a3b8">Footnotes</h2><ol>{"".join(fn_items)}</ol></div>')

    return title, f'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>{html.escape(title)}</title><style>{CSS}</style></head><body>{"".join(out)}</body></html>'


def find_browser():
    candidates = [
        r'C:\Program Files\Google\Chrome\Application\chrome.exe',
        r'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
        r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
        r'C:\Program Files\Microsoft\Edge\Application\msedge.exe',
        shutil.which('google-chrome'),
        shutil.which('chromium'),
        shutil.which('chromium-browser'),
        shutil.which('msedge'),
    ]
    for path in candidates:
        if path and os.path.isfile(path):
            return path
    raise RuntimeError('No Chromium/Chrome/Edge browser found for HTML-to-PDF rendering.')


def stamp_footers(pdf_path, footer_title, version_date):
    import pymupdf

    doc = pymupdf.open(pdf_path)
    total = len(doc)
    for idx, page in enumerate(doc, 1):
        w, h = page.rect.width, page.rect.height
        margin_x = 36.85  # ~13 mm
        rule_y = h - 32
        text_y = h - 20

        # Thin hairline rule above footer
        page.draw_line(pymupdf.Point(margin_x, rule_y), pymupdf.Point(w - margin_x, rule_y), color=(0.79, 0.83, 0.88), width=0.6)

        # Left: document title
        page.insert_text(pymupdf.Point(margin_x, text_y), footer_title, fontsize=7.6, fontname='helv', color=(0.28, 0.34, 0.42))

        # Center: version / date
        cw = pymupdf.get_text_length(version_date, fontname='helv', fontsize=7.6)
        page.insert_text(pymupdf.Point((w - cw) / 2, text_y), version_date, fontsize=7.6, fontname='helv', color=(0.39, 0.45, 0.54))

        # Right: Page X of Y
        page_label = f'Page {idx} of {total}'
        pw = pymupdf.get_text_length(page_label, fontname='helv', fontsize=7.6)
        page.insert_text(pymupdf.Point(w - margin_x - pw, text_y), page_label, fontsize=7.6, fontname='helv', color=(0.11, 0.25, 0.47))

    tmp_out = pdf_path + '.stamped.pdf'
    doc.save(tmp_out, deflate=True, garbage=4)
    doc.close()
    os.replace(tmp_out, pdf_path)
    return total


def render_one(spec, browser):
    with open(spec['md'], encoding='utf-8') as fh:
        md_text = fh.read()
    _, html_doc = md_to_html(md_text, spec['badge'])

    with tempfile.TemporaryDirectory(prefix='shades_pdf_') as tmp:
        html_path = os.path.join(tmp, 'manual.html')
        with open(html_path, 'w', encoding='utf-8') as fh:
            fh.write(html_doc)
        file_url = 'file:///' + html_path.replace('\\', '/')
        cmd = [
            browser,
            '--headless=new',
            '--disable-gpu',
            '--no-sandbox',
            '--no-pdf-header-footer',
            f'--print-to-pdf={spec["pdf"]}',
            file_url,
        ]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        if res.returncode != 0 or not os.path.isfile(spec['pdf']):
            raise RuntimeError(f'Browser print failed ({res.returncode}): {res.stderr.strip()}')

    pages = stamp_footers(spec['pdf'], spec['footer_title'], spec['version_date'])
    size = os.path.getsize(spec['pdf'])
    print(f'Rendered {os.path.basename(spec["pdf"])}: {pages} pages, {size:,} bytes')


def main():
    browser = find_browser()
    print('Using browser:', browser)
    for spec in MANUALS:
        render_one(spec, browser)


if __name__ == '__main__':
    main()
