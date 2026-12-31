// EduSpark: formatted paste + math symbols. App (index.html) aur admin panel dono yahi use karte hain.
(function (root) {
  'use strict';
  const SYM = { times:'×', cdot:'·', div:'÷', pm:'±', mp:'∓', leq:'≤', le:'≤', geq:'≥', ge:'≥', neq:'≠', ne:'≠', approx:'≈', equiv:'≡', propto:'∝', infty:'∞', sim:'∼', cong:'≅',
    rightarrow:'→', to:'→', leftarrow:'←', leftrightarrow:'↔', Rightarrow:'⇒', Leftarrow:'⇐', Leftrightarrow:'⇔', implies:'⇒', iff:'⇔', rightleftharpoons:'⇌', uparrow:'↑', downarrow:'↓',
    alpha:'α', beta:'β', gamma:'γ', delta:'δ', epsilon:'ε', varepsilon:'ε', zeta:'ζ', eta:'η', theta:'θ', iota:'ι', kappa:'κ', lambda:'λ', mu:'μ', nu:'ν', xi:'ξ', pi:'π', rho:'ρ', sigma:'σ', tau:'τ', phi:'φ', varphi:'φ', chi:'χ', psi:'ψ', omega:'ω',
    Gamma:'Γ', Delta:'Δ', Theta:'Θ', Lambda:'Λ', Xi:'Ξ', Pi:'Π', Sigma:'Σ', Phi:'Φ', Psi:'Ψ', Omega:'Ω',
    sum:'∑', prod:'∏', int:'∫', oint:'∮', partial:'∂', nabla:'∇', angle:'∠', triangle:'△', perp:'⊥', parallel:'∥', degree:'°', circ:'∘', therefore:'∴', because:'∵',
    in:'∈', notin:'∉', subset:'⊂', subseteq:'⊆', supset:'⊃', cup:'∪', cap:'∩', emptyset:'∅', forall:'∀', exists:'∃', neg:'¬', land:'∧', lor:'∨', ldots:'…', cdots:'⋯', dots:'…', prime:'′',
    sin:'sin', cos:'cos', tan:'tan', cot:'cot', sec:'sec', csc:'csc', log:'log', ln:'ln', lim:'lim', max:'max', min:'min', quad:' ', qquad:' ' };
  const SUP = { '0':'⁰','1':'¹','2':'²','3':'³','4':'⁴','5':'⁵','6':'⁶','7':'⁷','8':'⁸','9':'⁹','+':'⁺','-':'⁻','n':'ⁿ','i':'ⁱ','(':'⁽',')':'⁾' };
  const SUB = { '0':'₀','1':'₁','2':'₂','3':'₃','4':'₄','5':'₅','6':'₆','7':'₇','8':'₈','9':'₉','+':'₊','-':'₋','(':'₍',')':'₎' };

  // LaTeX -> padhne layak Unicode. Trim nahi karta (text nodes ke beech ke space bache rahen).
  function math(value) {
    let s = String(value == null ? '' : value);
    s = s.replace(/\$\$?([^$\n]+?)\$\$?/g, (all, body) => /[\\^_=+]/.test(body) ? body : all);   // "$5 aur $10" jaisa paisa waisa hi rahe
    s = s.replace(/\\\(|\\\)|\\\[|\\\]/g, '');
    s = s.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\{([^{}]*)\}/g, '$1');
    s = s.replace(/\\(?:left|right)(?![A-Za-z])/g, '');
    s = s.replace(/\^\{?\\circ\}?/g, '°');
    s = s.replace(/\\xrightarrow(?:\[([^\]]*)\])?\{([^{}]*)\}/g, (_, below, above) => ' —(' + [above, below].filter(Boolean).join('; ') + ')→ ');
    const group = v => /^[\p{L}\p{M}\p{N}.]+$/u.test(v) ? v : '(' + v + ')';
    for (let i = 0; i < 4; i++) {   // andar se bahar: \frac{\sqrt{2}}{2}
      s = s.replace(/\\sqrt(?:\[([^\]]*)\])?\{([^{}]*)\}/g, (_, n, v) => (n === '3' ? '∛' : n === '4' ? '∜' : (n || '') + '√') + group(v))
           .replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, (_, a, b) => group(a) + '/' + group(b));
    }
    s = s.replace(/\\([A-Za-z]+)/g, (all, name) => Object.prototype.hasOwnProperty.call(SYM, name) ? SYM[name] : all);
    const map = (table, v, mark) => Array.from(v).every(c => table[c]) ? Array.from(v).map(c => table[c]).join('') : mark + '(' + v + ')';
    s = s.replace(/_(?:\{([0-9+\-()]+)\}|([0-9]+))/g, (_, a, b) => map(SUB, a || b, '_'));
    s = s.replace(/\^(?:\{([^{}]+)\}|([0-9]+|[+\-]|n(?![A-Za-z])))/g, (_, a, b) => map(SUP, a || b, '^'));
    return s.replace(/\\[,;:!]/g, ' ');
  }

  const escText = t => String(t).replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c]));
  const inline = t => escText(t).replace(/\*\*(.+?)\*\*|__(.+?)__/g, (_, a, b) => '<strong>' + (a || b) + '</strong>').replace(/`([^`]+)`/g, '<code>$1</code>');

  // Plain text / markdown -> HTML (heading, bold, list, table, paragraph)
  function fromText(value) {
    const lines = math(String(value == null ? '' : value).replace(/\r\n?/g, '\n')).split('\n');
    let out = '', list = '', table = [];
    const closeList = () => { if (list) { out += '</' + list + '>'; list = ''; } };
    const closeTable = () => {
      if (!table.length) return;
      const rows = table.filter(r => !/^\|?[\s:|-]+\|?$/.test(r)).map(r => r.replace(/^\||\|$/g, '').split('|'));
      out += '<table>' + rows.map((r, i) => '<tr>' + r.map(c => { const tag = i ? 'td' : 'th'; return '<' + tag + '>' + inline(c.trim()) + '</' + tag + '>'; }).join('') + '</tr>').join('') + '</table>';
      table = [];
    };
    lines.forEach(line => {
      const s = line.trim();
      if (/^\|.*\|$/.test(s)) { closeList(); table.push(s); return; }
      closeTable();
      if (!s) return;   // khaali line par list band nahi (warna 1,1,1 number aata hai)
      const h = s.match(/^(#{1,6})\s+(.+)$/), bullet = s.match(/^[-*•]\s+(.+)$/), num = s.match(/^(\d+)[.)]\s+(.+)$/);
      if (h) { closeList(); const tag = h[1].length < 3 ? 'h2' : 'h3'; out += '<' + tag + '>' + inline(h[2].replace(/\*\*/g, '')) + '</' + tag + '>'; return; }
      if (bullet || num) {
        const type = bullet ? 'ul' : 'ol';
        if (list !== type) { closeList(); list = type; out += '<' + type + (num && num[1] !== '1' ? ' start="' + num[1] + '"' : '') + '>'; }
        out += '<li>' + inline(bullet ? bullet[1] : num[2]) + '</li>'; return;
      }
      closeList(); out += '<p>' + inline(s) + '</p>';
    });
    closeList(); closeTable();
    return out;
  }

  const ALLOWED = new Set(['P','BR','H2','H3','STRONG','B','EM','I','U','UL','OL','LI','SPAN','DIV','FONT','SUB','SUP','CODE','PRE','TABLE','THEAD','TBODY','TR','TH','TD','BLOCKQUOTE']);
  const DROP = new Set(['SCRIPT','STYLE','IFRAME','OBJECT','EMBED','TEMPLATE','NOSCRIPT','TITLE','SVG','BUTTON']);
  const FONTS = /^(Arial|Georgia|Times New Roman|Verdana|Poppins|Noto Sans Devanagari)$/;
  const parse = html => new DOMParser().parseFromString(String(html || ''), 'text/html');

  // Allow-list sanitizer. Pehle bachche saaf, phir unwrap (warna andar ka <img onerror> bach jaata tha).
  function clean(node) {
    Array.from(node.childNodes).forEach(n => {
      if (n.nodeType === 3) return;
      if (n.nodeType !== 1 || DROP.has(n.tagName.toUpperCase())) { n.remove(); return; }
      clean(n);
      if (!ALLOWED.has(n.tagName)) { n.replaceWith(...Array.from(n.childNodes)); return; }
      const st = n.style, font = st.fontFamily, size = st.fontSize;
      Array.from(n.attributes).forEach(a => {
        const keep = (n.tagName === 'FONT' && (a.name === 'face' || a.name === 'size'))
          || ((a.name === 'colspan' || a.name === 'rowspan' || (a.name === 'start' && n.tagName === 'OL')) && /^\d{1,3}$/.test(a.value));
        if (!keep) n.removeAttribute(a.name);
      });
      if (FONTS.test(String(font || '').replace(/['"]/g, ''))) n.style.fontFamily = font;
      if (/^(12|14|16|18|20|24|28|32)px$/.test(size)) n.style.fontSize = size;
    });
  }
  function sanitize(html) { const doc = parse(html); clean(doc.body); return doc.body.innerHTML; }

  function eachText(doc, fn) {
    const walker = doc.createTreeWalker(doc.body, 4), list = [];
    while (walker.nextNode()) if (!walker.currentNode.parentElement.closest('code,pre')) list.push(walker.currentNode);
    list.forEach(fn);
  }

  // Clipboard -> saaf HTML. Google Docs / Word / ChatGPT ke bold, heading, list bache rehte hain; unke rang/font nahi.
  function fromClipboard(html, text) {
    if (html) {
      const doc = parse(html), body = doc.body;
      body.querySelectorAll('.katex-display,.katex,math,mjx-container').forEach(el => {
        if (!body.contains(el)) return;
        const tex = el.querySelector('annotation[encoding="application/x-tex"]');
        if (tex) el.replaceWith(doc.createTextNode(math(tex.textContent)));
      });
      const wrap = (el, tag) => { const w = doc.createElement(tag); while (el.firstChild) w.appendChild(el.firstChild); el.appendChild(w); };
      body.querySelectorAll('[style]').forEach(el => {
        if (/^(bold|[6-9]00)$/.test(el.style.fontWeight) && !/^(B|STRONG|H\d)$/.test(el.tagName)) wrap(el, 'strong');
        if (el.style.fontStyle === 'italic') wrap(el, 'em');
      });
      body.querySelectorAll('b').forEach(el => { if (/^(normal|400)$/.test(el.style.fontWeight)) el.replaceWith(...Array.from(el.childNodes)); });
      body.querySelectorAll('h1,h4,h5,h6').forEach(el => { const h = doc.createElement(el.tagName === 'H1' ? 'h2' : 'h3'); while (el.firstChild) h.appendChild(el.firstChild); el.replaceWith(h); });
      body.querySelectorAll('[style]').forEach(el => el.removeAttribute('style'));
      body.querySelectorAll('font').forEach(el => el.replaceWith(...Array.from(el.childNodes)));
      clean(body);
      if (body.querySelector('h2,h3,strong,b,em,i,ul,ol,table,p,sub,sup')) { eachText(doc, n => { n.nodeValue = math(n.nodeValue); }); return body.innerHTML; }
      if (!text) return body.innerHTML;
    }
    return fromText(text);
  }

  // Publish se pehle: haath se likha **bold**, # heading, LaTeX bhi sahi format me
  function tidy(editor) {
    const doc = parse(sanitize(editor.innerHTML));
    if (!doc.body.querySelector('h2,h3,strong,b,em,i,u,ul,ol,table,font,span,sub,sup,code,pre,blockquote')) return fromText(editor.innerText);
    eachText(doc, n => { n.nodeValue = math(n.nodeValue).replace(/\*\*(.+?)\*\*/g, '$1'); });
    return doc.body.innerHTML;
  }

  root.ESRich = { math, fromText, fromClipboard, sanitize, tidy };
})(typeof window !== 'undefined' ? window : globalThis);
