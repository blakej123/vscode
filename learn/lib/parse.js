// Turns a lesson file (Markdown plus a few special blocks) into data the page can draw.
// Special blocks start with ~~~kind and end with ~~~ on a line of their own.

export function parseLesson(text) {
  const lines = text.replace(/\r/g, '').split('\n');
  const meta = {};
  let i = 0;
  if (lines[0] === '---') {
    for (i = 1; lines[i] !== '---'; i++) {
      const at = lines[i].indexOf(':');
      meta[lines[i].slice(0, at).trim()] = lines[i].slice(at + 1).trim();
    }
    i++;
  }
  const blocks = [];
  let prose = [];
  const flush = () => {
    const t = prose.join('\n').trim();
    if (t) blocks.push({ kind: 'text', text: t });
    prose = [];
  };
  for (; i < lines.length; i++) {
    const open = /^~~~(\w+)\s*(.*)$/.exec(lines[i]);
    if (!open) { prose.push(lines[i]); continue; }
    flush();
    const body = [];
    for (i++; i < lines.length && lines[i] !== '~~~'; i++) body.push(lines[i]);
    if (i >= lines.length) throw new Error(`Block "${open[1]} ${open[2]}" is never closed`);
    const read = READ[open[1]];
    if (!read) throw new Error(`Unknown block "${open[1]}"`);
    blocks.push({ kind: open[1], ...read(body, open[2].trim()) });
  }
  flush();
  return { meta, blocks };
}

const READ = {
  // ~~~exercise id [html]     then parts split by lines like "--- starter"
  exercise(body, arg) {
    const [id, mode = 'js'] = arg.split(/\s+/);
    const parts = { task: [] };
    let now = 'task';
    for (const l of body) {
      const p = /^--- (\w+)$/.exec(l);
      if (p) { now = p[1]; parts[now] = []; } else parts[now].push(l);
    }
    const get = k => (parts[k] || []).join('\n').replace(/^\n+|\s+$/g, '');
    const tests = get('tests').split('\n').filter(Boolean).map(l => {
      const at = l.indexOf(' ==> ');
      if (at < 0) throw new Error(`Test without ==> in ${id}: ${l}`);
      const right = l.slice(at + 5), note = right.indexOf(' ## ');
      return { run: l.slice(0, at), want: note < 0 ? right : right.slice(0, note), note: note < 0 ? '' : right.slice(note + 4) };
    });
    return { id, mode, task: get('task'), starter: get('starter'), tests, hints: get('hints').split(/\n\n+/).filter(Boolean), solution: get('solution'), after: get('after') };
  },
  // ~~~xray path:line     code lines, each optionally followed by "^ note" lines
  xray(body, arg) {
    const m = /^(\S+?):(\d+)(?:\s+(.*))?$/.exec(arg);
    const rows = [];
    for (const l of body) {
      if (l.startsWith('^ ')) { const r = rows[rows.length - 1]; r.note = r.note ? r.note + ' ' + l.slice(2) : l.slice(2); } else rows.push({ code: l, note: '' });
    }
    return { file: m ? m[1] : '', line: m ? +m[2] : 0, title: m ? m[3] || '' : arg, rows };
  },
  // ~~~quiz     "? question", "- wrong", "+ right", "! why"
  quiz(body) {
    const items = [];
    for (const l of body) {
      const rest = l.slice(2);
      if (l.startsWith('? ')) items.push({ q: rest, options: [], answer: -1, why: '' });
      else if (!l.trim()) continue;
      else {
        const it = items[items.length - 1];
        if (l.startsWith('- ')) it.options.push(rest);
        else if (l.startsWith('+ ')) { it.answer = it.options.length; it.options.push(rest); }
        else if (l.startsWith('! ')) it.why = rest;
        else throw new Error('Odd quiz line: ' + l);
      }
    }
    return { items };
  },
  // ~~~predict     code, then "= answer" and "! why"
  predict(body) {
    const code = [], out = { answer: '', why: '' };
    for (const l of body) {
      if (l.startsWith('= ')) out.answer = l.slice(2);
      else if (l.startsWith('! ')) out.why = l.slice(2);
      else code.push(l);
    }
    return { code: code.join('\n').trim(), ...out };
  },
  todo: (body, arg) => ({ id: arg, text: body.join('\n').trim() }),   // something to do in the real world
  ask: (body, arg) => ({ label: arg, text: body.join('\n').trim() }),   // a prompt to copy into Claude
  note: (body, arg) => ({ label: arg, text: body.join('\n').trim() }),
  sim: (body, arg) => ({ mission: arg }),                             // the Git simulator
};

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Small, safe Markdown: everything is escaped first, then a few marks are turned into tags.
export function inline(s) {
  const kept = [];
  const keep = html => '\u0001' + (kept.push(html) - 1) + '\u0002';
  let t = String(s).replace(/`([^`]+)`/g, (_, c) => keep(`<code>${esc(c)}</code>`));
  t = esc(t)
    .replace(/\[([^\]]+)\]\(((?:https?:\/\/|#|\.\/|\.\.\/)[^)\s]+)\)/g, (_, a, u) => `<a href="${u}"${u.startsWith('http') ? ' target="_blank" rel="noopener"' : ''}>${a}</a>`)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  return t.replace(/\u0001(\d+)\u0002/g, (_, i) => kept[i]);
}

export function markdown(text) {
  const lines = text.split('\n'), out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim()) continue;
    if (l.startsWith('```')) {
      const code = [];
      for (i++; i < lines.length && !lines[i].startsWith('```'); i++) code.push(lines[i]);
      out.push(`<pre class="code"><code>${esc(code.join('\n'))}</code></pre>`);
    } else if (/^#{2,3} /.test(l)) {
      const n = l.indexOf(' ');
      out.push(`<h${n}>${inline(l.slice(n + 1))}</h${n}>`);
    } else if (/^\|/.test(l)) {
      const rows = [];
      for (; i < lines.length && lines[i].startsWith('|'); i++) rows.push(lines[i].slice(1, -1).split(/(?<!\\)\|/).map(c => c.trim().replaceAll('\\|', '|')));
      i--;
      const [head, , ...rest] = rows;
      out.push(`<div class="tw"><table><thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rest.map(r => `<tr>${r.map((c, k) => `<td data-l="${esc(head[k])}">${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
    } else if (/^(- |\d+\. )/.test(l)) {
      const ol = /^\d/.test(l), items = [];
      for (; i < lines.length && /^(- |\d+\. |  \S)/.test(lines[i]); i++) {
        if (/^  \S/.test(lines[i])) items[items.length - 1] += ' ' + lines[i].trim();
        else items.push(lines[i].replace(/^(- |\d+\. )/, ''));
      }
      i--;
      out.push(`<${ol ? 'ol' : 'ul'}>${items.map(x => `<li>${inline(x)}</li>`).join('')}</${ol ? 'ol' : 'ul'}>`);
    } else {
      const p = [l];
      while (i + 1 < lines.length && lines[i + 1].trim() && !/^(```|#{2,3} |- |\d+\. |\|)/.test(lines[i + 1])) p.push(lines[++i]);
      out.push(`<p>${inline(p.join(' '))}</p>`);
    }
  }
  return out.join('\n');
}
