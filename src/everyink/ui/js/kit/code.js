/* EveryInk tool kit: Code & data (JSON, CSV/TSV, XML, YAML, encoders, hashes, beautifiers, diff, regex, Unicode). */
'use strict';

(() => {
  const K = EIKit;
  const { add, h, esc, optionsForm, renderOutput, btn, debounce, pickFiles, readText, copyText } = K;
  const T = (id, group, name, desc, run, options = [], extra = {}) => ({ id, group, name, desc, run, options, type: 'text', ...extra });

  // ================================================================== CSV
  function detectDelim(s) {
    const first = s.split(/\r?\n/).slice(0, 5).join('\n');
    const c = [',', '\t', ';', '|'].map(d => [d, (first.match(new RegExp(d === '|' ? '\\|' : d, 'g')) || []).length]).sort((a, b) => b[1] - a[1]);
    return c[0][1] ? c[0][0] : ',';
  }
  function parseCSV(s, delim = 'auto', quote = '"') {
    if (delim === 'auto') delim = detectDelim(s);
    const rows = []; let row = [], field = '', inQ = false, i = 0, quoted = false;
    while (i < s.length) {
      const c = s[i];
      if (inQ) { if (c === quote) { if (s[i + 1] === quote) { field += quote; i += 2; continue; } inQ = false; i++; continue; } field += c; i++; continue; }
      if (c === quote && field === '') { inQ = true; quoted = true; i++; continue; }
      if (c === delim) { row.push(field); field = ''; quoted = false; i++; continue; }
      if (c === '\r') { i++; continue; }
      if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; quoted = false; i++; continue; }
      field += c; i++;
    }
    if (field !== '' || row.length || quoted) { row.push(field); rows.push(row); }
    return { rows: rows.filter(r => !(r.length === 1 && r[0] === '')), delim };
  }
  function toCSV(rows, delim = ',', quoteMode = 'needed', quote = '"') {
    const needs = v => new RegExp(`[${delim === '\t' ? '\\t' : delim.replace(/[\]\\^-]/g, '\\$&')}${quote}\\r\\n]`).test(v) || /^\s|\s$/.test(v);
    return rows.map(r => r.map(v => { v = v == null ? '' : String(v); if (quoteMode === 'all' || (quoteMode === 'needed' && needs(v)) || (quoteMode === 'text' && v !== '' && isNaN(+v))) return quote + v.split(quote).join(quote + quote) + quote; return v; }).join(delim)).join('\n');
  }
  const DELIMS = [['auto', 'Automatic'], [',', 'Comma ,'], ['\t', 'Tab'], [';', 'Semicolon ;'], ['|', 'Pipe |'], [' ', 'Space']];
  const csvIn = [{ key: 'delim', label: 'Values separated by', type: 'select', choices: DELIMS, default: 'auto' }, { key: 'header', label: 'First row is a header', type: 'check', default: true }];
  const SAMPLE_CSV = 'name,age,city,email\nAnna,31,Oslo,anna@example.com\nBartholomew,7,"San Francisco, CA",bart@example.com\nChen,45,Taipei,chen@example.com\nDana,28,Lagos,';
  function rowsToObjects(rows, header, typed = true) {
    const head = header ? rows[0].map((h2, i) => h2 || `column${i + 1}`) : rows[0].map((_, i) => `column${i + 1}`);
    return (header ? rows.slice(1) : rows).map(r => Object.fromEntries(head.map((k, i) => [k, typed ? typedVal(r[i]) : (r[i] ?? '')])));
  }
  function typedVal(v) { if (v == null) return null; if (v === '') return ''; if (/^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(v) && !/^0\d/.test(v)) return +v; if (v === 'true' || v === 'false') return v === 'true'; if (v === 'null') return null; return v; }
  function objectsToRows(data) {
    const arr = Array.isArray(data) ? data : [data]; const keys = [];
    const flat = arr.map(o => (o && typeof o === 'object' ? flatten(o) : { value: o }));
    flat.forEach(o => Object.keys(o).forEach(k => { if (!keys.includes(k)) keys.push(k); }));
    return [keys, ...flat.map(o => keys.map(k => (o[k] == null ? '' : typeof o[k] === 'object' ? JSON.stringify(o[k]) : String(o[k]))))];
  }
  function flatten(obj, pre = '', out = {}, sep = '.') {
    if (obj === null || typeof obj !== 'object') { out[pre || 'value'] = obj; return out; }
    if (Array.isArray(obj) && !obj.length) { out[pre] = []; return out; }
    if (!Array.isArray(obj) && !Object.keys(obj).length && pre) { out[pre] = {}; return out; }
    for (const [k, v] of Object.entries(obj)) { const key = pre ? (Array.isArray(obj) ? `${pre}[${k}]` : `${pre}${sep}${k}`) : (Array.isArray(obj) ? `[${k}]` : k); if (v && typeof v === 'object') flatten(v, key, out, sep); else out[key] = v; }
    return out;
  }
  function unflatten(obj) {
    const out = {};
    for (const [path, v] of Object.entries(obj)) {
      const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean); let cur = out;
      parts.forEach((p, i) => { if (i === parts.length - 1) cur[p] = v; else { if (cur[p] == null) cur[p] = /^\d+$/.test(parts[i + 1]) ? [] : {}; cur = cur[p]; } });
    }
    return out;
  }

  // ================================================================== YAML (common subset)
  function toYAML(v, ind = 0) {
    const pad = ' '.repeat(ind);
    const scalar = x => { if (x === null) return 'null'; if (typeof x === 'boolean' || typeof x === 'number') return String(x); const s = String(x); if (s === '' || /^[\s]|[\s]$|^[-?:,[\]{}#&*!|>'"%@`]|: | #|^(true|false|null|yes|no|on|off|~)$|^[+-]?(\d|\.\d)/i.test(s) || s.includes('\n') && false) return JSON.stringify(s); if (s.includes('\n')) return `|\n${s.split('\n').map(l => pad + '  ' + l).join('\n')}`; return s; };
    if (Array.isArray(v)) { if (!v.length) return '[]'; return v.map(x => (x && typeof x === 'object' && Object.keys(x).length ? `${pad}- ${toYAML(x, ind + 2).trimStart()}` : `${pad}- ${x && typeof x === 'object' ? (Array.isArray(x) ? '[]' : '{}') : scalar(x)}`)).join('\n'); }
    if (v && typeof v === 'object') { const ks = Object.keys(v); if (!ks.length) return '{}'; return ks.map(k => { const key = /^[\w.-]+$/.test(k) ? k : JSON.stringify(k); const x = v[k]; if (x && typeof x === 'object' && Object.keys(x).length) return `${pad}${key}:\n${toYAML(x, ind + 2)}`; return `${pad}${key}: ${x && typeof x === 'object' ? (Array.isArray(x) ? '[]' : '{}') : scalar(x)}`; }).join('\n'); }
    return pad + scalar(v);
  }
  function parseYAML(src) {
    const raw = src.replace(/\t/g, '  ').split(/\r?\n/);
    const L = [];
    for (let i = 0; i < raw.length; i++) {
      let line = raw[i]; if (/^\s*(#|$)/.test(line) || /^(---|\.\.\.)\s*$/.test(line)) continue;
      line = stripComment(line);
      L.push({ ind: line.match(/^ */)[0].length, text: line.trim(), i });
    }
    let p = 0;
    function stripComment(l) { let q = null; for (let i = 0; i < l.length; i++) { const c = l[i]; if (q) { if (c === q) q = null; } else if (c === '"' || c === "'") q = c; else if (c === '#' && (i === 0 || /\s/.test(l[i - 1]))) return l.slice(0, i).replace(/\s+$/, ''); } return l.replace(/\s+$/, ''); }
    function scalar(s) {
      s = s.trim(); if (s === '' || s === '~' || s === 'null') return null; if (s === 'true' || s === 'yes' || s === 'on') return true; if (s === 'false' || s === 'no' || s === 'off') return false;
      if (/^-?\d+$/.test(s)) return parseInt(s, 10); if (/^-?(\d+\.\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return parseFloat(s); if (/^0x[0-9a-f]+$/i.test(s)) return parseInt(s, 16);
      if (s.startsWith('"')) return JSON.parse(s); if (s.startsWith("'")) return s.slice(1, -1).replace(/''/g, "'");
      if (s.startsWith('[') || s.startsWith('{')) return flow(s);
      return s;
    }
    function flow(s) { const j = s.replace(/([{,]\s*)([^"'{}\[\],:\s][^{}\[\],:]*?)\s*:/g, '$1"$2":').replace(/(?<=[\[,:]\s*)([^"'{}\[\],\s][^{}\[\],]*?)(?=\s*[\],}])/g, m => { const v = scalar(m); return typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v); }); try { return JSON.parse(j); } catch (e) { throw new Error(`Line with ${s.slice(0, 30)}: inline list/object not understood`); } }
    function block(ind) {
      if (p >= L.length) return null;
      const first = L[p];
      if (first.text.startsWith('- ') || first.text === '-') {
        const arr = [];
        while (p < L.length && L[p].ind === ind && (L[p].text.startsWith('- ') || L[p].text === '-')) {
          const rest = L[p].text.slice(1).trim(); const lineInd = L[p].ind; p++;
          if (!rest) arr.push(p < L.length && L[p].ind > lineInd ? block(L[p].ind) : null);
          else if (/^[^"'[{][^:]*:(\s|$)/.test(rest) || /^"[^"]*":(\s|$)/.test(rest)) { L.splice(p, 0, { ind: lineInd + 2, text: rest }); arr.push(block(lineInd + 2)); }
          else arr.push(multiline(rest, lineInd));
        }
        return arr;
      }
      const obj = {};
      while (p < L.length && L[p].ind === ind) {
        const t = L[p].text; const m = /^("[^"]*"|'[^']*'|[^:]+?)\s*:(?:\s+(.*)|$)/.exec(t);
        if (!m) throw new Error(`Line ${L[p].i + 1}: expected "key: value"`);
        const key = m[1].startsWith('"') ? JSON.parse(m[1]) : m[1].replace(/^'|'$/g, ''); const val = m[2]; const lineInd = L[p].ind; p++;
        if (val == null || val === '') obj[key] = p < L.length && L[p].ind > lineInd ? block(L[p].ind) : (p < L.length && L[p].ind === lineInd && L[p].text.startsWith('- ') ? block(lineInd) : null);
        else obj[key] = multiline(val, lineInd);
      }
      return obj;
    }
    function multiline(val, lineInd) {
      if (/^[|>][+-]?$/.test(val)) {
        const parts = []; while (p < L.length && L[p].ind > lineInd) { parts.push(raw[L[p].i].slice(lineInd + 2)); p++; }
        return val[0] === '|' ? parts.join('\n') + (val.includes('-') ? '' : '\n') : parts.join(' ') + (val.includes('-') ? '' : '\n');
      }
      return scalar(val);
    }
    if (!L.length) return null;
    const v = block(L[0].ind);
    if (p < L.length) throw new Error(`Line ${L[p].i + 1}: unexpected indentation`);
    return v;
  }

  // ================================================================== XML
  function xmlToJson(src, attrPrefix = '@') {
    const doc = new DOMParser().parseFromString(src, 'application/xml');
    const err = doc.querySelector('parsererror'); if (err) throw new Error(`Not valid XML: ${err.textContent.split('\n')[0]}`);
    const conv = el => {
      const o = {}; for (const a of el.attributes) o[attrPrefix + a.name] = typedVal(a.value);
      const kids = [...el.childNodes]; const texts = kids.filter(n => n.nodeType === 3 || n.nodeType === 4).map(n => n.nodeValue).join('').trim();
      const els = kids.filter(n => n.nodeType === 1);
      if (!els.length && !el.attributes.length) return typedVal(texts);
      if (texts) o['#text'] = typedVal(texts);
      for (const c of els) { const v = conv(c); if (c.nodeName in o) { if (!Array.isArray(o[c.nodeName])) o[c.nodeName] = [o[c.nodeName]]; o[c.nodeName].push(v); } else o[c.nodeName] = v; }
      return o;
    };
    return { [doc.documentElement.nodeName]: conv(doc.documentElement) };
  }
  function jsonToXml(v, rootName = 'root', ind = '  ') {
    const escX = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const tag = n => (/^[A-Za-z_][\w.-]*$/.test(n) ? n : 'item');
    const node = (name, val, d) => {
      const p = ind.repeat(d);
      if (Array.isArray(val)) return val.map(x => node(name, x, d)).join('\n');
      if (val && typeof val === 'object') {
        const attrs = Object.entries(val).filter(([k]) => k.startsWith('@')).map(([k, x]) => ` ${k.slice(1)}="${escX(x)}"`).join('');
        const kids = Object.entries(val).filter(([k]) => !k.startsWith('@') && k !== '#text');
        const text = val['#text'] != null ? escX(val['#text']) : '';
        if (!kids.length) return `${p}<${tag(name)}${attrs}${text ? `>${text}</${tag(name)}>` : '/>'}`;
        return `${p}<${tag(name)}${attrs}>${text}\n${kids.map(([k, x]) => node(k, x, d + 1)).join('\n')}\n${p}</${tag(name)}>`;
      }
      return `${p}<${tag(name)}>${val == null ? '' : escX(val)}</${tag(name)}>`;
    };
    const keys = v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v) : [];
    const body = keys.length === 1 && !Array.isArray(v[keys[0]]) ? node(keys[0], v[keys[0]], 0) : node(rootName, Array.isArray(v) ? { item: v } : v, 0);
    return `<?xml version="1.0" encoding="UTF-8"?>\n${body}`;
  }
  function prettyXml(src, indent = '  ', minify = false) {
    const doc = new DOMParser().parseFromString(src, 'application/xml');
    const err = doc.querySelector('parsererror'); if (err) throw new Error(`Not valid XML: ${err.textContent.split('\n')[0]}`);
    const ser = (n, d) => {
      const p = minify ? '' : indent.repeat(d); const nl = minify ? '' : '\n';
      if (n.nodeType === 3) { const t = n.nodeValue.trim(); return t ? p + t.replace(/&/g, '&amp;').replace(/</g, '&lt;') : ''; }
      if (n.nodeType === 4) return `${p}<![CDATA[${n.nodeValue}]]>`;
      if (n.nodeType === 8) return minify ? '' : `${p}<!--${n.nodeValue}-->`;
      if (n.nodeType !== 1) return '';
      const attrs = [...n.attributes].map(a => ` ${a.name}="${a.value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`).join('');
      const kids = [...n.childNodes].map(c => ser(c, d + 1)).filter(Boolean);
      if (!kids.length) return `${p}<${n.nodeName}${attrs}/>`;
      if (kids.length === 1 && n.childNodes.length === 1 && n.firstChild.nodeType === 3) return `${p}<${n.nodeName}${attrs}>${kids[0].trim()}</${n.nodeName}>`;
      return `${p}<${n.nodeName}${attrs}>${nl}${kids.join(nl)}${nl}${p}</${n.nodeName}>`;
    };
    const decl = /^\s*<\?xml[^>]*\?>/.exec(src);
    return (decl ? decl[0].trim() + (minify ? '' : '\n') : '') + ser(doc.documentElement, 0);
  }

  // ================================================================== beautifiers
  function beautifyCSS(s, ind = '  ') {
    s = s.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/\n/g, '\u0001')).replace(/\s+/g, ' ');
    let out = '', d = 0; let inStr = null;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (inStr) { out += c; if (c === inStr && s[i - 1] !== '\\') inStr = null; continue; }
      if (c === '"' || c === "'") { inStr = c; out += c; continue; }
      if (c === '{') { out = out.trimEnd() + ' {\n' + ind.repeat(++d); }
      else if (c === '}') { d = Math.max(0, d - 1); out = out.trimEnd() + '\n' + ind.repeat(d) + '}\n' + ind.repeat(d); }
      else if (c === ';') { out = out.trimEnd() + ';\n' + ind.repeat(d); }
      else if (c === ' ' && /[\n ]$/.test(out)) continue;
      else out += c;
    }
    return out.replace(/:(?=\S)(?![^{]*\{)/g, ': ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/\u0001/g, '\n').replace(/}\n(?=\S)/g, '}\n\n').trim();
  }
  const minifyCSS = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([{}:;,>~+])\s*/g, '$1').replace(/;}/g, '}').replace(/\b0(px|em|rem|%)/g, '0').trim();
  const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
  function beautifyHTML(s, ind = '  ') {
    const tokens = s.replace(/>\s+</g, '><').match(/<!--[\s\S]*?-->|<(script|style|pre|textarea)\b[\s\S]*?<\/\1>|<[^>]+>|[^<]+/gi) || [];
    let d = 0; const out = [];
    for (let t of tokens) {
      if (/^<\//.test(t)) { d = Math.max(0, d - 1); out.push(ind.repeat(d) + t); }
      else if (/^<!|^<\?/.test(t)) out.push(ind.repeat(d) + t);
      else if (/^<(script|style|pre|textarea)\b/i.test(t)) { const m = /^(<[^>]+>)([\s\S]*?)(<\/[^>]+>)$/.exec(t); const tag = m[1].slice(1).split(/[\s>]/)[0].toLowerCase(); let inner = m[2]; if (tag === 'style') inner = beautifyCSS(inner, ind); else if (tag === 'script') inner = beautifyJS(inner, ind); out.push(ind.repeat(d) + m[1]); if (inner.trim()) out.push(tag === 'pre' || tag === 'textarea' ? inner : inner.split('\n').map(l => ind.repeat(d + 1) + l).join('\n')); out.push(ind.repeat(d) + m[3]); }
      else if (/^</.test(t)) { out.push(ind.repeat(d) + t); const name = t.slice(1).split(/[\s/>]/)[0].toLowerCase(); if (!VOID.has(name) && !/\/>$/.test(t)) d++; }
      else { const txt = t.trim(); if (txt) out.push(ind.repeat(d) + txt); }
    }
    // put short text-only elements on one line
    return out.join('\n').replace(/(<([a-z0-9-]+)[^>]*>)\n\s*([^<\n]{0,80})\n\s*(<\/\2>)/gi, '$1$3$4');
  }
  const minifyHTML = s => s.replace(/<!--(?!\[if)[\s\S]*?-->/g, '').replace(/>\s+</g, '><').replace(/\s{2,}/g, ' ').trim();
  function beautifyJS(s, ind = '  ') {
    // light-weight re-indenter: respects strings, comments, template literals and regex-ish literals
    let out = '', d = 0, i = 0; const n = s.length; let paren = 0;
    const nl = () => { out = out.replace(/[ \t]+$/, '') + '\n' + ind.repeat(d); };
    while (i < n) {
      const c = s[i], c2 = s.slice(i, i + 2);
      if (c2 === '//') { const e = s.indexOf('\n', i); const end = e < 0 ? n : e; out += s.slice(i, end); i = end; nl(); i++; continue; }
      if (c2 === '/*') { const e = s.indexOf('*/', i + 2); const end = e < 0 ? n : e + 2; out += s.slice(i, end); i = end; continue; }
      if (c === '"' || c === "'" || c === '`') { let j = i + 1; while (j < n && s[j] !== c) { if (s[j] === '\\') j++; j++; } out += s.slice(i, j + 1); i = j + 1; continue; }
      if (c === '\n' || c === '\r') { i++; if (!/[{;}\n]\s*$/.test(out) && !/^\s*[})\].,;]/.test(s.slice(i))) { out = out.replace(/[ \t]+$/, ''); if (!/\s$/.test(out)) out += ' '; } continue; }
      if (c === ' ' || c === '\t') { if (!/[\s(\[]$/.test(out)) out += ' '; i++; continue; }
      if (c === '(' || c === '[') paren++; if (c === ')' || c === ']') paren--;
      if (c === '{') { out = out.replace(/\s*$/, ' ') + '{'; d++; nl(); i++; continue; }
      if (c === '}') { d = Math.max(0, d - 1); out = out.replace(/\s*$/, ''); nl(); out += '}'; i++; const rest = s.slice(i).match(/^\s*(\S)/); if (rest && !/[),;.\]]/.test(rest[1]) && !/^\s*(else|catch|finally|while)\b/.test(s.slice(i))) nl(); else if (rest && /^\s*(else|catch|finally|while)\b/.test(s.slice(i))) out += ' '; continue; }
      if (c === ';') { out += ';'; i++; if (paren <= 0) nl(); continue; }
      out += c; i++;
    }
    return out.replace(/\n\s*\n\s*\n/g, '\n\n').replace(/[ \t]+$/gm, '').trim();
  }
  const minifyJS = s => s.replace(/("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (m, str) => str || '').replace(/("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\s+/g, (m, str) => str || ' ').replace(/("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)| ?([{}()[\];,:=<>+\-*/%&|!?]) ?/g, (m, str, op) => str || op).trim();
  function formatSQL(s, ind = '  ') {
    const kw = 'SELECT|FROM|WHERE|AND|OR|ORDER BY|GROUP BY|HAVING|LIMIT|OFFSET|INSERT INTO|VALUES|UPDATE|SET|DELETE FROM|LEFT JOIN|RIGHT JOIN|INNER JOIN|OUTER JOIN|FULL JOIN|CROSS JOIN|JOIN|ON|UNION ALL|UNION|CREATE TABLE|ALTER TABLE|DROP TABLE|WITH|CASE|WHEN|THEN|ELSE|END|AS|IN|NOT|NULL|IS|LIKE|BETWEEN|DISTINCT|COUNT|SUM|AVG|MIN|MAX|ASC|DESC|PRIMARY KEY|INTO|EXISTS';
    let t = s.replace(/\s+/g, ' ').trim().replace(new RegExp(`\\b(${kw})\\b`, 'gi'), m => m.toUpperCase());
    t = t.replace(/\b(SELECT|FROM|WHERE|ORDER BY|GROUP BY|HAVING|LIMIT|OFFSET|INSERT INTO|VALUES|UPDATE|SET|DELETE FROM|(?:LEFT|RIGHT|INNER|OUTER|FULL|CROSS) JOIN|JOIN|UNION ALL|UNION|WITH)\b/g, '\n$1').replace(/\b(AND|OR)\b/g, `\n${ind}$1`).replace(/,\s*/g, ', ');
    t = t.replace(/^\n/, '').replace(/(SELECT(?: DISTINCT)?) (.*?)(?=\nFROM|$)/gs, (m, a, cols) => `${a}\n${ind}${cols.split(/, (?![^(]*\))/).join(`,\n${ind}`)}`);
    return t.trim();
  }

  // ================================================================== syntax highlight (black ink: bold keywords, italic comments, grey strings)
  const LANGS = {
    js: { kw: 'await break case catch class const continue debugger default delete do else export extends finally for function if import in instanceof let new of return static super switch this throw try typeof var void while with yield async true false null undefined', com: [/\/\/[^\n]*/, /\/\*[\s\S]*?\*\//], str: /`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/ },
    python: { kw: 'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield self print', com: [/#[^\n]*/], str: /"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/ },
    css: { kw: 'important media import keyframes from to root', com: [/\/\*[\s\S]*?\*\//], str: /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/ },
    html: { markup: true },
    json: { kw: 'true false null', com: [], str: /"(?:\\.|[^"\\])*"/ },
    sql: { kw: 'select from where and or not insert into values update set delete create table alter drop join left right inner outer on group by order having limit as distinct union all null is in like between case when then else end primary key foreign references count sum avg min max', com: [/--[^\n]*/, /\/\*[\s\S]*?\*\//], str: /'(?:''|[^'])*'/, ci: true },
    c: { kw: 'auto break case char const continue default do double else enum extern float for goto if int long register return short signed sizeof static struct switch typedef union unsigned void volatile while bool class public private protected virtual namespace using template typename new delete this true false nullptr include define', com: [/\/\/[^\n]*/, /\/\*[\s\S]*?\*\//], str: /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/ },
    java: { kw: 'abstract boolean break byte case catch char class const continue default do double else enum extends final finally float for if implements import instanceof int interface long native new package private protected public return short static super switch synchronized this throw throws try void volatile while true false null var string', com: [/\/\/[^\n]*/, /\/\*[\s\S]*?\*\//], str: /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/ },
    csharp: { kw: 'abstract as base bool break byte case catch char checked class const continue decimal default delegate do double else enum event explicit extern false finally fixed float for foreach goto if implicit in int interface internal is lock long namespace new null object operator out override params private protected public readonly ref return sbyte sealed short sizeof stackalloc static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using var virtual void volatile while async await', com: [/\/\/[^\n]*/, /\/\*[\s\S]*?\*\//], str: /@?"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/ },
    bash: { kw: 'if then else elif fi for while do done case esac function in return export local echo exit', com: [/#[^\n]*/], str: /"(?:\\.|[^"\\])*"|'[^']*'/ },
    lua: { kw: 'and break do else elseif end false for function goto if in local nil not or repeat return then true until while', com: [/--\[\[[\s\S]*?\]\]/, /--[^\n]*/], str: /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\[\[[\s\S]*?\]\]/ },
  };
  function highlight(code, lang, colors) {
    const st = colors ? { kw: 'color:#7c3aed;font-weight:600', com: 'color:#6b7280;font-style:italic', str: 'color:#047857', num: 'color:#b45309', tag: 'color:#1d4ed8', attr: 'color:#b45309' } : { kw: 'font-weight:700', com: 'color:#6b6b6b;font-style:italic', str: 'color:#3d3d3d;background:#f1f1f1', num: 'text-decoration:underline dotted', tag: 'font-weight:700', attr: 'font-style:italic' };
    const span = (cls, t) => `<span style="${st[cls]}">${esc(t)}</span>`;
    const L = LANGS[lang];
    if (L.markup) return esc(code).replace(/(&lt;!--[\s\S]*?--&gt;)|(&lt;\/?)([\w:-]+)((?:\s+[\w:-]+(?:=(?:&quot;[^&]*?&quot;|&#39;[^&]*?&#39;|[^\s&]+))?)*)(\s*\/?&gt;)/g, (m, com, open, name, attrs, close) => com ? `<span style="${st.com}">${com}</span>` : `${open}<span style="${st.tag}">${name}</span>${attrs.replace(/([\w:-]+)(=)?((?:&quot;[^&]*?&quot;)|(?:&#39;[^&]*?&#39;)|[^\s&]*)?/g, (a, n, eq, v) => `<span style="${st.attr}">${n}</span>${eq || ''}${v ? `<span style="${st.str}">${v}</span>` : ''}`)}${close}`);
    const parts = [...L.com.map(r => r.source), L.str.source, '\\b\\d+(?:\\.\\d+)?\\b', '[A-Za-z_$][\\w$]*'];
    const re = new RegExp(parts.map(p => `(${p})`).join('|'), 'g'); const kws = new Set(L.kw.split(' ').map(k => (L.ci ? k.toLowerCase() : k)));
    let out = '', last = 0, m;
    while ((m = re.exec(code))) {
      out += esc(code.slice(last, m.index)); last = re.lastIndex; const t = m[0]; const gi = m.slice(1).findIndex(x => x !== undefined);
      if (gi < L.com.length) out += span('com', t); else if (gi === L.com.length) out += span('str', t); else if (gi === L.com.length + 1) out += span('num', t); else out += kws.has(L.ci ? t.toLowerCase() : t) ? span('kw', t) : esc(t);
      if (re.lastIndex === m.index) re.lastIndex++;
    }
    return out + esc(code.slice(last));
  }

  // ================================================================== diff (Myers)
  function diff(a, b) {
    const n = a.length, m = b.length, max = n + m; const v = new Map([[1, 0]]); const trace = [];
    for (let d = 0; d <= max; d++) {
      trace.push(new Map(v));
      for (let k = -d; k <= d; k += 2) {
        let x = k === -d || (k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1)) ? v.get(k + 1) : v.get(k - 1) + 1; let y = x - k;
        while (x < n && y < m && a[x] === b[y]) { x++; y++; }
        v.set(k, x);
        if (x >= n && y >= m) {
          const ops = []; let cx = n, cy = m;
          for (let dd = trace.length - 1; dd > 0; dd--) {
            const vv = trace[dd]; const kk = cx - cy; const prevK = kk === -dd || (kk !== dd && (vv.get(kk - 1) ?? -1) < (vv.get(kk + 1) ?? -1)) ? kk + 1 : kk - 1;
            const px = vv.get(prevK); const py = px - prevK;
            while (cx > px && cy > py) { ops.push(['=', a[cx - 1]]); cx--; cy--; }
            if (cx === px) ops.push(['+', b[cy - 1]]); else ops.push(['-', a[cx - 1]]);
            cx = px; cy = py;
          }
          while (cx > 0 && cy > 0) { ops.push(['=', a[cx - 1]]); cx--; cy--; }
          return ops.reverse();
        }
      }
      if (d > 4000) throw new Error('These texts are too different to compare quickly.');
    }
    return [];
  }

  // ================================================================== hashes
  function md5(bytes) {
    const K2 = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);
    const S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
    const len = bytes.length; const total = ((len + 8 >> 6) + 1) * 64; const buf = new Uint8Array(total); buf.set(bytes); buf[len] = 0x80;
    const dv = new DataView(buf.buffer); dv.setUint32(total - 8, (len * 8) >>> 0, true); dv.setUint32(total - 4, Math.floor(len / 0x20000000), true);
    let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
    for (let off = 0; off < total; off += 64) {
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) {
        let F, g;
        if (i < 16) { F = (B & C) | (~B & D); g = i; } else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; } else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; } else { F = C ^ (B | ~D); g = (7 * i) % 16; }
        F = (F + A + K2[i] + dv.getUint32(off + g * 4, true)) >>> 0; A = D; D = C; C = B; B = (B + ((F << S[i]) | (F >>> (32 - S[i])))) >>> 0;
      }
      a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
    }
    return [a0, b0, c0, d0].map(x => [0, 8, 16, 24].map(s => ((x >>> s) & 255).toString(16).padStart(2, '0')).join('')).join('');
  }
  async function hashAll(bytes) {
    const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
    const out = [['MD5', md5(bytes)]];
    for (const alg of ['SHA-1', 'SHA-256', 'SHA-384', 'SHA-512']) out.push([alg, hex(await crypto.subtle.digest(alg, bytes))]);
    out.push(['CRC-32', K.crc32(bytes).toString(16).padStart(8, '0')]);
    let a = 1, b2 = 0; for (const x of bytes) { a = (a + x) % 65521; b2 = (b2 + a) % 65521; } out.push(['Adler-32', ((b2 << 16 | a) >>> 0).toString(16).padStart(8, '0')]);
    let fnv = 0x811c9dc5; for (const x of bytes) { fnv ^= x; fnv = Math.imul(fnv, 0x01000193) >>> 0; } out.push(['FNV-1a (32-bit)', fnv.toString(16).padStart(8, '0')]);
    return out;
  }
  EIKit.hashAll = hashAll; EIKit.md5 = md5;

  // ================================================================== encoders
  const enc = new TextEncoder(), dec = new TextDecoder('utf-8', { fatal: false });
  const b64e = s => { const b = enc.encode(s); let bin = ''; for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(bin); };
  const b64d = s => { s = s.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const bin = atob(s); return dec.decode(Uint8Array.from(bin, c => c.charCodeAt(0))); };
  const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const b32e = s => { const b = enc.encode(s); let bits = 0, val = 0, out = ''; for (const x of b) { val = (val << 8) | x; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } } if (bits) out += B32[(val << (5 - bits)) & 31]; while (out.length % 8) out += '='; return out; };
  const b32d = s => { s = s.toUpperCase().replace(/[=\s]/g, ''); let bits = 0, val = 0; const out = []; for (const c of s) { const i = B32.indexOf(c); if (i < 0) throw new Error(`"${c}" is not Base32`); val = (val << 5) | i; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } } return dec.decode(new Uint8Array(out)); };
  const htmlEnc = (s, all) => s.replace(all ? /[^\w\s]|[^\x00-\x7F]/gu : /[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || `&#${c.codePointAt(0)};`));
  const htmlDec = s => { const t = document.createElement('textarea'); t.innerHTML = s; return t.value; };
  const uniEsc = (s, style) => [...s].map(c => { const cp = c.codePointAt(0); if (cp < 128 && style !== 'all') return c; if (style === 'py' || style === 'json' || style === 'js' || style === 'all') return cp > 0xFFFF ? (style === 'py' ? `\\U${cp.toString(16).padStart(8, '0')}` : style === 'js' ? `\\u{${cp.toString(16)}}` : [...String.fromCodePoint(cp)].map(() => '').join('') + c.split('').map(u => `\\u${u.charCodeAt(0).toString(16).padStart(4, '0')}`).join('')) : `\\u${cp.toString(16).padStart(4, '0')}`; if (style === 'css') return `\\${cp.toString(16)} `; if (style === 'html') return `&#x${cp.toString(16)};`; if (style === 'uplus') return `U+${cp.toString(16).toUpperCase().padStart(4, '0')} `; return c; }).join('');
  const uniUnesc = s => s.replace(/\\u\{([0-9a-f]+)\}|\\U([0-9a-f]{8})|\\u([0-9a-f]{4})|\\x([0-9a-f]{2})|&#x([0-9a-f]+);|&#(\d+);|U\+([0-9A-F]{4,6})\s?/gi, (m, a, b, c, d, e, f, g) => String.fromCodePoint(parseInt(a || b || c || d || e || g, 16) || +f)).replace(/(\\u[0-9a-f]{4})/gi, m => m);
  const qpEnc = s => [...enc.encode(s)].map(b => (b >= 33 && b <= 126 && b !== 61 ? String.fromCharCode(b) : b === 32 ? ' ' : b === 10 ? '\n' : `=${b.toString(16).toUpperCase().padStart(2, '0')}`)).join('');
  const qpDec = s => dec.decode(new Uint8Array([...s.replace(/=\r?\n/g, '').matchAll(/=([0-9A-F]{2})|[\s\S]/gi)].map(m => (m[1] ? parseInt(m[1], 16) : m[0].charCodeAt(0)))));
  const CODECS = {
    base64: ['Base64', b64e, b64d], base64url: ['Base64 URL-safe', s => b64e(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), b64d], base32: ['Base32', b32e, b32d],
    url: ['URL encode (component)', encodeURIComponent, s => decodeURIComponent(s.replace(/\+/g, ' '))], urlfull: ['URL encode (whole address)', encodeURI, decodeURI],
    form: ['Form encode (spaces as +)', s => encodeURIComponent(s).replace(/%20/g, '+'), s => decodeURIComponent(s.replace(/\+/g, ' '))],
    html: ['HTML entities (special characters)', s => htmlEnc(s, false), htmlDec], htmlall: ['HTML entities (everything)', s => htmlEnc(s, true), htmlDec],
    json: ['JSON string', s => JSON.stringify(s), s => { const t = s.trim(); return JSON.parse(t.startsWith('"') ? t : `"${t}"`); }],
    js: ['JavaScript \\u escapes', s => uniEsc(s, 'js'), uniUnesc], py: ['Python \\u escapes', s => uniEsc(s, 'py'), uniUnesc], css: ['CSS escapes', s => uniEsc(s, 'css'), s => s.replace(/\\([0-9a-f]{1,6})\s?/gi, (m, x) => String.fromCodePoint(parseInt(x, 16)))],
    uplus: ['U+ code points', s => uniEsc(s, 'uplus').trim(), uniUnesc], qp: ['Quoted-printable', qpEnc, qpDec],
    datauri: ['Data URI (text)', s => `data:text/plain;charset=utf-8;base64,${b64e(s)}`, s => { const m = /^data:([^,]*?)(;base64)?,(.*)$/s.exec(s.trim()); if (!m) throw new Error('Not a data URI'); return m[2] ? b64d(m[3]) : decodeURIComponent(m[3]); }],
    hexstr: ['Hex string (UTF-8)', s => [...enc.encode(s)].map(b => b.toString(16).padStart(2, '0')).join(''), s => dec.decode(new Uint8Array((s.replace(/[^0-9a-f]/gi, '').match(/../g) || []).map(x => parseInt(x, 16))))],
  };

  // text <-> numbers
  function textToNums(s, base, unit, sep, pad, prefix) {
    const vals = unit === 'utf8' ? [...enc.encode(s)] : unit === 'utf16' ? [...s].flatMap(c => c.split('').map(u => u.charCodeAt(0))) : unit === 'utf32' || unit === 'cp' ? [...s].map(c => c.codePointAt(0)) : [...s].map(c => c.charCodeAt(0) & 255);
    const width = { 2: unit === 'utf8' || unit === 'ascii' ? 8 : unit === 'utf16' ? 16 : 21, 8: unit === 'utf8' ? 3 : 6, 16: unit === 'utf8' ? 2 : unit === 'utf16' ? 4 : 6, 10: 0 }[base];
    const pre = prefix ? { 2: '0b', 8: '0o', 16: '0x', 10: '' }[base] : '';
    return vals.map(v => pre + (pad && width ? v.toString(base).padStart(width, '0') : v.toString(base))).map(x => (base === 16 ? x.toUpperCase().replace('0X', '0x') : x)).join(sep);
  }
  function numsToText(s, base, unit) {
    const toks = s.trim().split(/[\s,;]+/).filter(Boolean).map(t => t.replace(/^0[xbo]/i, ''));
    let vals = toks;
    if (toks.length === 1 && (base === 2 || base === 16)) { const w = base === 2 ? 8 : 2; vals = toks[0].match(new RegExp(`.{1,${w}}`, 'g')); }
    const nums = vals.map(t => parseInt(t, base)); if (nums.some(Number.isNaN)) throw new Error('Some values are not valid in that number base.');
    if (unit === 'utf8') return dec.decode(new Uint8Array(nums)); if (unit === 'utf16') return String.fromCharCode(...nums); return String.fromCodePoint(...nums);
  }

  const SAMPLE_JSON = '{"name":"EveryInk","version":"1.0.0","offline":true,"tools":["Remove background","Convert files"],"size":{"width":1280,"height":800},"tags":null}';

  add('code', [
    // ================================================================ JSON
    T('json-format', 'JSON', 'JSON formatter & validator', 'Pretty-print, minify, sort keys or just check JSON, with the exact position of any mistake.',
      (s, o) => { if (!s.trim()) return ''; let v; try { v = JSON.parse(s); } catch (e) { const m = /position (\d+)/.exec(e.message); let where = ''; if (m) { const pos = +m[1]; const before = s.slice(0, pos); const line = before.split('\n').length, col = pos - before.lastIndexOf('\n'); where = ` (line ${line}, column ${col})`; } if (o.loose) { try { v = Function(`"use strict";return (${s})`)(); } catch (e2) { return { error: `Not valid JSON${where}: ${e.message}` }; } } else return { error: `Not valid JSON${where}: ${e.message}` }; } if (o.sort) v = sortKeys(v); const ind = o.indent === 'tab' ? '\t' : +o.indent; return { text: o.indent === 'min' ? JSON.stringify(v) : JSON.stringify(v, null, ind), ext: 'json', mime: 'application/json', note: '✓ Valid JSON' }; },
      [{ key: 'indent', label: 'Layout', type: 'select', choices: [['2', 'Pretty, 2 spaces'], ['4', 'Pretty, 4 spaces'], ['tab', 'Pretty, tabs'], ['min', 'Minified (one line)']], default: '2' }, { key: 'sort', label: 'Sort keys A→Z', type: 'check', default: false }, { key: 'loose', label: 'Accept loose JSON (single quotes, trailing commas, comments)', type: 'check', default: false }],
      { sample: SAMPLE_JSON, keywords: 'json formatter prettify json minify json validate json beautify json lint edit json' }),
    T('json-escape', 'JSON', 'JSON stringify / unstringify', 'Turn JSON (or any text) into an escaped string, or turn an escaped string back.',
      (s, o) => { if (o.dir === 'enc') return JSON.stringify(o.compact ? (() => { try { return JSON.stringify(JSON.parse(s)); } catch (e) { return s; } })() : s); try { const v = JSON.parse(s.trim()); return typeof v === 'string' ? (o.pretty ? (() => { try { return JSON.stringify(JSON.parse(v), null, 2); } catch (e) { return v; } })() : v) : JSON.stringify(v, null, 2); } catch (e) { return { error: `Not a JSON string: ${e.message}` }; } },
      [{ key: 'dir', label: 'Do', type: 'select', choices: [['enc', 'Stringify (escape)'], ['dec', 'Unstringify (unescape)']], default: 'enc' }, { key: 'compact', label: 'Minify JSON first', type: 'check', default: true, show: o => o.dir === 'enc' }, { key: 'pretty', label: 'Pretty-print the result', type: 'check', default: true, show: o => o.dir === 'dec' }],
      { sample: SAMPLE_JSON, keywords: 'stringify json unstringify escape json unescape json string literal' }),
    T('json-convert', 'JSON', 'Convert JSON', 'JSON to CSV, TSV, XML, YAML, a table, .properties, a Markdown or HTML table, or SQL inserts.',
      (s, o) => { let v; try { v = JSON.parse(s); } catch (e) { return { error: `Not valid JSON: ${e.message}` }; } switch (o.to) { case 'csv': return { text: toCSV(objectsToRows(v), ','), ext: 'csv' }; case 'tsv': return { text: toCSV(objectsToRows(v), '\t'), ext: 'tsv' }; case 'xml': return { text: jsonToXml(v, o.root), ext: 'xml' }; case 'yaml': return { text: toYAML(v), ext: 'yaml' }; case 'table': return { table: objectsToRows(v) }; case 'properties': return { text: Object.entries(flatten(v)).map(([k, x]) => `${k}=${String(x ?? '').replace(/\n/g, '\\n')}`).join('\n'), ext: 'properties' }; case 'md': return mdTable(objectsToRows(v)); case 'html': return htmlTable(objectsToRows(v)); case 'sql': return sqlInserts(objectsToRows(v), o.root); case 'text': return Object.entries(flatten(v)).map(([k, x]) => `${k}: ${x}`).join('\n'); case 'bson': return bsonHex(v); default: return s; } },
      [{ key: 'to', label: 'To', type: 'select', choices: [['csv', 'CSV'], ['tsv', 'TSV'], ['xml', 'XML'], ['yaml', 'YAML'], ['table', 'Table (view)'], ['md', 'Markdown table'], ['html', 'HTML table'], ['sql', 'SQL INSERT statements'], ['properties', '.properties'], ['text', 'Plain text (key: value)'], ['bson', 'BSON (hex)']], default: 'csv' }, { key: 'root', label: 'Root / table name', type: 'text', default: 'root', show: o => o.to === 'xml' || o.to === 'sql' }],
      { sample: '[{"id":1,"name":"Anna","city":"Oslo"},{"id":2,"name":"Chen","city":"Taipei","tags":["a","b"]}]', keywords: 'convert json to csv json to tsv json to xml json to yaml json to text json to properties json to table json to markdown json to sql json to bson' }),
    T('to-json', 'JSON', 'Convert to JSON', 'CSV, TSV, XML, YAML or .properties into JSON.',
      (s, o) => { try { let v; switch (o.from) { case 'csv': case 'tsv': { const { rows } = parseCSV(s, o.from === 'tsv' ? '\t' : 'auto'); v = o.shape === 'arrays' ? rows : rowsToObjects(rows, true, o.typed); break; } case 'xml': v = xmlToJson(s); break; case 'yaml': v = parseYAML(s); break; case 'properties': v = unflatten(Object.fromEntries(s.split(/\r?\n/).filter(l => l.trim() && !/^\s*[#!]/.test(l)).map(l => { const m = /^\s*([^=:\s]+)\s*[=:\s]\s*(.*)$/.exec(l); return m ? [m[1], typedVal(m[2].replace(/\\n/g, '\n'))] : [l.trim(), '']; }))); break; default: v = s; } return { text: JSON.stringify(v, null, 2), ext: 'json' }; } catch (e) { return { error: e.message }; } },
      [{ key: 'from', label: 'From', type: 'select', choices: [['csv', 'CSV'], ['tsv', 'TSV'], ['xml', 'XML'], ['yaml', 'YAML'], ['properties', '.properties']], default: 'csv' }, { key: 'shape', label: 'Rows as', type: 'select', choices: [['objects', 'Objects with header names'], ['arrays', 'Plain arrays']], default: 'objects', show: o => o.from === 'csv' || o.from === 'tsv' }, { key: 'typed', label: 'Turn numbers and true/false into real values', type: 'check', default: true, show: o => o.from === 'csv' || o.from === 'tsv' }],
      { sample: SAMPLE_CSV, keywords: 'convert csv to json tsv to json xml to json yaml to json properties to json' }),
    T('json-flatten', 'JSON', 'Flatten or unflatten JSON', 'Nested JSON to "a.b[0].c" keys and back, or flatten nested arrays.',
      (s, o) => { let v; try { v = JSON.parse(s); } catch (e) { return { error: `Not valid JSON: ${e.message}` }; } if (o.mode === 'flat') return JSON.stringify(flatten(v, '', {}, o.sep), null, 2); if (o.mode === 'unflat') return JSON.stringify(unflatten(v), null, 2); if (!Array.isArray(v)) return { error: 'For arrays, give a JSON array.' }; return JSON.stringify(v.flat(o.depth || Infinity), null, 2); },
      [{ key: 'mode', label: 'Do', type: 'select', choices: [['flat', 'Flatten object'], ['unflat', 'Unflatten object'], ['array', 'Flatten nested array']], default: 'flat' }, { key: 'sep', label: 'Key separator', type: 'text', default: '.', show: o => o.mode === 'flat' }, { key: 'depth', label: 'Levels (0 = all)', type: 'number', default: 0, min: 0, show: o => o.mode === 'array' }],
      { sample: SAMPLE_JSON, keywords: 'flatten json object unflatten flatten json array nested dot notation' }),
    T('json-extract', 'JSON', 'JSON keys, values & paths', 'List every key, value or path in JSON, or pick values with a simple path like tools[0] or size.width.',
      (s, o) => { let v; try { v = JSON.parse(s); } catch (e) { return { error: `Not valid JSON: ${e.message}` }; } const flat = flatten(v); if (o.what === 'keys') { const ks = new Set(); const walk = x => { if (x && typeof x === 'object') for (const [k, y] of Object.entries(x)) { if (!Array.isArray(x)) ks.add(k); walk(y); } }; walk(v); return [...ks].join('\n'); } if (o.what === 'values') return Object.values(flat).map(x => (typeof x === 'object' ? JSON.stringify(x) : String(x))).join('\n'); if (o.what === 'paths') return { table: [['Path', 'Value'], ...Object.entries(flat).map(([k, x]) => [k, typeof x === 'object' ? JSON.stringify(x) : String(x)])] }; const parts = o.path.replace(/^\$\.?/, '').replace(/\[(\d+|\*)\]/g, '.$1').split('.').filter(Boolean); let cur = [v]; for (const p of parts) cur = cur.flatMap(x => (x == null ? [] : p === '*' ? Object.values(x) : x[p] !== undefined ? [x[p]] : [])); return JSON.stringify(cur.length === 1 ? cur[0] : cur, null, 2); },
      [{ key: 'what', label: 'Show', type: 'select', choices: [['keys', 'All keys'], ['values', 'All values'], ['paths', 'Every path with its value'], ['path', 'Values at a path']], default: 'paths' }, { key: 'path', label: 'Path (like size.width or tools[*])', type: 'text', default: 'tools[0]', show: o => o.what === 'path' }],
      { sample: SAMPLE_JSON, keywords: 'extract json keys extract json values json path query jq' }),
    T('json-analyze', 'JSON', 'Analyze JSON', 'Size, depth and how many objects, arrays, strings, numbers, booleans and nulls it holds.',
      s => { let v; try { v = JSON.parse(s); } catch (e) { return { error: `Not valid JSON: ${e.message}` }; } const c = { object: 0, array: 0, string: 0, number: 0, boolean: 0, null: 0, keys: 0 }; let depth = 0; const walk = (x, d) => { depth = Math.max(depth, d); if (x === null) c.null++; else if (Array.isArray(x)) { c.array++; x.forEach(y => walk(y, d + 1)); } else if (typeof x === 'object') { c.object++; c.keys += Object.keys(x).length; Object.values(x).forEach(y => walk(y, d + 1)); } else c[typeof x]++; }; walk(v, 0); return { html: `<dl><dt>Size</dt><dd>${new Blob([s]).size.toLocaleString()} bytes (${JSON.stringify(v).length.toLocaleString()} minified)</dd><dt>Deepest level</dt><dd>${depth}</dd>${Object.entries(c).map(([k, n]) => `<dt>${k === 'keys' ? 'Keys' : `${k[0].toUpperCase()}${k.slice(1)}s`}</dt><dd>${n}</dd>`).join('')}</dl>` }; },
      [], { sample: SAMPLE_JSON, keywords: 'analyze json statistics depth count types' }),
    T('json-obfuscate', 'JSON', 'Hide or censor JSON data', 'Replace string values with *** or random text, or remove chosen keys, keeping the structure.',
      (s, o) => { let v; try { v = JSON.parse(s); } catch (e) { return { error: `Not valid JSON: ${e.message}` }; } const drop = new Set(o.keys.split(/[,\s]+/).filter(Boolean)); const walk = (x, key) => { if (Array.isArray(x)) return x.map(y => walk(y)); if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).filter(([k]) => o.mode !== 'remove' || !drop.has(k)).map(([k, y]) => [o.mode === 'keys' ? `k${Math.abs([...k].reduce((a, c) => a * 31 + c.charCodeAt(0) | 0, 7)).toString(36)}` : k, (o.mode === 'censor' && drop.size && !drop.has(k)) ? y : walk(y, k)])); if (o.mode === 'strings' && typeof x === 'string') return '*'.repeat(Math.min(12, x.length)); if (o.mode === 'censor' && (typeof x === 'string' || typeof x === 'number')) return typeof x === 'number' ? 0 : '█'.repeat(Math.min(12, x.length)); if (o.mode === 'random' && typeof x === 'string') return Math.random().toString(36).slice(2, 2 + Math.max(1, Math.min(10, x.length))); return x; }; return JSON.stringify(walk(v), null, 2); },
      [{ key: 'mode', label: 'Do', type: 'select', choices: [['strings', 'Hide all strings (***)'], ['censor', 'Censor values of chosen keys'], ['random', 'Replace strings with random text'], ['remove', 'Remove chosen keys'], ['keys', 'Obfuscate key names']], default: 'strings' }, { key: 'keys', label: 'Keys (comma separated)', type: 'text', default: 'name, email, password', show: o => o.mode === 'censor' || o.mode === 'remove' }],
      { sample: '{"user":{"name":"Anna","email":"anna@example.com","password":"hunter2","age":31}}', keywords: 'obfuscate json hide json strings censor json anonymize json remove keys' }),

    // ================================================================ CSV / TSV
    T('csv-view', 'CSV & TSV', 'CSV / TSV viewer & checker', 'See CSV or TSV as a table, and find rows with missing or extra values.',
      (s, o) => { const { rows, delim } = parseCSV(s, o.delim); if (!rows.length) return ''; const w = rows[0].length; const bad = rows.map((r, i) => [i + 1, r.length]).filter(([, n]) => n !== w); return { table: rows.slice(0, 2000), header: o.header, note: `${rows.length} rows · ${w} columns · separator ${JSON.stringify(delim)} · ${bad.length ? `${bad.length} row(s) have a different number of values: ${bad.slice(0, 20).map(([i, n]) => `row ${i} has ${n}`).join(', ')}` : '✓ every row has the same number of values'}` }; },
      csvIn, { sample: SAMPLE_CSV, keywords: 'csv viewer tsv viewer validate csv test csv validate tsv test tsv find incomplete csv records analyze table' }),
    T('csv-columns', 'CSV & TSV', 'CSV / TSV columns', 'Extract, delete, swap, move, insert, rename or sort columns.',
      (s, o) => { const { rows, delim } = parseCSV(s, o.delim); if (!rows.length) return ''; const idx = spec => spec.split(/[,\s]+/).filter(Boolean).map(x => (/^\d+$/.test(x) ? +x - 1 : rows[0].indexOf(x))).filter(i => i >= 0); let out = rows; const cols = idx(o.cols); switch (o.op) { case 'keep': out = rows.map(r => cols.map(i => r[i] ?? '')); break; case 'delete': out = rows.map(r => r.filter((_, i) => !cols.includes(i))); break; case 'swap': if (cols.length >= 2) out = rows.map(r => { const c = [...r]; [c[cols[0]], c[cols[1]]] = [c[cols[1]], c[cols[0]]]; return c; }); break; case 'insert': out = rows.map((r, j) => { const c = [...r]; c.splice(Math.min(c.length, cols[0] ?? c.length), 0, j === 0 && o.header ? o.value : o.fill); return c; }); break; case 'prepend': out = rows.map((r, j) => [j === 0 && o.header ? o.value : o.fill, ...r]); break; case 'append': out = rows.map((r, j) => [...r, j === 0 && o.header ? o.value : o.fill]); break; case 'replace': out = rows.map((r, j) => r.map((v, i) => (cols.includes(i) && !(j === 0 && o.header) ? o.fill : v))); break; case 'sort': { const i = cols[0] ?? 0; const head = o.header ? [rows[0]] : []; const body = (o.header ? rows.slice(1) : rows).slice().sort((a, b) => { const x = a[i] ?? '', y = b[i] ?? ''; const nx = parseFloat(x), ny = parseFloat(y); const r = !isNaN(nx) && !isNaN(ny) ? nx - ny : EIKit.textHelpers.collator.compare(x, y); return o.desc ? -r : r; }); out = [...head, ...body]; break; } case 'trim': out = rows.map(r => r.map(v => v.trim())); break; case 'truncate': out = rows.map(r => r.map(v => v.slice(0, Math.max(0, +o.value || 10)))); break; } return { text: toCSV(out, o.outDelim === 'same' ? delim : o.outDelim), ext: delim === '\t' ? 'tsv' : 'csv' }; },
      [...csvIn, { key: 'op', label: 'Do', type: 'select', choices: [['keep', 'Keep only these columns (extract)'], ['delete', 'Delete these columns'], ['swap', 'Swap two columns'], ['sort', 'Sort rows by this column'], ['insert', 'Insert a column at'], ['prepend', 'Add a column at the start'], ['append', 'Add a column at the end'], ['replace', 'Replace values in these columns'], ['trim', 'Trim spaces in every value'], ['truncate', 'Cut every value to N characters']], default: 'keep' }, { key: 'cols', label: 'Columns (numbers or header names)', type: 'text', default: '1, 3', show: o => !['prepend', 'append', 'trim', 'truncate'].includes(o.op) }, { key: 'desc', label: 'Descending', type: 'check', default: false, show: o => o.op === 'sort' }, { key: 'value', label: 'Header / N', type: 'text', default: 'new', show: o => ['insert', 'prepend', 'append', 'truncate'].includes(o.op) }, { key: 'fill', label: 'Value', type: 'text', default: '', show: o => ['insert', 'prepend', 'append', 'replace'].includes(o.op) }, { key: 'outDelim', label: 'Write with', type: 'select', choices: [['same', 'Same separator'], [',', 'Comma'], ['\t', 'Tab'], [';', 'Semicolon'], ['|', 'Pipe']], default: 'same' }],
      { sample: SAMPLE_CSV, keywords: 'extract csv columns delete csv columns swap csv columns sort csv insert csv columns prepend append replace trim truncate tsv columns' }),
    T('csv-reshape', 'CSV & TSV', 'Change delimiter, quotes or shape', 'Comma ↔ tab ↔ semicolon, add or remove quotes, transpose rows and columns, fill or drop incomplete rows.',
      (s, o) => { let { rows, delim } = parseCSV(s, o.delim); if (!rows.length) return ''; const w = Math.max(...rows.map(r => r.length)); if (o.transpose) rows = Array.from({ length: w }, (_, i) => rows.map(r => r[i] ?? '')); if (o.fill === 'fill') rows = rows.map(r => [...r, ...Array(Math.max(0, w - r.length)).fill(o.fillWith)]); else if (o.fill === 'drop') rows = rows.filter(r => r.length === w && r.every(v => v !== '')); const out = o.outDelim === 'same' ? delim : o.outDelim; return { text: toCSV(rows, out, o.quotes, o.qchar), ext: out === '\t' ? 'tsv' : 'csv' }; },
      [{ key: 'delim', label: 'Input separator', type: 'select', choices: DELIMS, default: 'auto' }, { key: 'outDelim', label: 'Output separator', type: 'select', choices: [['same', 'Same'], [',', 'Comma'], ['\t', 'Tab (TSV)'], [';', 'Semicolon'], ['|', 'Pipe'], [' ', 'Space']], default: '\t' }, { key: 'quotes', label: 'Quotes', type: 'select', choices: [['needed', 'Only where needed'], ['all', 'Around every value'], ['text', 'Around text, not numbers'], ['none', 'Never (remove quotes)']], default: 'needed' }, { key: 'qchar', label: 'Quote character', type: 'select', choices: [['"', '"'], ["'", "'"]], default: '"' }, { key: 'transpose', label: 'Transpose (rows ↔ columns)', type: 'check', default: false }, { key: 'fill', label: 'Incomplete rows', type: 'select', choices: [['keep', 'Leave as they are'], ['fill', 'Fill the gaps'], ['drop', 'Drop them']], default: 'keep' }, { key: 'fillWith', label: 'Fill with', type: 'text', default: 'N/A', show: o => o.fill === 'fill' }],
      { sample: SAMPLE_CSV, keywords: 'change csv delimiter convert csv to tsv convert tsv to csv remove csv quotes add csv quotes change quotes transpose csv rows to columns columns to rows fill incomplete records delete tsv tabs' }),
    T('csv-convert', 'CSV & TSV', 'Convert CSV / TSV', 'To JSON, XML, YAML, Markdown table, HTML table, SQL inserts, aligned text or Base64.',
      (s, o) => { const { rows } = parseCSV(s, o.delim); if (!rows.length) return ''; switch (o.to) { case 'json': return { text: JSON.stringify(rowsToObjects(rows, o.header), null, 2), ext: 'json' }; case 'xml': return { text: jsonToXml({ rows: { row: rowsToObjects(rows, o.header) } }), ext: 'xml' }; case 'yaml': return { text: toYAML(rowsToObjects(rows, o.header)), ext: 'yaml' }; case 'md': return mdTable(rows); case 'html': return htmlTable(rows); case 'sql': return sqlInserts(rows, o.table); case 'text': { const w = rows[0].map((_, i) => Math.max(...rows.map(r => (r[i] || '').length))); return rows.map(r => r.map((v, i) => (v || '').padEnd(w[i])).join('  ').trimEnd()).join('\n'); } case 'base64': return b64e(s); default: return s; } },
      [...csvIn, { key: 'to', label: 'To', type: 'select', choices: [['json', 'JSON'], ['xml', 'XML'], ['yaml', 'YAML'], ['md', 'Markdown table'], ['html', 'HTML table'], ['sql', 'SQL INSERT statements'], ['text', 'Aligned text columns'], ['base64', 'Base64']], default: 'json' }, { key: 'table', label: 'SQL table name', type: 'text', default: 'my_table', show: o => o.to === 'sql' }],
      { sample: SAMPLE_CSV, keywords: 'convert csv to json csv to xml csv to yaml csv to markdown csv to html table csv to sql csv to text tsv to json tsv to xml tsv to yaml csv to base64 url encode csv' }),
    T('text-to-csv', 'CSV & TSV', 'Text columns to CSV / TSV', 'Space-aligned columns or lines of words into CSV or TSV.',
      (s, o) => { const rows = s.split(/\r?\n/).filter(l => l.trim()).map(l => l.trim().split(o.split === 'multi' ? /\s{2,}|\t/ : /\s+/)); return { text: toCSV(rows, o.to), ext: o.to === '\t' ? 'tsv' : 'csv' }; },
      [{ key: 'split', label: 'Columns are split by', type: 'select', choices: [['multi', 'Two or more spaces, or tabs'], ['single', 'Any space']], default: 'multi' }, { key: 'to', label: 'Make', type: 'select', choices: [[',', 'CSV'], ['\t', 'TSV']], default: ',' }],
      { sample: 'Name         Age   City\nAnna         31    Oslo\nBartholomew  7     San Francisco', keywords: 'convert text to csv convert text to tsv text columns to csv' }),
    T('csv-analyze', 'CSV & TSV', 'Analyze CSV / TSV', 'Per column: filled and empty cells, unique values, numbers, minimum, maximum and average.',
      (s, o) => { const { rows } = parseCSV(s, o.delim); if (!rows.length) return ''; const head = o.header ? rows[0] : rows[0].map((_, i) => `Column ${i + 1}`); const body = o.header ? rows.slice(1) : rows; return { table: [['Column', 'Filled', 'Empty', 'Unique', 'Numbers', 'Min', 'Max', 'Average'], ...head.map((name, i) => { const vals = body.map(r => r[i] ?? ''); const filled = vals.filter(v => v !== ''); const nums = filled.map(Number).filter(Number.isFinite); return [name, String(filled.length), String(vals.length - filled.length), String(new Set(filled).size), String(nums.length), nums.length ? String(Math.min(...nums)) : '', nums.length ? String(Math.max(...nums)) : '', nums.length ? (nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(3) : '']; })], note: `${body.length} data rows` }; },
      csvIn, { sample: SAMPLE_CSV, keywords: 'analyze csv analyze tsv column statistics summary' }),

    // ================================================================ XML & YAML
    T('xml-format', 'XML & YAML', 'XML formatter', 'Pretty-print or minify XML and check that it is well-formed.',
      (s, o) => { try { return { text: prettyXml(s, o.indent === 'tab' ? '\t' : ' '.repeat(+o.indent), o.indent === 'min'), ext: 'xml', note: '✓ Well-formed XML' }; } catch (e) { return { error: e.message }; } },
      [{ key: 'indent', label: 'Layout', type: 'select', choices: [['2', 'Pretty, 2 spaces'], ['4', 'Pretty, 4 spaces'], ['tab', 'Pretty, tabs'], ['min', 'Minified']], default: '2' }],
      { sample: '<?xml version="1.0"?><library><book id="1"><title>Dune</title><author>Frank Herbert</author></book><book id="2"><title>Emma</title></book></library>', keywords: 'xml formatter prettify xml minify xml validate xml beautify' }),
    T('yaml-format', 'XML & YAML', 'YAML ↔ JSON', 'Check YAML, tidy it, or convert between YAML and JSON.',
      (s, o) => { try { if (o.dir === 'y2j') return { text: JSON.stringify(parseYAML(s), null, 2), ext: 'json' }; if (o.dir === 'j2y') return { text: toYAML(JSON.parse(s)), ext: 'yaml' }; return { text: toYAML(parseYAML(s)), ext: 'yaml', note: '✓ YAML read without problems' }; } catch (e) { return { error: e.message }; } },
      [{ key: 'dir', label: 'Do', type: 'select', choices: [['y2j', 'YAML → JSON'], ['j2y', 'JSON → YAML'], ['tidy', 'Check and tidy YAML']], default: 'y2j' }],
      { sample: 'app: EveryInk\nversion: 1.0\noffline: true\ntools:\n  - Remove background\n  - Convert files\nwindow:\n  width: 1280\n  height: 800 # pixels\n', keywords: 'yaml to json json to yaml yaml validator yaml formatter convert csv to yaml yaml to csv yaml to tsv' }),

    // ================================================================ encode
    T('encode', 'Encode & decode', 'Encode / decode text', 'Base64, Base32, URL, HTML entities, JSON strings, Unicode escapes, quoted-printable, data URIs and hex.',
      (s, o) => { const c = CODECS[o.codec]; try { return o.dir === 'enc' ? c[1](s) : c[2](s); } catch (e) { return { error: `Could not ${o.dir === 'enc' ? 'encode' : 'decode'}: ${e.message}` }; } },
      [{ key: 'dir', label: 'Do', type: 'select', choices: [['enc', 'Encode'], ['dec', 'Decode']], default: 'enc' }, { key: 'codec', label: 'Format', type: 'select', choices: Object.entries(CODECS).map(([k, v]) => [k, v[0]]), default: 'base64' }],
      { sample: 'Hello, EveryInk! Ünïcödé ✓ & <tags>', keywords: 'base64 encode decode base32 url encode url decode html encode html decode entities escape unescape json escape unicode escape string literal data uri quoted printable text to base64 base64 to text convert string to base64 url encode json url decode csv' }),
    T('text-numbers', 'Encode & decode', 'Text ↔ binary, hex, octal, decimal', 'Each character (or UTF-8 byte) as binary, hexadecimal, octal or decimal numbers, and back.',
      (s, o) => { try { return o.dir === 'enc' ? textToNums(s, +o.base, o.unit, o.sep.replace('\\n', '\n').replace('\\s', ' '), o.pad, o.prefix) : numsToText(s, +o.base, o.unit); } catch (e) { return { error: e.message }; } },
      [{ key: 'dir', label: 'Do', type: 'select', choices: [['enc', 'Text → numbers'], ['dec', 'Numbers → text']], default: 'enc' }, { key: 'base', label: 'Number base', type: 'select', choices: [['2', 'Binary'], ['16', 'Hexadecimal'], ['8', 'Octal'], ['10', 'Decimal']], default: '2' }, { key: 'unit', label: 'Using', type: 'select', choices: [['utf8', 'UTF-8 bytes'], ['cp', 'Unicode code points'], ['utf16', 'UTF-16 units'], ['ascii', 'ASCII / Latin-1 bytes']], default: 'utf8' }, { key: 'sep', label: 'Separator', type: 'text', default: ' ', show: o => o.dir === 'enc' }, { key: 'pad', label: 'Leading zeros', type: 'check', default: true, show: o => o.dir === 'enc' }, { key: 'prefix', label: 'Prefix (0b, 0x, 0o)', type: 'check', default: false, show: o => o.dir === 'enc' }],
      { sample: 'Hi! 👋', keywords: 'convert text to binary binary to text text to hexadecimal hex to text text to octal octal to text text to decimal decimal to text ascii to binary binary to ascii utf8 to hex hex to utf8 utf8 to binary string to hex convert ascii to decimal decimal to ascii bytes to ascii utf8 to bytes bytes to utf8 utf16 utf32 arbitrary base' }),
    T('hash-text', 'Encode & decode', 'Hash text (MD5, SHA …)', 'MD5, SHA-1, SHA-256, SHA-384, SHA-512, CRC-32, Adler-32 and FNV of any text.',
      async (s, o) => { const t = o.trim ? s.trim() : s; const rows = await hashAll(enc.encode(t)); return { table: [['Algorithm', o.upper ? 'HASH (HEX)' : 'Hash (hex)'], ...rows.map(([a, hx]) => [a, o.upper ? hx.toUpperCase() : hx])] }; },
      [{ key: 'trim', label: 'Ignore spaces at the ends', type: 'check', default: false }, { key: 'upper', label: 'Uppercase', type: 'check', default: false }],
      { sample: 'hello', keywords: 'hash md5 sha1 sha256 sha512 sha384 crc32 checksum adler fnv digest' }),

    // ================================================================ beautify
    T('beautify', 'Beautify & minify', 'Beautify or minify code', 'Tidy or shrink HTML, CSS, JavaScript and SQL.',
      (s, o) => { const ind = o.indent === 'tab' ? '\t' : ' '.repeat(+o.indent); try { const f = { html: [beautifyHTML, minifyHTML], css: [beautifyCSS, minifyCSS], js: [beautifyJS, minifyJS], sql: [formatSQL, x => x.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').trim()] }[o.lang]; const r = o.mode === 'min' ? f[1](s) : f[0](s, ind); return { text: r, ext: o.lang, note: `${new Blob([s]).size.toLocaleString()} → ${new Blob([r]).size.toLocaleString()} bytes` }; } catch (e) { return { error: e.message }; } },
      [{ key: 'lang', label: 'Language', type: 'select', choices: [['html', 'HTML'], ['css', 'CSS'], ['js', 'JavaScript'], ['sql', 'SQL']], default: 'css' }, { key: 'mode', label: 'Do', type: 'select', choices: [['pretty', 'Beautify'], ['min', 'Minify']], default: 'pretty' }, { key: 'indent', label: 'Indent', type: 'select', choices: [['2', '2 spaces'], ['4', '4 spaces'], ['tab', 'Tabs']], default: '2', show: o => o.mode === 'pretty' }],
      { sample: '.card{display:flex;gap:8px;padding:12px 16px}.card:hover{border-color:#000}@media (max-width:600px){.card{display:block}}', keywords: 'css beautifier html beautifier javascript beautifier js formatter minify css minify html minify js sql formatter pretty print code' }),
    T('css-inline', 'Beautify & minify', 'CSS inliner (for emails)', 'Move the rules from <style> blocks into style="" attributes on each element, as email clients need.',
      (s, o) => { const doc = new DOMParser().parseFromString(s, 'text/html'); const styles = [...doc.querySelectorAll('style')]; const sheet = new CSSStyleSheet(); try { sheet.replaceSync(styles.map(x => x.textContent).join('\n')); } catch (e) { return { error: `CSS problem: ${e.message}` }; } const spec = sel => { const a = (sel.match(/#[\w-]+/g) || []).length, b = (sel.match(/\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g) || []).length, c = (sel.match(/(^|[\s>+~])[a-z][\w-]*/gi) || []).length; return a * 100 + b * 10 + c; }; const rules = []; let order = 0; const kept = []; for (const r of sheet.cssRules) { if (r.type !== 1) { kept.push(r.cssText); continue; } for (const sel of r.selectorText.split(',')) { if (/:(hover|focus|active|visited|before|after)/.test(sel)) { kept.push(`${sel}{${r.style.cssText}}`); continue; } rules.push({ sel: sel.trim(), style: r.style, sp: spec(sel), order: order++ }); } } rules.sort((a, b) => a.sp - b.sp || a.order - b.order); for (const r of rules) { let els; try { els = doc.querySelectorAll(r.sel); } catch (e) { continue; } els.forEach(el => { const inline = el.getAttribute('style') || ''; const props = [...r.style].map(p => `${p}: ${r.style.getPropertyValue(p)}${r.style.getPropertyPriority(p) ? ' !important' : ''}`); el.setAttribute('style', [...props, inline].filter(Boolean).join('; ')); }); } if (o.remove) styles.forEach(x => x.remove()); if (o.remove && o.keepOthers && kept.length) { const st = doc.createElement('style'); st.textContent = kept.join('\n'); doc.head.append(st); } return { text: `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`, ext: 'html' }; },
      [{ key: 'remove', label: 'Remove the <style> blocks afterwards', type: 'check', default: true }, { key: 'keepOthers', label: 'Keep media queries and :hover rules', type: 'check', default: true, show: o => o.remove }],
      { sample: '<html><head><style>p{color:#333;margin:0 0 8px} .big{font-size:20px} #title{font-weight:bold} a:hover{color:red}</style></head><body><p id="title" class="big">Hello</p><p>World</p></body></html>', keywords: 'css inliner inline css email html juice premailer' }),
    T('highlight-code', 'Beautify & minify', 'Syntax highlighter', 'Colour code for documents and slides: JavaScript, Python, HTML, CSS, JSON, SQL, C, Java, C#, Bash, Lua.',
      (s, o) => { const body = highlight(s, o.lang, o.colors); const lines2 = body.split('\n'); const html = `<pre style="font-family:Consolas,'Cascadia Mono',monospace;font-size:14px;line-height:1.5;padding:12px;border:1px solid #ccc;border-radius:6px;background:#fff;color:#000;overflow:auto">${o.numbers ? lines2.map((l, i) => `<span style="color:#999;user-select:none">${String(i + 1).padStart(String(lines2.length).length)}  </span>${l}`).join('\n') : body}</pre>`; return { html, text: html, rows: 6 }; },
      [{ key: 'lang', label: 'Language', type: 'select', choices: [['js', 'JavaScript / TypeScript'], ['python', 'Python'], ['html', 'HTML / XML'], ['css', 'CSS'], ['json', 'JSON'], ['sql', 'SQL'], ['c', 'C / C++'], ['java', 'Java'], ['csharp', 'C#'], ['bash', 'Bash'], ['lua', 'Lua']], default: 'js' }, { key: 'colors', label: 'Colours (off = black ink only)', type: 'check', default: true }, { key: 'numbers', label: 'Line numbers', type: 'check', default: true }],
      { sample: '// Say hello\nfunction greet(name = "world") {\n  const n = 42;\n  return `Hello, ${name}!`;\n}', keywords: 'syntax highlighter code highlight html export highlight json pretty colored code' }),

    // ================================================================ regex
    T('regex-test', 'Regular expressions', 'Regular expression tester', 'Try a pattern on text: every match, its groups and position, highlighted, with a replace preview.',
      (s, o) => { let re; try { re = new RegExp(o.re, o.flags.replace(/[^gimsuyd]/g, '') + (o.flags.includes('g') ? '' : 'g')); } catch (e) { return { error: `Pattern problem: ${e.message}` }; } const ms = [...s.matchAll(re)].slice(0, 2000); let last = 0, html = ''; for (const m of ms) { html += esc(s.slice(last, m.index)) + `<mark>${esc(m[0]) || '∅'}</mark>`; last = m.index + m[0].length; } html += esc(s.slice(last)); const groups = Math.max(0, ...ms.map(m => m.length - 1)); const table = [['#', 'Match', 'At', ...Array.from({ length: groups }, (_, i) => `Group ${i + 1}`)], ...ms.map((m, i) => [String(i + 1), m[0], String(m.index), ...Array.from({ length: groups }, (_, g) => m[g + 1] ?? '')])]; const res = { html: `<p class="kit-note">${ms.length} match(es)</p><pre>${html}</pre>`, table }; if (o.repl !== '') res.text = s.replace(re, o.repl); return res; },
      [{ key: 're', label: 'Pattern', type: 'text', default: '(\\w+)@(\\w+)\\.com' }, { key: 'flags', label: 'Flags (g i m s u)', type: 'text', default: 'gi' }, { key: 'repl', label: 'Replace with (optional, $1 for groups)', type: 'text', default: '' }],
      { sample: 'Write to anna@example.com or chen@test.com, not bob@example.org.', keywords: 'regex tester regular expression test regexp match groups highlight regexp matches in text extract regex matches replace' }),
    T('regex-generate', 'Regular expressions', 'Text from a regular expression', 'Make random example strings that match a pattern, like [A-Z]{3}-\\d{4}.',
      (s, o) => { try { return Array.from({ length: Math.min(1000, o.n) }, () => genFromRegex(s.trim() || '[a-z]{5}')).join('\n'); } catch (e) { return { error: e.message }; } },
      [{ key: 'n', label: 'How many', type: 'number', default: 10, min: 1, max: 1000 }],
      { sample: '[A-Z]{3}-\\d{4}-(red|green|blue)', live: false, runLabel: 'Generate', keywords: 'generate text from regex random data from regexp reverse regex sample strings' }),

    // ================================================================ unicode
    T('unicode-inspect', 'Unicode & ASCII', 'Inspect characters', 'Every character with its code point, UTF-8, UTF-16 and UTF-32 values, HTML entity and category.',
      s => { const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' }); const cat = c => (/\p{Lu}/u.test(c) ? 'Uppercase letter' : /\p{Ll}/u.test(c) ? 'Lowercase letter' : /\p{L}/u.test(c) ? 'Letter' : /\p{N}/u.test(c) ? 'Number' : /\p{P}/u.test(c) ? 'Punctuation' : /\p{Extended_Pictographic}/u.test(c) ? 'Emoji' : /\p{S}/u.test(c) ? 'Symbol' : /\p{M}/u.test(c) ? 'Combining mark' : /\s/.test(c) ? 'Space' : /\p{C}/u.test(c) ? 'Control / invisible' : 'Other'); const rows = [...s].slice(0, 3000).map(c => { const cp = c.codePointAt(0); return [c === '\n' ? '↵' : c === ' ' ? '␠' : c, `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`, String(cp), [...enc.encode(c)].map(b => b.toString(16).toUpperCase().padStart(2, '0')).join(' '), c.split('').map(u => u.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')).join(' '), cp.toString(16).toUpperCase().padStart(8, '0'), `&#${cp};`, cat(c)]; }); return { table: [['Char', 'Code point', 'Decimal', 'UTF-8', 'UTF-16', 'UTF-32', 'HTML', 'Kind'], ...rows], note: `${[...s].length} code points · ${[...seg.segment(s)].length} visible characters (graphemes) · ${s.length} UTF-16 units · ${enc.encode(s).length} UTF-8 bytes` }; },
      [], { sample: 'Aé€😀👍🏽', keywords: 'unicode inspector convert unicode to code points utf8 utf16 utf32 count unicode characters graphemes character info' }),
    T('unicode-ops', 'Unicode & ASCII', 'Unicode text tools', 'Normalize (NFC/NFD/NFKC/NFKD), split into graphemes, shift code points, truncate or pad safely without breaking emoji.',
      (s, o) => { const seg = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].map(x => x.segment); switch (o.op) { case 'nfc': case 'nfd': case 'nfkc': case 'nfkd': return s.normalize(o.op.toUpperCase()); case 'graphemes': return seg.join(o.sep.replace('\\n', '\n')); case 'chunks': { const out = []; for (let i = 0; i < seg.length; i += Math.max(1, o.n)) out.push(seg.slice(i, i + Math.max(1, o.n)).join('')); return out.join('\n'); } case 'shift': return [...s].map(c => { const cp = c.codePointAt(0); return /\s/.test(c) ? c : String.fromCodePoint(Math.max(0, Math.min(0x10FFFF, cp + o.n))); }).join(''); case 'truncate': return seg.slice(0, Math.max(0, o.n)).join('') + (seg.length > o.n ? o.ell : ''); case 'padL': return o.ch.repeat(Math.max(0, o.n - seg.length)) + s; case 'padR': return s + o.ch.repeat(Math.max(0, o.n - seg.length)); case 'center': { const g = Math.max(0, o.n - seg.length); return o.ch.repeat(Math.floor(g / 2)) + s + o.ch.repeat(Math.ceil(g / 2)); } case 'reverse': return [...seg].reverse().join(''); case 'rotate': { const k = ((o.n % seg.length) + seg.length) % seg.length || 0; return [...seg.slice(k), ...seg.slice(0, k)].join(''); } case 'sort': return [...seg].sort().join(''); default: return s; } },
      [{ key: 'op', label: 'Do', type: 'select', choices: [['nfc', 'Normalize NFC (composed)'], ['nfd', 'Normalize NFD (decomposed)'], ['nfkc', 'Normalize NFKC (compatibility)'], ['nfkd', 'Normalize NFKD'], ['graphemes', 'Split into characters'], ['chunks', 'Split into chunks of N'], ['shift', 'Shift every code point by N'], ['truncate', 'Cut to N characters'], ['padL', 'Pad on the left to N'], ['padR', 'Pad on the right to N'], ['center', 'Centre in N'], ['reverse', 'Reverse (keeps emoji intact)'], ['rotate', 'Rotate by N'], ['sort', 'Sort characters']], default: 'graphemes' }, { key: 'n', label: 'N', type: 'number', default: 5, show: o => ['chunks', 'shift', 'truncate', 'padL', 'padR', 'center', 'rotate'].includes(o.op) }, { key: 'sep', label: 'Separator', type: 'text', default: ' ', show: o => o.op === 'graphemes' }, { key: 'ch', label: 'Pad with', type: 'text', default: '·', show: o => ['padL', 'padR', 'center'].includes(o.op) }, { key: 'ell', label: 'End with', type: 'text', default: '…', show: o => o.op === 'truncate' }],
      { sample: 'Café 👨‍👩‍👧 naïve 🇳🇴', keywords: 'normalize unicode nfc nfd nfkc nfkd extract unicode graphemes split unicode into characters chunkify unicode increment code points decrement code points truncate unicode left pad unicode right pad center reverse unicode rotate unicode sort graphemes join unicode' }),
    T('unicode-range', 'Unicode & ASCII', 'Unicode range & character lists', 'List characters from a range (like U+2190–U+21FF), all ASCII, or keep only characters inside a range.',
      (s, o) => { const range = String(o.range).match(/[0-9a-f]+/gi) || []; const a = parseInt(range[0] || '41', 16), b = parseInt(range[1] || range[0] || '5A', 16); if (o.mode === 'list') { const out = []; for (let c = Math.min(a, b); c <= Math.min(Math.max(a, b), Math.min(a, b) + 20000); c++) out.push(o.codes ? `U+${c.toString(16).toUpperCase().padStart(4, '0')}  ${String.fromCodePoint(c)}` : String.fromCodePoint(c)); return out.join(o.codes ? '\n' : ''); } if (o.mode === 'ascii') return { table: [['Dec', 'Hex', 'Oct', 'Binary', 'Char', 'HTML'], ...Array.from({ length: 128 }, (_, c) => [String(c), c.toString(16).toUpperCase().padStart(2, '0'), c.toString(8).padStart(3, '0'), c.toString(2).padStart(7, '0'), c < 32 ? ['NUL', 'SOH', 'STX', 'ETX', 'EOT', 'ENQ', 'ACK', 'BEL', 'BS', 'TAB', 'LF', 'VT', 'FF', 'CR', 'SO', 'SI', 'DLE', 'DC1', 'DC2', 'DC3', 'DC4', 'NAK', 'SYN', 'ETB', 'CAN', 'EM', 'SUB', 'ESC', 'FS', 'GS', 'RS', 'US'][c] : c === 32 ? 'Space' : c === 127 ? 'DEL' : String.fromCharCode(c), `&#${c};`])] }; const lo = Math.min(a, b), hi = Math.max(a, b); return [...s].filter(c => { const cp = c.codePointAt(0); return o.mode === 'keep' ? cp >= lo && cp <= hi : cp < lo || cp > hi; }).join(''); },
      [{ key: 'mode', label: 'Do', type: 'select', choices: [['list', 'List all characters in the range'], ['ascii', 'Show the ASCII table'], ['keep', 'Keep only characters in the range'], ['drop', 'Remove characters in the range']], default: 'list' }, { key: 'range', label: 'Range (hex)', type: 'text', default: '2190-21FF', show: o => o.mode !== 'ascii' }, { key: 'codes', label: 'Show codes', type: 'check', default: false, show: o => o.mode === 'list' }],
      { sample: 'Text with → arrows ← and ↑ more', keywords: 'generate unicode range extract unicode range ascii table draw ascii table generate ascii characters arrows symbols list' }),
    T('validate-encoding', 'Unicode & ASCII', 'Check ASCII / UTF-8 / hex bytes', 'Is this text pure ASCII? Are these bytes valid UTF-8? Find the bad ones.',
      (s, o) => { if (o.what === 'ascii') { const bad = [...s].map((c, i) => [c, i]).filter(([c]) => c.codePointAt(0) > 127); return { html: bad.length ? `<p>✗ <strong>${bad.length}</strong> character(s) are not ASCII: ${bad.slice(0, 50).map(([c, i]) => `<mark>${esc(c)}</mark> at ${i}`).join(', ')}</p>` : '<p>✓ Pure ASCII.</p>' }; } const bytes = (s.replace(/[^0-9a-f]/gi, '').match(/../g) || []).map(x => parseInt(x, 16)); try { const t = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes)); return { html: `<p>✓ Valid UTF-8 (${bytes.length} bytes, ${[...t].length} characters).</p>`, text: t }; } catch (e) { return { html: `<p>✗ Not valid UTF-8. Decoded with replacement marks:</p><pre>${esc(new TextDecoder().decode(new Uint8Array(bytes)))}</pre>` }; } },
      [{ key: 'what', label: 'Check', type: 'select', choices: [['ascii', 'Text is ASCII only'], ['utf8', 'Hex bytes are valid UTF-8']], default: 'ascii' }],
      { sample: 'Plain text with a café', keywords: 'validate ascii validate utf8 check encoding bad bytes' }),
  ]);

  // ================================================================== diff tool (two inputs)
  add('code', [{
    id: 'diff', group: 'Compare', name: 'Compare texts or files (diff)', type: 'custom',
    desc: 'See what changed between two texts or files, line by line or word by word, side by side or inline.',
    keywords: 'diff compare files compare text difference changes side by side merge',
    mount(root) {
      const a = h('textarea', { class: 'kit-io', rows: 12, spellcheck: 'false', placeholder: 'Original text (or open a file)' });
      const b = h('textarea', { class: 'kit-io', rows: 12, spellcheck: 'false', placeholder: 'Changed text (or open a file)' });
      a.value = 'The quick brown fox\njumps over the lazy dog.\nThe end.'; b.value = 'The quick red fox\njumps over the lazy dog!\nA new line.\nThe end.';
      const out = h('div', { class: 'kit-out' });
      const form = optionsForm([{ key: 'by', label: 'Compare', type: 'select', choices: [['line', 'Line by line'], ['word', 'Word by word'], ['char', 'Letter by letter']], default: 'line' }, { key: 'view', label: 'Show', type: 'select', choices: [['inline', 'Inline'], ['side', 'Side by side'], ['unified', 'Unified diff text']], default: 'inline' }, { key: 'ws', label: 'Ignore spaces', type: 'check', default: false }, { key: 'ci', label: 'Ignore upper/lower case', type: 'check', default: false }], () => run());
      const fileBtn = ta => btn('fa-folder-open', 'Open file', async () => { const fs = await pickFiles(); if (fs[0]) { ta.value = await readText(fs[0]); run(); } });
      root.append(form.el, h('div', { class: 'kit-io-grid' }, h('div', { class: 'kit-col' }, h('p', { class: 'kit-col-title', text: 'Original' }), a, h('div', { class: 'kit-in-actions' }, fileBtn(a))), h('div', { class: 'kit-col' }, h('p', { class: 'kit-col-title', text: 'Changed' }), b, h('div', { class: 'kit-in-actions' }, fileBtn(b), btn('fa-right-left', 'Swap', () => { [a.value, b.value] = [b.value, a.value]; run(); })))), out);
      const runSoon = debounce(run, 250); a.addEventListener('input', runSoon); b.addEventListener('input', runSoon);
      function run() {
        const o = form.get(); const norm = x => { let t = x; if (o.ws) t = t.replace(/\s+/g, ' ').trim(); if (o.ci) t = t.toLowerCase(); return t; };
        const split = x => (o.by === 'line' ? x.split(/\r?\n/) : o.by === 'word' ? x.split(/(\s+)/) : [...x]);
        const A = split(a.value), B = split(b.value);
        let ops; try { const nA = A.map(norm), nB = B.map(norm); const raw = diff(nA, nB); let ia = 0, ib = 0; ops = raw.map(([t]) => (t === '=' ? ['=', A[ia++], B[ib++]] : t === '-' ? ['-', A[ia++]] : ['+', B[ib++]])); } catch (e) { out.textContent = ''; out.append(h('p', { class: 'kit-error', text: e.message })); return; }
        const added = ops.filter(x => x[0] === '+').length, removed = ops.filter(x => x[0] === '-').length;
        const summary = `<p class="kit-note">${added} added · ${removed} removed · ${ops.filter(x => x[0] === '=').length} unchanged ${o.by === 'line' ? 'lines' : o.by === 'word' ? 'pieces' : 'letters'}${added + removed === 0 ? ' · ✓ identical' : ''}</p>`;
        const joiner = o.by === 'line' ? '\n' : '';
        if (o.view === 'unified') { renderOutput(out, { text: ops.map(([t, x, y]) => `${t === '=' ? ' ' : t}${t === '=' ? x : x}`).join(o.by === 'line' ? '\n' : '\n'), ext: 'diff' }, { id: 'diff' }); out.insertAdjacentHTML('afterbegin', summary); return; }
        if (o.view === 'side' && o.by === 'line') {
          const rows = []; for (const [t, x, y] of ops) rows.push(t === '=' ? [esc(x), esc(y), ''] : t === '-' ? [`<del>${esc(x)}</del>`, '', '-'] : ['', `<ins>${esc(x)}</ins>`, '+']);
          out.innerHTML = `${summary}<div class="kit-table-wrap"><table class="kit-table" style="font-family:Consolas,monospace"><tr><th>Original</th><th>Changed</th></tr>${rows.map(r => `<tr><td>${r[0] || '&nbsp;'}</td><td>${r[1] || '&nbsp;'}</td></tr>`).join('')}</table></div>`; return;
        }
        out.innerHTML = `${summary}<div class="kit-out-html"><pre>${ops.map(([t, x]) => (t === '=' ? esc(x) : t === '-' ? `<del>${esc(x)}</del>` : `<ins>${esc(x)}</ins>`)).join(joiner)}</pre></div>`;
      }
      run();
    },
  }]);

  // ================================================================== helpers for tables and generators
  function mdTable(rows) { const w = rows[0].map((_, i) => Math.max(3, ...rows.map(r => String(r[i] ?? '').length))); const line = r => `| ${w.map((ww, i) => String(r[i] ?? '').replace(/\|/g, '\\|').padEnd(ww)).join(' | ')} |`; return { text: [line(rows[0]), `| ${w.map(ww => '-'.repeat(ww)).join(' | ')} |`, ...rows.slice(1).map(line)].join('\n'), ext: 'md' }; }
  function htmlTable(rows) { const e2 = x => esc(x ?? ''); const html = `<table>\n  <thead>\n    <tr>${rows[0].map(c => `<th>${e2(c)}</th>`).join('')}</tr>\n  </thead>\n  <tbody>\n${rows.slice(1).map(r => `    <tr>${r.map(c => `<td>${e2(c)}</td>`).join('')}</tr>`).join('\n')}\n  </tbody>\n</table>`; return { text: html, ext: 'html', html: `<div class="kit-table-wrap">${html.replace('<table>', '<table class="kit-table">')}</div>` }; }
  function sqlInserts(rows, table) { const cols = rows[0].map(c => `"${String(c).replace(/"/g, '""')}"`).join(', '); const v = x => (x === '' || x == null ? 'NULL' : /^-?\d+(\.\d+)?$/.test(x) ? x : `'${String(x).replace(/'/g, "''")}'`); return { text: rows.slice(1).map(r => `INSERT INTO ${table} (${cols}) VALUES (${rows[0].map((_, i) => v(r[i])).join(', ')});`).join('\n'), ext: 'sql' }; }
  function sortKeys(v) { if (Array.isArray(v)) return v.map(sortKeys); if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map(k => [k, sortKeys(v[k])])); return v; }
  function bsonHex(v) {
    const bytes = []; const u8 = n => bytes.push(n & 255); const i32 = n => { for (let i = 0; i < 4; i++) u8(n >> (8 * i)); }; const cstr = s => { for (const b of enc.encode(s)) u8(b); u8(0); };
    const doc = (o) => { const start = bytes.length; i32(0); for (const [k, x] of Object.entries(o)) elem(k, x); u8(0); const len = bytes.length - start; for (let i = 0; i < 4; i++) bytes[start + i] = (len >> (8 * i)) & 255; };
    const elem = (k, x) => { if (x === null) { u8(0x0A); cstr(k); } else if (typeof x === 'boolean') { u8(0x08); cstr(k); u8(x ? 1 : 0); } else if (typeof x === 'number' && Number.isInteger(x) && Math.abs(x) < 2 ** 31) { u8(0x10); cstr(k); i32(x); } else if (typeof x === 'number') { u8(0x01); cstr(k); const b = new Uint8Array(new Float64Array([x]).buffer); b.forEach(u8); } else if (typeof x === 'string') { u8(0x02); cstr(k); const e = enc.encode(x); i32(e.length + 1); e.forEach(u8); u8(0); } else if (Array.isArray(x)) { u8(0x04); cstr(k); doc(Object.fromEntries(x.map((y, i) => [String(i), y]))); } else { u8(0x03); cstr(k); doc(x); } };
    doc(Array.isArray(v) ? Object.fromEntries(v.map((y, i) => [String(i), y])) : v);
    return { text: bytes.map(b => b.toString(16).padStart(2, '0')).join(' '), note: `${bytes.length} bytes of BSON` };
  }
  function genFromRegex(src) {
    let i = 0; const R = n => Math.floor(Math.random() * n);
    const CL = { d: '0123456789', w: 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_', s: ' ', D: 'abcXYZ!?', W: '!@#-+ ', S: 'abcXYZ' };
    const parseAlt = () => { const alts = [[]]; while (i < src.length && src[i] !== ')') { if (src[i] === '|') { i++; alts.push([]); continue; } alts[alts.length - 1].push(parseQuant()); } return { alt: alts }; };
    const parseAtom = () => {
      const c = src[i++];
      if (c === '(') { if (src[i] === '?' && src[i + 1] === ':') i += 2; const g = parseAlt(); i++; return g; }
      if (c === '[') { let neg = false; if (src[i] === '^') { neg = true; i++; } let set = ''; while (i < src.length && src[i] !== ']') { let a = src[i++]; if (a === '\\') { const e = src[i++]; set += CL[e] || e; continue; } if (src[i] === '-' && src[i + 1] !== ']') { const b = src[i + 1]; i += 2; for (let k = a.charCodeAt(0); k <= b.charCodeAt(0); k++) set += String.fromCharCode(k); } else set += a; } i++; if (neg) { let all = ''; for (let k = 32; k < 127; k++) if (!set.includes(String.fromCharCode(k))) all += String.fromCharCode(k); set = all; } return { set }; }
      if (c === '\\') { const e = src[i++]; return CL[e] ? { set: CL[e] } : { lit: e === 'n' ? '\n' : e === 't' ? '\t' : e }; }
      if (c === '.') return { set: 'abcdefghijklmnopqrstuvwxyz0123456789' };
      if (c === '^' || c === '$') return { lit: '' };
      return { lit: c };
    };
    const parseQuant = () => {
      const atom = parseAtom(); let min = 1, max = 1;
      const q = src[i];
      if (q === '*') { min = 0; max = 6; i++; } else if (q === '+') { min = 1; max = 6; i++; } else if (q === '?') { min = 0; max = 1; i++; }
      else if (q === '{') { const m = /^\{(\d*)(,?)(\d*)\}/.exec(src.slice(i)); if (m) { min = m[1] ? +m[1] : 0; max = m[2] ? (m[3] ? +m[3] : min + 5) : min; i += m[0].length; } }
      if (src[i] === '?') i++;
      return { atom, min, max };
    };
    const gen = node => {
      if (node.alt) { const a = node.alt[R(node.alt.length)]; return a.map(gen).join(''); }
      if (node.atom) { const n = node.min + R(node.max - node.min + 1); let s = ''; for (let k = 0; k < n; k++) s += gen(node.atom); return s; }
      if (node.set != null) return node.set ? node.set[R(node.set.length)] : '';
      return node.lit;
    };
    const tree = parseAlt(); if (i < src.length) throw new Error('Unbalanced ) in the pattern');
    return gen(tree);
  }
  EIKit.codeHelpers = { parseCSV, toCSV, toYAML, parseYAML, xmlToJson, jsonToXml, flatten, b64e, b64d, genFromRegex, highlight, diff };
})();
