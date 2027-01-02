// Sound change engine for RICO's Westeros conlangs.
// Words are written with boundaries: "-" between compound members, "+" before a
// derivational suffix (-osa, -rika), "=" before an inflectional ending.
(function (root) {
  const MAC = '\u0304';
  const PRE = { '\u0101':'a','\u0113':'e','\u012b':'i','\u014d':'o','\u016b':'u','\u0233':'y' };
  const LONG = { a:'\u0101', e:'\u0113', i:'\u012b', o:'\u014d', u:'\u016b', y:'\u0233', '\u00f8':'\u00f8\u0304' };
  const VOWELS = new Set(['i','y','u','e','\u00f8','o','a','\u025b','\u0254','\u00e6','\u00f2','\u0251']);
  const FRONT = new Set(['i','e','y','\u00f8','\u025b','\u00e6']);
  const BOUND = new Set(['-','+','=']);
  const DIPH = ['ei','au','\u00f8y'];
  const TIL = '\u0303';
  const PRENAS = { '\u00e3':'a','\u1ebd':'e','\u0129':'i','\u00f5':'o','\u0169':'u','\u1ef9':'y' };

  // ---------- tokens ----------
  function tokenize(word, opts = {}) {
    const out = [];
    const s = [...word.normalize('NFC')];
    for (let i = 0; i < s.length; i++) {
      let c = s[i];
      if (BOUND.has(c)) { out.push({ b: c }); continue; }
      if (c === 'k' && s[i + 1] === 'h') { out.push({ c: 'x' }); i++; continue; }
      if (c === 'k' && s[i + 1] === '\u02b7') { out.push({ c: 'k\u02b7' }); i++; continue; }
      // Central Norteric: a slender (palatalised) consonant is one sound, written with \u02b2 (n\u02b2)
      if (s[i + 1] === '\u02b2' && !VOWELS.has(c) && !PRE[c] && !PRENAS[c]) { out.push({ c: c + '\u02b2' }); i++; continue; }
      // Crannogish: a voiceless sonorant is one sound, written with a ring (r\u0325, j\u030a)
      if ((s[i + 1] === '\u0325' || s[i + 1] === '\u030a') && !VOWELS.has(c) && !PRE[c] && !PRENAS[c]) { let t = c + s[i + 1]; i++; if (s[i + 1] === '\u02b2') { t += '\u02b2'; i++; } out.push({ c: t }); continue; }
      if (PRENAS[c]) { const t = { v: PRENAS[c], long: false, nasal: true }; if (s[i + 1] === MAC) { t.long = true; i++; } out.push(t); continue; }
      if (PRE[c]) { const t = { v: PRE[c], long: true }; if (s[i + 1] === TIL) { t.nasal = true; i++; } out.push(t); continue; }
      if (VOWELS.has(c)) {
        if (s[i + 1] === MAC) { const t = { v: c, long: true }; i++; if (s[i + 1] === TIL) { t.nasal = true; i++; } out.push(t); continue; }
        if (s[i + 1] === TIL) { out.push({ v: c, long: false, nasal: true }); i++; continue; }
        const pair = c + (s[i + 1] || '');
        if (DIPH.includes(pair) && !opts.noDiph) { out.push({ v: pair, diph: true }); i++; continue; }
        out.push({ v: c, long: false }); continue;
      }
      out.push({ c });
    }
    return out;
  }
  function tokStr(t) {
    if (t.b) return t.b;
    if (t.c) return t.c;
    if (t.diph) return t.v;
    const b = t.long ? (LONG[t.v] || t.v + MAC) : t.v;
    return t.nasal ? (b + TIL).normalize('NFC') : b;
  }
  const show = (toks, keepBounds = true) => toks.map(tokStr).filter(x => keepBounds || !BOUND.has(x)).join('').normalize('NFC');
  const isV = t => t && t.v !== undefined;
  const isC = t => t && t.c !== undefined;
  const isB = t => t && t.b !== undefined;
  const clone = t => ({ ...t });
  // A segment spec matches a token: "V", "C", "F" front vowel, "K" back vowel, "#" word edge,
  // "$" compound edge, or a literal like "a", "\u0101", "ei", "x".
  function segMatch(spec, t) {
    if (spec === 'V') return isV(t);
    if (spec === 'C') return isC(t);
    if (spec === 'F') return isV(t) && !t.diph && FRONT.has(t.v);
    if (spec === 'K') return isV(t) && !t.diph && !FRONT.has(t.v);
    if (!t || isB(t)) return false;
    return tokStr(t) === spec;
  }
  function specFromStr(s) { const t = tokenize(s); return t[0]; }

  // neighbour, skipping transparent boundaries; returns token, or {edge:'#'|'$'}
  function neighbour(toks, i, dir, opaque) {
    let j = i + dir;
    while (j >= 0 && j < toks.length) {
      const t = toks[j];
      if (isB(t)) { if (opaque.includes(t.b)) return { edge: '$' }; j += dir; continue; }
      return t;
    }
    return { edge: '#' };
  }
  function envOk(list, t) {
    if (!list) return true;
    return list.some(spec => {
      if (spec === '#') return t.edge === '#';
      if (spec === '$') return t.edge === '$' || t.edge === '#';
      if (t.edge) return false;
      return segMatch(spec, t);
    });
  }

  // ---------- syllables within one stretch of tokens ----------
  function syllables(toks, idxs) {
    // idxs: token indices (no '-'/'+' boundaries inside). returns [{nuc, start, end, heavy, open}]
    const segs = idxs.filter(i => !isB(toks[i]));
    const nucs = segs.filter(i => isV(toks[i]));
    const syl = nucs.map(n => ({ nuc: n }));
    syl.forEach((s, k) => {
      const next = syl[k + 1];
      const after = segs.filter(i => i > s.nuc && (!next || i < next.nuc));
      const codaCount = next ? (after.length >= 2 ? after.length - 1 : 0) : after.length;
      const t = toks[s.nuc];
      s.coda = codaCount;
      s.open = codaCount === 0;
      s.heavy = !!(t.long || t.diph || codaCount > 0);
    });
    return syl;
  }
  // parts: split on given boundary chars; returns arrays of token indices
  function parts(toks, splitOn) {
    const res = [[]];
    toks.forEach((t, i) => { if (isB(t) && splitOn.includes(t.b)) res.push([]); else res[res.length - 1].push(i); });
    return res.filter(p => p.some(i => !isB(toks[i])));
  }

  // vowel token indices of one compound member (token indices p), leaving out a prefix in prefixes marked off with = (ha=)
  function stemNucs(toks, p, prefixes) {
    let idx = p;
    for (;;) {
      const eq = idx.findIndex(i => isB(toks[i]) && toks[i].b === '=');
      if (eq > 0 && (prefixes || []).includes(idx.slice(0, eq).map(i => tokStr(toks[i])).join(''))) idx = idx.slice(eq + 1); else break;
    }
    return idx.filter(i => isV(toks[i]));
  }

  // ---------- Old Rillish helpers ----------
  const r_DIPH = ['ai', 'ou', 'au', 'ei'];
  // vowel token indices of a word that count for stress, leaving out leading prefixes marked off with = (ha=, fe=, ud= and their reduced forms)
  function rilNucs(toks) {
    let k = 0;
    for (;;) {
      let e = k; while (e < toks.length && !isB(toks[e])) e++;
      if (e < toks.length && toks[e].b === '=' && e - k <= 2 && e > k) { const pre = toks.slice(k, e).map(tokStr).join(''); if (/^(ha|fe|ud|h\u0259|f\u0259|\u0259d|\u0259.)$/.test(pre)) { k = e + 1; continue; } }
      break;
    }
    const out = []; for (let i = k; i < toks.length; i++) if (isV(toks[i])) out.push(i);
    return out;
  }

  // ---------- rule kinds ----------
  const KINDS = {
    // {cases:[{from:{'\u025b':'e'}, left:[...], right:[...]}], opaque:['-']}
    map(toks, r) {
      const opaque = r.opaque || [];
      const out = toks.map(clone);
      toks.forEach((t, i) => {
        if (isB(t)) return;
        for (const cs of r.cases) {
          const key = Object.keys(cs.from).find(k => segMatch(k, t));
          if (key === undefined) continue;
          if (!envOk(cs.left, neighbour(toks, i, -1, opaque))) continue;
          if (!envOk(cs.right, neighbour(toks, i, 1, opaque))) continue;
          const to = cs.from[key];
          if (to === '') out[i] = null;
          else if (tokenize(to).length > 1) out[i] = tokenize(to); // one sound becomes two, e.g. \u016b \u2192 ou, j \u2192 gj
          else { const nt = specFromStr(to); if (isV(nt) && isV(t) && !/[\u0101\u0113\u012b\u014d\u016b\u0233\u0304]/.test(to) && !nt.diph && cs.keepLength && t.long) nt.long = true; out[i] = nt; }
          break;
        }
      });
      return out.filter(Boolean).flat();
    },
    // the weak vowel \u0259 takes the colour of the next full vowel in the word, or of the one before it if none follows
    echo(toks) {
      const out = toks.map(clone);
      toks.forEach((t, i) => {
        if (isB(t) || t.c !== '\u0259') return;
        let src = toks.slice(i + 1).find(x => !isB(x) && x.v);
        if (!src) src = toks.slice(0, i).reverse().find(x => !isB(x) && x.v);
        if (src) out[i] = { v: src.v, long: false };
      });
      return out;
    },
    // VhV -> V long
    contract(toks) {
      const out = toks.map(clone);
      for (let i = 1; i < out.length - 1; i++) {
        if (out[i] && isC(out[i]) && out[i].c === 'h' && isV(out[i - 1]) && isV(out[i + 1]) && !out[i - 1].diph) {
          out[i - 1].long = true; out[i] = null; out[i + 1] = null; i++;
        }
      }
      return out.filter(Boolean);
    },
    // delete the short vowel of syllable 2 when syllable 1 is heavy and there are 3+ syllables
    syncope(toks, r, flags) {
      const p = parts(toks, ['-'])[0];
      const syl = syllables(toks, p);
      if (syl.length >= 3 && syl[0].heavy) {
        const t = toks[syl[1].nuc];
        if (!t.long && !t.diph) { flags.lost = true; return toks.filter((_, i) => i !== syl[1].nuc); }
      }
      return toks;
    },
    // delete a final short vowel in r.vowels when the syllable before it is heavy
    apocope(toks, r, flags) {
      const last = toks.length - 1;
      const t = toks[last];
      if (!isV(t) || t.long || t.diph || !r.vowels.includes(t.v)) return toks;
      const p = parts(toks, ['-']).pop();
      const syl = syllables(toks, p);
      if (syl.length >= 2 && syl[syl.length - 2].heavy) { flags.lost = true; return toks.slice(0, last); }
      return toks;
    },
    // sequence replacement on adjacent segments, e.g. {"sb":"sp"}
    seq(toks, r) {
      let out = toks.map(clone);
      if (r.skipB) {
        // match across morpheme boundaries; each matched sound is replaced in place, boundaries kept
        for (const [from, to] of Object.entries(r.pairs)) {
          const f = tokenize(from), tt = tokenize(to);
          // r.shrink: a group may become shorter (Old Barrowish ss -> s); the sounds left over are dropped
          if (f.length !== tt.length && !(r.shrink && tt.length < f.length)) continue;
          const idx = out.map((t, i) => isB(t) ? -1 : i).filter(i => i >= 0);
          for (let i = 0; i + f.length <= idx.length; i++) {
            if (r.wordInitial && i !== 0) continue;
            if (r.opaque && out.slice(idx[i], idx[i + f.length - 1]).some(t => t && isB(t) && r.opaque.includes(t.b))) continue;
            if (f.every((x, k) => out[idx[i + k]] && tokStr(out[idx[i + k]]) === tokStr(x))) { f.forEach((x, k) => { out[idx[i + k]] = k < tt.length ? clone(tt[k]) : null; }); if (r.shrink) i += f.length - 1; }
          }
          out = out.filter(Boolean);
        }
        return out;
      }
      for (const [from, to] of Object.entries(r.pairs)) {
        const f = tokenize(from), tt = tokenize(to);
        for (let i = 0; i + f.length <= out.length; i++) {
          if (f.every((x, k) => tokStr(out[i + k]) === tokStr(x))) {
            if (r.wordInitial && i !== 0) continue;
            out.splice(i, f.length, ...tt.map(clone));
          }
        }
      }
      return out;
    },
    // fronting before i/j. scope "boundary": only when a morpheme boundary comes between
    umlaut(toks, r) {
      const out = toks.map(clone);
      for (let i = 0; i < out.length; i++) {
        const t = out[i];
        if (!isV(t) || t.diph) continue;
        const key = tokStr(t);
        if (!(key in r.map)) continue;
        let j = i + 1, crossed = false, trigger = false;
        while (j < out.length) {
          const u = out[j];
          if (isB(u)) { crossed = true; j++; continue; }
          if (isC(u) && u.c === 'j') { trigger = true; break; }
          if (isC(u)) { j++; continue; }
          trigger = !u.diph && (u.v === 'i');
          break;
        }
        if (trigger && (r.scope !== 'boundary' || crossed)) out[i] = specFromStr(r.map[key]);
      }
      return out;
    },
    // final short vowel of each polysyllabic part -> r.to
    finalVowel(toks, r) {
      const out = toks.map(clone);
      for (const p of parts(toks, r.partsSplit || ['-', '+'])) {
        const last = p[p.length - 1];
        if (r.notBeforeSuffix && toks[last + 1] && isB(toks[last + 1]) && toks[last + 1].b === '+') continue;
        const t = out[last];
        if (!isV(t) || t.long || t.diph || !r.from.includes(t.v)) continue;
        if (syllables(toks, p).length < (r.minSyl || 2)) continue;
        out[last] = r.to === '' ? null : { v: r.to, long: false };
      }
      return out.filter(Boolean);
    },
    // unstressed short vowels, not first or last syllable of their part, in an open syllable -> r.to
    reduceMedial(toks, r) {
      const out = toks.map(clone);
      for (const p of parts(toks, ['-', '+'])) {
        const syl = syllables(toks, p);
        for (let k = 1; k < syl.length - 1; k++) {
          const t = out[syl[k].nuc];
          if (syl[k].open && !t.long && !t.diph) out[syl[k].nuc] = { v: r.to, long: false };
        }
      }
      return out;
    },
    // long vowel -> short before two or more consonants
    shorten(toks) {
      const out = toks.map(clone);
      for (let i = 0; i < out.length; i++) {
        const t = out[i];
        if (!isV(t) || !t.long) continue;
        let n = 0, j = i + 1;
        while (j < out.length && !isV(out[j])) { if (isC(out[j])) n++; j++; }
        if (n >= 2) out[i] = { v: t.v, long: false };
      }
      return out;
    },
    // several simple rules that together make one sound change
    steps(toks, r, flags) {
      for (const st of r.steps) toks = KINDS[st.kind](toks, st, flags);
      return toks;
    },
    // short unstressed vowels in open middle syllables are lost when the consonants
    // that meet form an allowed cluster (sonorant + C, s + stop, stop + s, stop + r/l)
    syncopeLegal(toks, r, flags) {
      const SON = new Set(['l', 'r', 'm', 'n']), STOP = new Set(['p', 't', 'k', 'b', 'd', 'g']);
      const legal = (a, b) => (SON.has(a)) || (a === 's' && STOP.has(b)) || (STOP.has(a) && b === 's') || (STOP.has(a) && (b === 'r' || b === 'l'));
      const vowels = r.vowels || ['a', 'e', 'o'];
      const drop = new Set();
      for (const p of parts(toks, ['-', '+'])) {
        const syl = syllables(toks, p);
        for (let k = 1; k < syl.length - 1; k++) {
          const n = syl[k].nuc, t = toks[n];
          if (!syl[k].open || t.long || t.diph || !vowels.includes(t.v)) continue;
          const a = toks[n - 1], b = toks[n + 1];
          if (!isC(a) || !isC(b) || drop.has(n - 2)) continue;
          if (legal(a.c, b.c)) { drop.add(n); flags.lost = true; }
        }
      }
      return toks.filter((_, i) => !drop.has(i));
    },
    // Old Wykish 1: intervocalic g is lost and the vowels join (same vowel -> long; + short i/u -> diphthong; else first vowel long)
    gLoss(toks, r) {
      const out = toks.map(clone);
      const opaque = r.opaque || ['-'];
      for (let i = 0; i < out.length; i++) {
        const t = out[i];
        if (!t || !isC(t) || t.c !== (r.c || 'g')) continue;
        let a = i - 1; while (a >= 0 && out[a] && isB(out[a]) && !opaque.includes(out[a].b)) a--;
        let b = i + 1; while (b < out.length && out[b] && isB(out[b]) && !opaque.includes(out[b].b)) b++;
        const A = out[a], B = out[b];
        if (!isV(A) || !isV(B) || B.diph) continue;
        if (r.before && !r.before.includes(tokStr(B))) continue;
        let nv;
        if (A.diph) nv = A;
        else if (A.v === B.v) nv = { v: A.v, long: true };
        else if (!B.long && (B.v === 'i' || B.v === 'u') && !A.long) nv = { v: A.v + B.v, diph: true };
        else nv = { v: A.v, long: true };
        out[a] = nv; for (let k = a + 1; k <= b; k++) out[k] = null;
        i = b;
      }
      return out.filter(Boolean);
    },
    // a short vowel in the first syllable of the word -> r.to (Old Wykish a -> \u00e6)
    firstSyl(toks, r) {
      const out = toks.map(clone);
      const i = out.findIndex(isV);
      if (i >= 0 && !out[i].long && !out[i].diph && r.from.includes(out[i].v)) out[i] = { v: r.to, long: false };
      return out;
    },
    // a short vowel in the unstressed last syllable of each polysyllabic part -> r.to (closed syllables too)
    finalSyl(toks, r) {
      const out = toks.map(clone);
      for (const p of parts(toks, r.partsSplit || ['-'])) {
        const syl = syllables(toks, p);
        if (syl.length < 2) continue;
        const t = out[syl[syl.length - 1].nuc];
        if (!t.long && !t.diph && r.from.includes(t.v)) out[syl[syl.length - 1].nuc] = { v: r.to, long: false };
      }
      return out;
    },
    // every long vowel becomes short
    unlength(toks) { return toks.map(t => isV(t) && t.long ? { v: t.v, long: false } : clone(t)); },
    // double consonants become single (also across endings)
    degeminate(toks) {
      const out = [];
      for (const t of toks) {
        let j = out.length - 1; while (j >= 0 && isB(out[j]) && out[j].b !== '-') j--;
        if (isC(t) && j >= 0 && isC(out[j]) && out[j].c === t.c) continue;
        out.push(clone(t));
      }
      return out;
    },
    // Proto-Norteric 3: two vowels that meet merge. The stressed vowel (first syllable of its
    // compound member) swallows the next one and becomes long; otherwise the first vowel is lost.
    hiatus(toks) {
      let out = toks.map(clone);
      let changed = true;
      while (changed) {
        changed = false;
        for (let i = 0; i < out.length; i++) {
          if (!isV(out[i])) continue;
          let j = i + 1; while (j < out.length && isB(out[j]) && out[j].b !== '-') j++;
          if (j >= out.length || !isV(out[j])) continue;
          // is out[i] the first vowel of its compound member (the prefix ha= is not counted)?
          let k = i - 1; while (k >= 0 && !(isB(out[k]) && out[k].b === '-')) k--;
          let seg = out.slice(k + 1, i);
          if (seg.length >= 3 && seg[0].c === 'h' && isV(seg[1]) && seg[1].v === 'a' && isB(seg[2]) && seg[2].b === '=') seg = seg.slice(3);
          const first = !seg.some(isV);
          if (first && !out[i].diph) { out[i] = { v: out[i].v, long: true }; out.splice(j, 1); }
          else out.splice(i, 1);
          changed = true; break;
        }
      }
      return out;
    },
    // Proto-Norteric 4: in a root of three or more syllables, the short vowel of the second
    // syllable is lost between single consonants. The root is a compound member without ha= and endings.
    rootSyncope(toks, r, flags) {
      const drop = new Set();
      for (const p of parts(toks, ['-'])) {
        let idx = p.filter(i => true);
        if (idx.length > 3 && toks[idx[0]].c === 'h' && isV(toks[idx[1]]) && toks[idx[1]].v === 'a' && isB(toks[idx[2]]) && toks[idx[2]].b === '=') idx = idx.slice(3);
        const cut = idx.findIndex(i => isB(toks[i]));
        const root = cut >= 0 ? idx.slice(0, cut) : idx;
        const syl = syllables(toks, root);
        if (syl.length < 3) continue;
        const n = syl[1].nuc, t = toks[n];
        if (t.long || t.diph) continue;
        const a = toks[n - 1], aa = toks[n - 2], b = toks[n + 1];
        if (isC(a) && isV(aa) && isC(b)) { drop.add(n); flags.lost = true; }
      }
      return toks.filter((_, i) => !drop.has(i));
    },
    tone(toks, r, flags) { flags.accent = flags.lost ? 2 : 1; return toks; },
    // a vowel + n becomes a nasal vowel when the n stands before one of r.before (or the word edge "#"); {before:['#','s','f','\u03b8','h']}
    nasalise(toks, r) {
      const out = toks.map(clone);
      for (let i = 0; i < out.length - 1; i++) {
        const t = out[i]; if (!isV(t) || t.diph) continue;
        let j = i + 1; if (!out[j] || out[j].c !== 'n') continue;
        const nx = neighbour(out, j, 1, r.opaque || []);
        if (!envOk(r.before, nx)) continue;
        t.nasal = true; out[j] = null;
      }
      return out.filter(Boolean);
    },

    // ---------- Proto-Orkish ----------
    // short vowels in r.from that are not the first vowel of their compound member -> r.to (unstressed reduction)
    reduceUnstressed(toks, r) {
      const out = toks.map(clone);
      for (const p of parts(toks, ['-'])) {
        const nucs = p.filter(i => isV(toks[i]));
        nucs.slice(1).forEach(n => { const t = out[n]; if (!t.long && !t.diph && !t.nasal && r.from.includes(t.v)) out[n] = { v: r.to, long: false }; });
      }
      return out;
    },
    // ---------- West Norteric ----------
    // 2: a long vowel + one consonant at the end of a compound member becomes a short vowel + a double consonant (kēg -> kegg); r.shortOf maps long vowels with another short partner (ɛ̄ -> e)
    weightSwap(toks, r) {
      const out = toks.map(clone), dbl = new Set(), shortOf = r.shortOf || {};
      for (const p of parts(toks, ['-'])) {
        const segs = p.filter(i => !isB(toks[i])), n = segs.length;
        if (n < 2) continue;
        const v = toks[segs[n - 2]], c = toks[segs[n - 1]];
        if (!isC(c) || !isV(v) || !v.long || v.diph || v.nasal || (r.except || []).includes(c.c)) continue;
        out[segs[n - 2]] = { v: shortOf[v.v] || v.v, long: false };
        dbl.add(segs[n - 1]);
      }
      return out.flatMap((t, i) => dbl.has(i) ? [t, clone(t)] : [t]);
    },
    // 3: a short vowel takes the colour of a short vowel in the next syllable of its member: r.map {i:{a:'e',o:'e'}, u:{a:'o',e:'o'}}; a prefix in r.prefixes (ha=) is left out
    colour(toks, r) {
      const out = toks.map(clone);
      for (const p of parts(toks, ['-'])) {
        const nucs = stemNucs(toks, p, r.prefixes);
        for (let k = 0; k + 1 < nucs.length; k++) {
          const a = toks[nucs[k]], b = toks[nucs[k + 1]];
          if (a.long || a.diph || a.nasal || b.long || b.diph || b.nasal) continue;
          const to = r.map[b.v] && r.map[b.v][a.v];
          if (to) out[nucs[k]] = { v: to, long: false };
        }
      }
      return out;
    },
    // 4: short vowels in r.map after the first syllable of a compound member change (a prefix in r.prefixes is not counted): {map:{i:'e',u:'o'}}
    lowerWeak(toks, r) {
      const out = toks.map(clone);
      for (const p of parts(toks, ['-'])) stemNucs(toks, p, r.prefixes).slice(1).forEach(n => { const t = out[n]; if (!t.long && !t.diph && !t.nasal && r.map[t.v]) out[n] = { v: r.map[t.v], long: false }; });
      // r.prefixTo: the short vowel of a left-out prefix (ha=) becomes this vowel too (Central Norteric ha= \u2192 h\u0259=)
      if (r.prefixTo) for (const p of parts(toks, ['-'])) { const stem = new Set(stemNucs(toks, p, r.prefixes)); const first = p.find(i => stem.has(i)); p.forEach(n => { const t = out[n]; if ((first === undefined || n < first) && isV(t) && !stem.has(n) && !t.long && !t.diph && !t.nasal) out[n] = { v: r.prefixTo, long: false }; }); }
      return out;
    },
    // ---------- Early Old Rillish ----------
    // 1: echo vowel: a short vowel + r.liquids (l, r) + one of r.before, with no vowel after it, takes a copy of the vowel after the liquid (θolg -> θolog, but θolg=om stays)
    epenthesis(toks, r) {
      const out = [];
      const nextSeg = (i) => { let j = i + 1; while (j < toks.length && isB(toks[j]) && toks[j].b !== '-') j++; return j < toks.length && !isB(toks[j]) ? j : -1; };
      toks.forEach((t, i) => {
        out.push(clone(t));
        if (!isC(t) || !(r.liquids || ['l', 'r']).includes(t.c)) return;
        const v = toks[i - 1]; if (!isV(v) || v.long || v.diph || v.nasal) return;
        const c = nextSeg(i); if (c < 0 || !isC(toks[c]) || !r.before.includes(toks[c].c)) return;
        const after = nextSeg(c); if (after >= 0 && isV(toks[after])) return;
        out.push({ v: v.v, long: false });
      });
      return out;
    },
    // 3: r.from at the end of a compound member becomes r.to after an unstressed vowel (not the first nucleus of the member; prefixes in r.prefixes and two-vowel diphthongs count as one)
    finalSpirant(toks, r) {
      const out = toks.map(clone);
      for (const p of parts(toks, ['-'])) {
        const segs = p.filter(i => !isB(toks[i])), n = segs.length;
        if (n < 2 || !isC(toks[segs[n - 1]]) || toks[segs[n - 1]].c !== r.from || !isV(toks[segs[n - 2]])) continue;
        const nucs = stemNucs(toks, p, r.prefixes); if (!nucs.length) continue;
        let firstEnd = 0; while (firstEnd + 1 < nucs.length && nucs[firstEnd + 1] === nucs[firstEnd] + 1) firstEnd++;
        if (nucs.indexOf(segs[n - 2]) <= firstEnd) continue;
        out[segs[n - 1]] = { c: r.to };
      }
      return out;
    },
    // ---------- Old Barrowish ----------
    // 5: long vowels break into rising diphthongs that count as one vowel: r.map {e:'ia', o:'ua'} (ē -> ia, ō -> ua)
    breakLong(toks, r) {
      return toks.map(t => isV(t) && t.long && !t.diph && !t.nasal && r.map[t.v] ? { v: r.map[t.v], diph: true } : clone(t));
    },
    // 14: the first vowel of a compound member (after a prefix in r.prefixes), when short r.from, becomes r.to before a nasal followed by a consonant
    raiseNasal(toks, r) {
      const out = toks.map(clone), nasals = r.nasals || ['m', 'n'];
      for (const p of parts(toks, ['-'])) {
        const n0 = stemNucs(toks, p, r.prefixes)[0]; if (n0 == null) continue;
        const t = toks[n0]; if (t.long || t.diph || t.nasal || t.v !== r.from) continue;
        const segs = p.filter(i => !isB(toks[i])), k = segs.indexOf(n0);
        const a = toks[segs[k + 1]], b = toks[segs[k + 2]];
        if (isC(a) && nasals.includes(a.c) && isC(b)) out[n0] = { v: r.to, long: false };
      }
      return out;
    },
    // ---------- West Woodish ----------
    // 3: a final short vowel (r.vowels) after a consonant is lost when another vowel comes before it in the same stretch
    // (the stretch starts after the last - or = boundary, so ha=ke and fe=ke keep their vowel; + is transparent)
    dropFinal(toks, r, flags) {
      const last = toks.length - 1, t = toks[last];
      if (!isV(t) || t.long || t.diph || t.nasal || !(r.vowels || ['a', 'e', 'i', 'o', 'u']).includes(t.v)) return toks;
      if (!isC(toks[last - 1])) return toks;
      let k = last - 1, n = 0;
      while (k >= 0 && !(isB(toks[k]) && (toks[k].b === '-' || toks[k].b === '='))) { if (isV(toks[k])) n++; k--; }
      if (n < 1) return toks;
      flags.lost = true; return toks.slice(0, last);
    },
    // 4: the last consonant of a word or compound member devoices (r.map {b:'p', ...}); a doubled one devoices whole (gg -> kk)
    finalDevoice(toks, r) {
      const out = toks.map(clone);
      for (const p of parts(toks, ['-'])) {
        const segs = p.filter(i => !isB(toks[i])), n = segs.length; if (!n) continue;
        const a = toks[segs[n - 1]]; if (!isC(a) || !r.map[a.c]) continue;
        out[segs[n - 1]] = { c: r.map[a.c] };
        const b = toks[segs[n - 2]]; if (n >= 2 && isC(b) && b.c === a.c && segs[n - 2] === segs[n - 1] - 1) out[segs[n - 2]] = { c: r.map[a.c] };
      }
      return out;
    },
    // ---------- White Knife Norteric ----------
    // 2: syncope: in a compound member of three or more syllables (a leading h\u0259= or ha= prefix not counted), a short \u0259 in the second syllable is lost
    // when at least one consonant stands on each side and no more than r.max (3) consonants meet. \u0259 can arrive as a consonant token (a later stage's word list), so both count as vowels.
    wkSyncope(toks, r) {
      const isVx = t => isV(t) || (isC(t) && t.c === '\u0259');
      const out = toks.map(clone); const drop = new Set();
      for (const p of parts(toks, ['-'])) {
        let idx = p.filter(i => !isB(toks[i]) || toks[i].b === '=');
        const eq = idx.findIndex(i => isB(toks[i]));
        if (eq > 0 && /^h[\u0259a]$/.test(idx.slice(0, eq).map(i => tokStr(toks[i])).join(''))) idx = idx.slice(eq + 1);
        idx = idx.filter(i => !isB(toks[i]));
        const nucs = idx.filter(i => isVx(toks[i]));
        if (nucs.length < 3) continue;
        const n = nucs[1], t = toks[n];
        if (tokStr(t) !== '\u0259') continue;
        const k = idx.indexOf(n); let l = 0, rr = 0;
        for (let j = k - 1; j >= 0 && !isVx(toks[idx[j]]); j--) l++;
        for (let j = k + 1; j < idx.length && !isVx(toks[idx[j]]); j++) rr++;
        if (l >= 1 && rr >= 1 && l + rr <= (r.max || 3)) drop.add(n);
      }
      return out.filter((t, i) => !drop.has(i));
    },
    // 3: assibilation: t, d (plain or slender) right after the first vowel of a compound member (or after n, l, r following it) become s, z
    // when they end the member or stand before \u0259 (a leading h\u0259= or ha= prefix is left out)
    assibilate(toks, r) {
      const isVx = t => isV(t) || (isC(t) && t.c === '\u0259');
      const map = r.map || { t: 's', d: 'z' };
      const out = toks.map(clone);
      for (const p of parts(toks, ['-'])) {
        let idx = p.filter(i => !isB(toks[i]) || toks[i].b === '=');
        const eq = idx.findIndex(i => isB(toks[i]));
        if (eq > 0 && /^h[\u0259a]$/.test(idx.slice(0, eq).map(i => tokStr(toks[i])).join(''))) idx = idx.slice(eq + 1);
        idx = idx.filter(i => !isB(toks[i]));
        const v = idx.findIndex(i => isVx(toks[i])); if (v < 0) continue;
        let j = v + 1;
        const base = i => (toks[i] && isC(toks[i])) ? toks[i].c.replace('\u02b2', '') : null;
        if ('nlr'.includes(base(idx[j]) || '-') && map[base(idx[j + 1])]) j++;
        const c = base(idx[j]); if (!map[c]) continue;
        const nx = idx[j + 1];
        if (nx !== undefined && tokStr(toks[nx]) !== '\u0259') continue;
        out[idx[j]] = { c: map[c] + (toks[idx[j]].c.includes('\u02b2') ? '\u02b2' : '') };
      }
      return out;
    },
    // ---------- Old Winterish ----------
    // \u0259 can arrive as a consonant token (a later stage's word list), so these kinds count it as a vowel too
    // 3: lenited g (\u0263) is lost; a \u0259 right after it is absorbed and the short vowel before it lengthens (ska\u0263\u0259m \u2192 sk\u0101m)
    owGhLoss(toks) {
      const out = [];
      for (let i = 0; i < toks.length; i++) {
        const t = toks[i];
        if (isC(t) && t.c.replace('\u02b2', '') === '\u0263') {
          let pi = out.length - 1; while (pi >= 0 && isB(out[pi])) pi--;
          let ni = i + 1; while (ni < toks.length && isB(toks[ni])) ni++;
          const p = out[pi], n = toks[ni];
          if (p && isV(p) && !p.long && !p.diph && 'aeiou'.includes(p.v) && n && tokStr(n) === '\u0259') { out[pi] = { ...p, long: true }; for (let k = i + 1; k < ni; k++) out.push(clone(toks[k])); i = ni; }
          continue;
        }
        out.push(clone(t));
      }
      return out;
    },
    // 5: i-affection: the stressed (first) vowel of a member becomes a diphthong when, after one or more consonants, the next vowel is i or \u012b
    // (a leading h\u0259= or ha= prefix is left out; + and = boundaries are passed over)
    owAffect(toks, r) {
      const isVx = t => isV(t) || (isC(t) && t.c === '\u0259');
      const map = r.map || { a: 'ei', o: 'oi', u: 'ui', e: 'ei' };
      const out = toks.map(clone);
      const mem = [[]]; toks.forEach((t, i) => { if ((isB(t) && t.b === '-') || (isC(t) && t.c === ' ')) mem.push([]); else mem[mem.length - 1].push(i); });
      for (let idx of mem) {
        if (!idx.length) continue;
        if (idx.length > 2 && tokStr(toks[idx[0]]) === 'h' && /^[\u0259a]$/.test(tokStr(toks[idx[1]])) && isB(toks[idx[2]]) && toks[idx[2]].b === '=') idx = idx.slice(3);
        idx = idx.filter(i => !isB(toks[i]));
        const k = idx.findIndex(i => isVx(toks[i])); if (k < 0) continue;
        const v = toks[idx[k]]; if (!isV(v) || v.long || v.diph || !map[v.v]) continue;
        let j = k + 1; while (j < idx.length && isC(toks[idx[j]]) && toks[idx[j]].c !== '\u0259') j++;
        if (j === k + 1 || j >= idx.length) continue;
        const n = toks[idx[j]]; if (!isV(n) || n.diph || n.v !== 'i') continue;
        out[idx[k]] = { v: map[v.v], diph: true };
      }
      return out;
    },
    // 6: slender (palatalised) consonants become plain
    depalatalise(toks) { return toks.map(t => isC(t) && t.c.length > 1 && t.c.endsWith('\u02b2') ? { c: t.c.slice(0, -1) } : clone(t)); },
    // 11: a final \u0259 is lost after a single consonant that follows a vowel
    owApocope(toks) {
      const isVx = t => isV(t) || (isC(t) && t.c === '\u0259');
      const n = toks.length; if (n < 3) return toks;
      const a = toks[n - 1], b = toks[n - 2], c = toks[n - 3];
      if (tokStr(a) === '\u0259' && isC(b) && b.c !== '\u0259' && b.c !== ' ' && isVx(c)) return toks.slice(0, -1).map(clone);
      return toks;
    },
    // ---------- North-East Coastal Norteric ----------
    // 1: final devoicing: a voiced obstruent at the end of a word or compound member, or in a final run of obstruents, becomes voiceless (r.map);
    // sonorants, vowels, a \u0259 consonant token and + = boundaries end the run
    necDevoice(toks, r) {
      const map = r.map || { b: 'p', d: 't', g: 'k', z: 's', '\u0292': '\u0283', v: 'f' };
      const son = new Set(r.sonorants || ['m', 'n', 'r', 'l', '\u0159', 'w', 'j', '\u0259', ' ']);
      const out = toks.map(clone);
      const ends = []; toks.forEach((t, i) => { if ((isB(t) && t.b === '-') || (isC(t) && t.c === ' ')) ends.push(i); }); ends.push(toks.length);
      for (const e of ends) {
        for (let j = e - 1; j >= 0; j--) {
          const t = toks[j];
          if (!isC(t) || son.has(t.c.replace('\u02b2', ''))) break;
          const b = t.c.replace('\u02b2', '');
          if (map[b]) out[j] = { c: map[b] + (t.c.includes('\u02b2') ? '\u02b2' : '') };
        }
      }
      return out;
    },
    // ---------- Inland Norteric ----------
    // slender harmony (caol le caol): a plain consonant right before a slender one becomes slender too, working right to left through a cluster
    inHarmony(toks, r) {
      const skip = new Set(r.except || ['h', 'j', 'w', '\u0259', ' ']);
      const out = toks.map(clone);
      // the next sound, looking through + and = (inside one word), but not across - (a compound)
      const next = i => { let j = i + 1; while (j < out.length && isB(out[j]) && out[j].b !== '-') j++; return out[j]; };
      for (let i = out.length - 2; i >= 0; i--) {
        const t = out[i], n = next(i);
        if (isC(t) && !t.c.includes('\u02b2') && !skip.has(t.c) && isC(n) && n.c.includes('\u02b2')) out[i] = { c: t.c + '\u02b2' };
      }
      return out;
    },
    // ---------- East Inland Norteric ----------
    // the stressed vowel of each member: the first full vowel after the start or a - or space (hə= has no full vowel, so it is passed over)
    einStressed(toks) {
      const r = new Set(); let start = true;
      toks.forEach((t, i) => { if ((isB(t) && t.b === '-') || (isC(t) && t.c === ' ')) { start = true; return; } if (start && isV(t)) { r.add(i); start = false; } });
      return r;
    },
    // an echo vowel: after a short vowel, r, l or n before a labial or velar gets a ə between them (gorm [ˈgɔɾˠəmˠ])
    einEcho(toks, r) {
      const son = new Set(r.sonorants || ['r', 'l', 'n']), next = new Set(r.next || ['p', 'b', 'f', 'v', 'm', 'k', 'g', 'x', 'ɣ']);
      const out = [];
      toks.forEach((t, i) => {
        out.push(clone(t));
        const p = toks[i - 1], n = toks[i + 1];
        if (isC(t) && son.has(t.c.replace('ʲ', '')) && isV(p) && !p.long && !p.diph && isC(n) && next.has(n.c.replace('ʲ', ''))) out.push({ c: 'ə' });
      });
      return out;
    },
    // a change to the stressed vowel only: r.map from → to (to may be two vowels: ē → ia); r.before lists the pairs of sounds that must follow
    einStressedMap(toks, r) {
      const st = KINDS.einStressed(toks); const out = [];
      toks.forEach((t, i) => {
        if (!st.has(i) || !isV(t)) { out.push(clone(t)); return; }
        const key = tokStr(t);
        if (r.before) { const a = toks[i + 1], b = toks[i + 2]; const pair = (isC(a) && isC(b)) ? a.c.replace('ʲ', '') + b.c.replace('ʲ', '') : ''; if (!r.before.includes(pair)) { out.push(clone(t)); return; } }
        if (r.map[key] === undefined) { out.push(clone(t)); return; }
        const to = tokenize(r.map[key], { noDiph: true }); out.push(...to);
      });
      return out;
    },
    // ---------- Old Giantsish ----------
    // the k-th sound after token i, looking through + and = but stopping at - (null there or at the end)
    // ə can be a consonant token or a vowel token, depending on the rule that made it
    giSchwa(t) { return !!t && (t.c === 'ə' || t.v === 'ə'); },
    // the stressed vowel of each member, as einStressed, but ə never counts (so hə= is passed over)
    giStressedSet(toks) {
      const r = new Set(); let start = true;
      toks.forEach((t, i) => { if ((isB(t) && t.b === '-') || (isC(t) && t.c === ' ')) { start = true; return; } if (start && isV(t) && t.v !== 'ə') { r.add(i); start = false; } });
      return r;
    },
    giNext(toks, i, k) {
      let j = i, n = 0;
      while (++j < toks.length) { const t = toks[j]; if (isB(t)) { if (t.b === '-') return null; continue; } if (++n === k) return { t, j }; }
      return null;
    },
    // the echo vowel ə (between r, l, n and a labial or velar) takes the colour of the short vowel before: daləf → dalaf
    giEcho(toks, r) {
      const son = new Set(['r', 'l', 'n']), next = new Set(['p', 'b', 'f', 'v', 'm', 'k', 'g', 'x', 'ɣ']);
      return toks.map((t, i) => {
        const a = toks[i - 1], b = toks[i - 2], n = toks[i + 1];
        if (KINDS.giSchwa(t) && isC(a) && son.has(a.c.replace('ʲ', '')) && isV(b) && b.v !== 'ə' && !b.long && !b.diph && isC(n) && next.has(n.c.replace('ʲ', ''))) return { v: b.v, long: false };
        return clone(t);
      });
    },
    // a stressed short vowel + broad v or ɣ + ə melts into a diphthong: skaɣəm → skaum, movən → moun (u + v + ə → ū)
    giDiph(toks) {
      const st = KINDS.giStressedSet(toks), out = [], drop = new Set();
      toks.forEach((t, i) => {
        if (drop.has(i)) return;
        if (st.has(i) && isV(t) && !t.long && !t.diph) {
          const a = KINDS.giNext(toks, i, 1), b = KINDS.giNext(toks, i, 2);
          if (a && b && isC(a.t) && (a.t.c === 'v' || a.t.c === 'ɣ') && KINDS.giSchwa(b.t)) {
            out.push(...(t.v === 'u' ? [{ v: 'u', long: true }] : tokenize(t.v + 'u', { noDiph: true })));
            drop.add(a.j); drop.add(b.j); return;
          }
        }
        out.push(clone(t));
      });
      return out;
    },
    // a change to the stressed vowel (r.map, keyed as written: a, ī), by what follows: no r.next (always), 'slender' (a slender consonant) or 'broadRL' (broad r or l + a consonant)
    giStressed(toks, r) {
      const st = KINDS.giStressedSet(toks), out = [];
      toks.forEach((t, i) => {
        const key = isV(t) && !t.diph ? tokStr(t) : null;
        if (!st.has(i) || key === null || r.map[key] === undefined) { out.push(clone(t)); return; }
        const a = KINDS.giNext(toks, i, 1), b = KINDS.giNext(toks, i, 2);
        let ok = !r.next;
        if (r.next === 'slender') ok = !!(a && isC(a.t) && a.t.c.includes('ʲ'));
        if (r.next === 'broadRL') ok = !!(a && b && isC(a.t) && (a.t.c === 'r' || a.t.c === 'l') && isC(b.t) && !KINDS.giSchwa(b.t) && b.t.c !== ' ');
        if (!ok) { out.push(clone(t)); return; }
        out.push(...tokenize(r.map[key], { noDiph: true }));
      });
      return out;
    },
    // a prothetic i before s or ʃ + a consonant at the start of a word: skag → iskag
    giProthesis(toks) {
      const out = [];
      toks.forEach((t, i) => {
        const p = toks[i - 1], n = toks[i + 1];
        const start = i === 0 || (isC(p) && p.c === ' ');
        if (start && isC(t) && ['s', 'ʃ'].includes(t.c.replace('ʲ', '')) && isC(n) && n.c !== 'ə' && n.c !== ' ') out.push({ v: 'i', long: false });
        out.push(clone(t));
      });
      return out;
    },
    // ---------- East Woodish ----------
    // h + l, r, m, n at the start of a word or compound member (or after a space) becomes one voiceless sound: hlaw → ɬaw, hronm → r̥onm
    ewoVoiceless(toks) {
      const V = { l: 'ɬ', r: 'r̥', m: 'm̥', n: 'n̥' }, out = [];
      for (let i = 0; i < toks.length; i++) {
        const t = toks[i], n = toks[i + 1], p = toks[i - 1];
        const start = i === 0 || (isB(p) && p.b === '-') || (isC(p) && p.c === ' ');
        if (start && isC(t) && t.c.replace('ʲ', '') === 'h' && isC(n) && V[n.c.replace('ʲ', '')]) {
          out.push({ c: V[n.c.replace('ʲ', '')] + (n.c.includes('ʲ') || t.c.includes('ʲ') ? 'ʲ' : '') }); i++; continue;
        }
        out.push(clone(t));
      }
      return out;
    },
    // ---------- Crannogish ----------
    // the stressed vowel of each compound member: its first vowel, not counting a prefix marked off with = (ha=, fe=)
    crnStressed(toks) {
      const st = new Set();
      parts(toks, ['-']).forEach(p => { const n = stemNucs(toks, p, ['ha', 'fe', 'ud']); if (n.length) st.add(n[0]); });
      return st;
    },
    // h + r, l, w, j becomes one voiceless sound: xrus → hrus → r̥us, hlaw → ɬaw
    crnVoiceless(toks) {
      const V = { r: 'r\u0325', l: '\u026c', w: '\u028d', j: 'j\u030a' }, out = toks.map(clone);
      for (let i = 0; i < out.length; i++) {
        if (!out[i] || !isC(out[i]) || out[i].c !== 'h') continue;
        let j = i + 1; while (j < out.length && out[j] && isB(out[j]) && out[j].b !== '-') j++;
        const n = out[j];
        if (n && isC(n) && V[n.c]) { out[i] = { c: V[n.c] }; out[j] = null; }
      }
      return out.filter(Boolean);
    },
    // a vowel that is not stressed changes by r.map: unstressed e, o → i, u
    crnUnstressed(toks, r) {
      const st = KINDS.crnStressed(toks);
      return toks.map((t, i) => isV(t) && !t.diph && !t.long && !st.has(i) && r.map[t.v] ? { v: r.map[t.v], long: false } : clone(t));
    },
    // a stop or f + r or l is broken by u: at the start of a word or compound member (r.at 'initial': gra → gura), or after a consonant inside the word (r.at 'medial': strik → sturik)
    crnBreak(toks, r) {
      const out = [], STOP = new Set(['p', 'b', 't', 'd', 'k', 'g', 'f']);
      toks.forEach((t, i) => {
        out.push(clone(t));
        if (!isC(t) || !STOP.has(t.c)) return;
        const n = neighbour(toks, i, 1, ['-']);
        if (n.edge || !isC(n) || (n.c !== 'r' && n.c !== 'l')) return;
        const p = toks[i - 1], start = i === 0 || (isB(p) && p.b === '-') || (isC(p) && p.c === ' ');
        const pv = neighbour(toks, i, -1, ['-']);
        if (r.at === 'initial' ? start : !start && !pv.edge && isC(pv) && pv.c !== ' ') out.push({ v: 'u', long: false });
      });
      return out;
    },
    // a prothetic i before s + a consonant at the start of a word or compound member: skak → iskak
    crnProthesis(toks) {
      const out = [];
      toks.forEach((t, i) => {
        const p = toks[i - 1], n = toks[i + 1];
        const start = i === 0 || (isB(p) && p.b === '-') || (isC(p) && p.c === ' ');
        if (start && isC(t) && t.c === 's' && isC(n) && n.c !== ' ') out.push({ v: 'i', long: false });
        out.push(clone(t));
      });
      return out;
    },
    // ---------- Shorian ----------
    // pre-aspiration: a doubled stop becomes h + stop after a vowel (tt kk gg → ht hk); p, t, k after a short stressed vowel gain h (hakon → hahkon)
    shoPreasp(toks) {
      const st = KINDS.crnStressed(toks), out = [], DBL = { p: 'p', t: 't', k: 'k', g: 'k' };
      for (let i = 0; i < toks.length; i++) {
        const t = toks[i], n = toks[i + 1], pv = neighbour(toks, i, -1, ['-']);
        if (isC(t) && DBL[t.c] && n && isC(n) && n.c === t.c && isV(pv)) { out.push({ c: 'h' }, { c: DBL[t.c] }); i++; continue; }
        if (isC(t) && 'ptk'.includes(t.c) && t.c.length === 1 && !pv.edge && isV(pv) && !pv.long && !pv.diph && st.has(toks.indexOf(pv))) out.push({ c: 'h' });
        out.push(clone(t));
      }
      return out;
    },
    // a stressed a, o, e before ll, nn, rr (made single) or before a final m becomes au, ou, eu: fann → faun, θrom → θroum
    shoDiph(toks) {
      const st = KINDS.crnStressed(toks), out = [];
      for (let i = 0; i < toks.length; i++) {
        const t = toks[i], a = toks[i + 1], b = toks[i + 2];
        if (st.has(i) && !t.long && !t.diph && 'aoe'.includes(t.v) && a && isC(a)) {
          if ('lnr'.includes(a.c) && b && isC(b) && b.c === a.c) { out.push({ v: t.v + 'u', diph: true }, clone(a)); i += 2; continue; }
          if (a.c === 'm' && neighbour(toks, i + 1, 1, ['-', '=', '+']).edge) { out.push({ v: t.v + 'u', diph: true }); continue; }
        }
        out.push(clone(t));
      }
      return out;
    },
    // a short vowel that is not stressed and stands next to no other vowel changes by r.map: unstressed o → a, e → ə
    shoUnstressed(toks, r) {
      const st = KINDS.crnStressed(toks);
      return toks.map((t, i) => isV(t) && !t.diph && !t.long && !st.has(i) && r.map[t.v] && !isV(neighbour(toks, i, -1, ['-'])) && !isV(neighbour(toks, i, 1, ['-'])) ? { v: r.map[t.v], long: false } : clone(t));
    },
    // a stressed e or o before one consonant and a vowel breaks into ie, uo: belem → bielem, θolag → θuolag
    shoBreak(toks) {
      const st = KINDS.crnStressed(toks), out = [];
      toks.forEach((t, i) => {
        if (st.has(i) && isV(t) && !t.long && !t.diph && (t.v === 'e' || t.v === 'o')) {
          const a = neighbour(toks, i, 1, ['-']);
          if (!a.edge && isC(a)) { const b = neighbour(toks, toks.indexOf(a), 1, ['-']); if (!b.edge && isV(b)) { out.push(t.v === 'e' ? { v: 'i', long: false } : { v: 'u', long: false }, { v: t.v, long: false }); return; } }
        }
        out.push(clone(t));
      });
      return out;
    },
    // ---------- Koine Woodish ----------
    // vowel nuclei of one compound member after any ha=/fe= prefix: vowels and ə, but not the i or u that ends a diphthong (ai, ou)
    kwoNucs(toks, p) {
      const isN = t => isV(t) || (isC(t) && t.c === '\u0259');
      let idx = p;
      for (;;) { const eq = idx.findIndex(i => isB(toks[i]) && toks[i].b === '='); if (eq > 0 && ['ha', 'fe'].includes(idx.slice(0, eq).map(i => tokStr(toks[i])).join(''))) idx = idx.slice(eq + 1); else break; }
      return idx.filter((i, k) => { if (!isN(toks[i])) return false; const pv = toks[i - 1]; return !(isV(toks[i]) && !toks[i].long && (toks[i].v === 'i' || toks[i].v === 'u') && pv && isV(pv) && !pv.long); });
    },
    // every short vowel after the first (stressed) vowel of a member becomes ə: haxon → haxən
    kwoReduce(toks) {
      const out = toks.map(clone);
      parts(toks, ['-']).forEach(p => KINDS.kwoNucs(toks, p).slice(1).forEach(i => { const t = toks[i]; if (isV(t) && !t.long && !t.diph && !t.nasal && 'aeiou'.includes(t.v)) out[i] = { c: '\u0259' }; }));
      return out;
    },
    // in a member of three or more syllables, a ə in the second syllable drops: haxənəm → haxnəm
    kwoSyncope(toks) {
      const drop = new Set();
      parts(toks, ['-']).forEach(p => { const n = KINDS.kwoNucs(toks, p); if (n.length >= 3 && isC(toks[n[1]]) && toks[n[1]].c === '\u0259') drop.add(n[1]); });
      return toks.filter((t, i) => !drop.has(i)).map(clone);
    },
    // kh, th + r, l at the start of a member become r̥, ɬ: xrus → r̥us, θronm → r̥onm
    kwoHr(toks) {
      const out = [];
      for (let i = 0; i < toks.length; i++) {
        const t = toks[i], n = toks[i + 1], p = toks[i - 1];
        const start = i === 0 || (isB(p) && p.b === '-');
        if (start && isC(t) && (t.c === 'x' || t.c === '\u03b8') && n && isC(n) && (n.c === 'r' || n.c === 'l')) { out.push({ c: n.c === 'r' ? 'r\u0325' : '\u026c' }); i++; continue; }
        out.push(clone(t));
      }
      return out;
    },
    // a short vowel before a doubled consonant grows long and the consonant is single: ikk → īk, hall → hāl
    kwoDegem(toks) {
      const out = [];
      for (let i = 0; i < toks.length; i++) {
        const t = toks[i], a = toks[i + 1], j = toks[i + 2] && isB(toks[i + 2]) && toks[i + 2].b !== '-' ? i + 3 : i + 2, b = toks[j];
        if (isV(t) && !t.long && !t.diph && !t.nasal && 'aeiou'.includes(t.v) && a && b && isC(a) && isC(b) && a.c === b.c && a.c !== '\u0259') { out.push({ v: t.v, long: true }, clone(a)); if (j === i + 3) out.push(clone(toks[i + 2])); i = j; continue; }
        out.push(clone(t));
      }
      return out;
    },
    // gh, dh between a short vowel and ə vanish and the two contract to a long vowel: skaɣəm → skām
    kwoGloss(toks) {
      const out = [];
      for (let i = 0; i < toks.length; i++) {
        const t = toks[i], a = toks[i + 1], j = toks[i + 2] && isB(toks[i + 2]) && toks[i + 2].b !== '-' ? i + 3 : i + 2, b = toks[j], pv = toks[i - 1];
        const glide = pv && isV(pv) && !pv.long && (t.v === 'i' || t.v === 'u');
        if (isV(t) && !t.long && !t.diph && !glide && 'aeiou'.includes(t.v) && a && isC(a) && (a.c === '\u0263' || a.c === '\u00f0') && b && isC(b) && b.c === '\u0259') { out.push({ v: t.v, long: true }); if (j === i + 3) out.push(clone(toks[i + 2])); i = j; continue; }
        out.push(clone(t));
      }
      return out;
    },
    // ---------- Old Dreadish ----------
    // vowel nuclei of one compound member (vowels and ə), after a prefix marked off with = (xə=, ha=, fʲe=)
    drdSchwa(t) { return !!t && ((isC(t) && t.c === '\u0259') || (isV(t) && t.v === '\u0259')); },
    drdNucs(toks, p) {
      let idx = p;
      for (;;) { const eq = idx.findIndex(i => isB(toks[i]) && toks[i].b === '='); if (eq > 0 && ['ha', 'x\u0259', 'h\u0259', 'fe', 'f\u02b2e'].includes(idx.slice(0, eq).map(i => tokStr(toks[i])).join(''))) idx = idx.slice(eq + 1); else break; }
      return idx.filter(i => isV(toks[i]) || KINDS.drdSchwa(toks[i]));
    },
    // a final ə after a consonant drops in a member of two or more syllables: fakə → fak
    drdFinal(toks) {
      const drop = new Set(), isN = t => isV(t) || KINDS.drdSchwa(t);
      parts(toks, ['-']).forEach(p => {
        const n = p.filter(i => isN(toks[i])), last = p.filter(i => !isB(toks[i])).pop();
        if (n.length >= 2 && last != null && KINDS.drdSchwa(toks[last])) { const pv = neighbour(toks, last, -1, ['-']); if (!pv.edge && isC(pv) && pv.c !== '\u0259') drop.add(last); }
      });
      return toks.filter((t, i) => !drop.has(i)).map(clone);
    },
    // ř after the consonants that open a word or member becomes ʃ after a voiceless sound, ʒ after a voiced one: třil → tʃil, gřek → gʒek
    drdRz(toks) {
      const VL = new Set(['p', 't', 'k', 'f', '\u03b8', 'x', 's', '\u0283', '\u00e7', '\u0137']), VD = new Set(['b', 'd', 'g', 'v', '\u00f0', '\u0263', 'z', '\u0292', '\u0123']);
      const start = new Set();
      parts(toks, ['-']).forEach(p => { let idx = p; for (;;) { const eq = idx.findIndex(i => isB(toks[i]) && toks[i].b === '='); if (eq > 0 && ['ha', 'x\u0259', 'h\u0259', 'fe', 'f\u02b2e'].includes(idx.slice(0, eq).map(i => tokStr(toks[i])).join(''))) idx = idx.slice(eq + 1); else break; } if (idx.length) start.add(idx[0]); });
      return toks.map((t, i) => {
        if (!isC(t) || t.c !== '\u0159') return clone(t);
        const p = toks[i - 1]; if (!p || !isC(p) || p.c === '\u0259') return clone(t);
        let j = i - 1; while (j >= 0 && isC(toks[j]) && toks[j].c !== '\u0259') j--;
        if (!start.has(j + 1)) return clone(t);
        const pc = p.c.replace('\u02b2', '');
        return VL.has(pc) ? { c: '\u0283' } : VD.has(pc) ? { c: '\u0292' } : clone(t);
      });
    },
    // in a member of three or more syllables, a ə in the second syllable drops: kofətəʃ → koftəʃ
    drdSyncope(toks) {
      const drop = new Set();
      parts(toks, ['-']).forEach(p => { const n = KINDS.drdNucs(toks, p); if (n.length >= 3 && KINDS.drdSchwa(toks[n[1]])) drop.add(n[1]); });
      return toks.filter((t, i) => !drop.has(i)).map(clone);
    },
    // a short vowel + n or m before a fricative becomes a nasal vowel: lumʃən → lũʃən
    drdNasal(toks) {
      const F = new Set(['s', '\u0283', 'f', '\u03b8', 'x', '\u00e7', '\u0292', 'z', 'v', '\u00f0']), out = [];
      for (let i = 0; i < toks.length; i++) {
        const t = toks[i], a = toks[i + 1], b = toks[i + 2];
        if (isV(t) && !t.long && !t.diph && !t.nasal && 'aeiou'.includes(t.v) && a && isC(a) && (a.c === 'n' || a.c === 'm') && b && isC(b) && F.has(b.c)) { out.push({ v: t.v, long: false, nasal: true }); i++; continue; }
        out.push(clone(t));
      }
      return out;
    },
    // a final -ən or -əl after an obstruent loses its ə: xakən → xakn, kantəl → kantl
    drdSyllabic(toks) {
      const SON = new Set(['r', 'l', 'n', 'm', '\u0159', '\u0272', '\u028e', 'j', 'w', 'v']);
      return toks.filter((t, i) => {
        if (!KINDS.drdSchwa(t)) return true;
        const n = toks[i + 1], p = toks[i - 1];
        if (!n || !isC(n) || (n.c !== 'n' && n.c !== 'l') || !neighbour(toks, i + 1, 1, ['-', '+', '=']).edge) return true;
        return !(p && isC(p) && p.c !== '\u0259' && !SON.has(p.c.replace('\u02b2', '')));
      }).map(clone);
    },
    // a stressed e becomes o before a hard t, d, s, z, n, r or l that is not followed by a front vowel: ʃen → ʃon
    drdLech(toks) {
      const out = toks.map(clone), HD = new Set(['t', 'd', 's', 'z', 'n', 'r', 'l', '\u026c']), FR = new Set(['i', 'e']);
      parts(toks, ['-']).forEach(p => {
        const i = KINDS.drdNucs(toks, p)[0]; if (i == null) return; const t = toks[i];
        if (!isV(t) || t.v !== 'e' || t.long || t.nasal || t.diph) return;
        const a = toks[i + 1]; if (!a || !isC(a) || !HD.has(a.c)) return;
        const b = neighbour(toks, i + 1, 1, ['-']);
        if (!b.edge && ((isV(b) && FR.has(b.v)) || (isC(b) && b.c === 'j'))) return;
        out[i] = { v: 'o', long: false };
      });
      return out;
    },
    // ---------- Old Bitish ----------
    bitSp(t) { return !!t && isC(t) && t.c === ' '; },
    // the members of a phrase: split at - and at spaces
    bitParts(toks) { const r = []; let cur = []; toks.forEach((t, i) => { if ((isB(t) && t.b === '-') || KINDS.bitSp(t)) { r.push(cur); cur = []; } else cur.push(i); }); r.push(cur); return r; },
    bitEdge(t) { return !t || t.edge || KINDS.bitSp(t) || (isB(t) && t.b === '-'); },
    bitCons(t) { return !!t && !t.edge && isC(t) && t.c !== '\u0259' && t.c !== ' '; },
    // the stressed vowel of each member: the first full vowel after a prefix hə=, fʲe= (none if the member has only ə)
    bitStressed(toks) {
      const r = new Set();
      KINDS.bitParts(toks).forEach(p => {
        let idx = p; const eq = idx.findIndex(i => isB(toks[i]) && toks[i].b === '=');
        if (eq > 0 && ['h\u0259', 'ha', 'f\u02b2e', 'fe'].includes(idx.slice(0, eq).map(i => tokStr(toks[i])).join(''))) idx = idx.slice(eq + 1);
        const v = idx.find(i => isV(toks[i]) && toks[i].v !== '\u0259'); if (v != null) r.add(v);
      });
      return r;
    },
    bitVow(t) { return !!t && !t.edge && (isV(t) || (isC(t) && t.c === '\u0259')); },
    // ř after a consonant becomes j, elsewhere ʒ: fřel → fjel, řiln → ʒiln, fakəřək → fakəʒək
    bitRz(toks) {
      return toks.map((t, i) => {
        if (!isC(t) || t.c !== '\u0159') return clone(t);
        return KINDS.bitCons(neighbour(toks, i, -1, ['-', '+'])) ? { c: 'j' } : { c: '\u0292' };
      });
    },
    // stressed a becomes e before a hushing sound: haʃ → heʃ
    bitAe(toks) {
      const st = KINDS.bitStressed(toks), PAL = new Set(['\u0283', '\u0292', '\u0272', '\u028e', 'j']);
      return toks.map((t, i) => {
        const n = toks[i + 1], n2 = toks[i + 2];
        const hush = n && isC(n) && (PAL.has(n.c) || ((n.c === 't' || n.c === 'd') && n2 && isC(n2) && (n2.c === '\u0283' || n2.c === '\u0292')));
        return (st.has(i) && t.v === 'a' && hush) ? Object.assign(clone(t), { v: 'e' }) : clone(t);
      });
    },
    // p t k f ʃ tʃ become b d g v ʒ dʒ between vowels (ə too), also across + and = (the future hə=koft → həgoft)
    bitVoice(toks) {
      const M = { p: 'b', t: 'd', k: 'g', f: 'v', '\u0283': '\u0292' }, out = toks.map(clone), O = ['-'];
      for (let i = 0; i < toks.length; i++) {
        const t = toks[i]; if (!isC(t) || !M[t.c]) continue;
        if (!KINDS.bitVow(neighbour(toks, i, -1, O))) continue;
        if (t.c === 't' && toks[i + 1] && isC(toks[i + 1]) && toks[i + 1].c === '\u0283') {
          if (KINDS.bitVow(neighbour(toks, i + 1, 1, O))) { out[i] = { c: 'd' }; out[i + 1] = { c: '\u0292' }; }
          i++; continue;
        }
        if (KINDS.bitVow(neighbour(toks, i, 1, O))) out[i] = { c: M[t.c] };
      }
      return out;
    },
    // d after a stressed vowel becomes z, at the end of a member or before ə: nod → noz
    bitAssib(toks) {
      const st = KINDS.bitStressed(toks);
      return toks.map((t, i) => {
        if (!isC(t) || t.c !== 'd' || !st.has(i - 1)) return clone(t);
        const n = neighbour(toks, i, 1, ['-']);
        return (KINDS.bitEdge(n) || KINDS.drdSchwa(n)) ? { c: 'z' } : clone(t);
      });
    },
    // l becomes u before a consonant, after a, e, i or o: salf → sauf, holg → houg
    bitLu(toks) {
      return toks.map((t, i) => {
        if (!isC(t) || t.c !== 'l') return clone(t);
        const p = toks[i - 1];
        return (p && isV(p) && 'aeio'.includes(p.v) && KINDS.bitCons(toks[i + 1])) ? { v: 'u', long: false } : clone(t);
      });
    },
    // tʃ and dʒ become ʃ and ʒ, except after ʃ, ʒ, t or d: tʃeg → ʃeg
    bitDeaff(toks) {
      const drop = new Set();
      toks.forEach((t, i) => {
        const n = toks[i + 1], p = toks[i - 1];
        if (isC(t) && n && isC(n) && ((t.c === 't' && n.c === '\u0283') || (t.c === 'd' && n.c === '\u0292')) && !(p && isC(p) && ['\u0283', '\u0292', 't', 'd'].includes(p.c))) drop.add(i);
      });
      return toks.filter((t, i) => !drop.has(i)).map(clone);
    },
    // a stressed short vowel + final n or m (or nn, mm) gets a stop before the nasal: ʃbon → ʃbodn, mʲim → mʲibm
    bitPreocc(toks) {
      const st = KINDS.bitStressed(toks), out = [];
      for (let i = 0; i < toks.length; i++) {
        const t = toks[i];
        if (isC(t) && (t.c === 'n' || t.c === 'm') && st.has(i - 1)) {
          const n = toks[i + 1], stop = { c: t.c === 'n' ? 'd' : 'b' };
          if (n && isC(n) && n.c === t.c) { out.push(stop, clone(t)); i++; continue; }
          if (KINDS.bitEdge(n)) { out.push(stop, clone(t)); continue; }
        }
        out.push(clone(t));
      }
      return out;
    },
    // ---------- Old Rillish ----------
    // ai, ou (and au, ei) written as two letters become one diphthong token, so that stress can count syllables
    joinDiph(toks) {
      const out = [];
      for (const t of toks) {
        const p = out[out.length - 1];
        if (isV(t) && isV(p) && !p.diph && !p.long && !t.long && !t.diph && (r_DIPH.includes(p.v + t.v))) { out[out.length - 1] = { v: p.v + t.v, diph: true }; continue; }
        out.push(clone(t));
      }
      return out;
    },
    // the vowels of a word that count for stress: leading prefixes marked off with = (ha=, fe=, ud=) do not count
    // r.from: short vowels in the last syllable of a word of two or more syllables (the stress is on the one before) become r.to
    rilFinalVowel(toks, r) {
      const out = toks.map(clone), n = rilNucs(toks);
      if (n.length < 2) return out;
      const t = out[n[n.length - 1]];
      if (!t.long && !t.diph && r.from.includes(t.v)) out[n[n.length - 1]] = { v: r.to, long: false };
      return out;
    },
    // a single consonant r.from after the unstressed last vowel of a word of two or more syllables becomes r.to ('' = lost)
    rilFinalC(toks, r, flags) {
      const n = rilNucs(toks); if (n.length < 2) return toks;
      const last = toks.length - 1, t = toks[last];
      if (!isC(t) || !r.from.includes(t.c) || last - 1 !== n[n.length - 1]) return toks;
      const out = toks.map(clone);
      if (r.to === '') { flags.lost = true; out.pop(); } else out[last] = { c: r.to };
      return out;
    },
    // short vowels before the stressed (second-to-last) syllable become r.to, the vowels of ha=, fe=, ud= included
    rilPretonic(toks, r) {
      const out = toks.map(clone), n = rilNucs(toks);
      const st = n.length >= 2 ? n[n.length - 2] : n[0]; if (st == null) return out;
      toks.forEach((t, i) => { if (i < st && isV(t) && !t.long && !t.diph && t.v !== r.to) out[i] = { v: r.to, long: false }; });
      return out;
    },
    // the article: \u0259d= before a consonant (not in r.not) takes that consonant's sound, so the consonant is doubled
    rilArticle(toks, r) {
      const out = toks.map(clone), not = r.not || [];
      for (let i = 2; i < toks.length - 1; i++) {
        if (isB(toks[i]) && toks[i].b === '=' && isC(toks[i - 1]) && toks[i - 1].c === 'd' && isV(toks[i - 2]) && toks[i - 2].v === '\u0259' && i - 2 === 0 && isC(toks[i + 1]) && !not.includes(toks[i + 1].c)) out[i - 1] = { c: toks[i + 1].c };
      }
      return out;
    },
    // r.c (\u0263) is lost; the vowels on either side join into one (r.join gives the pairs; a vowel meeting itself stays one)
    rilLoseJoin(toks, r) {
      const res = [];
      for (const t of toks) {
        if (isC(t) && t.c === r.c) continue;
        if (isV(t)) {
          let j = res.length - 1; while (j >= 0 && isB(res[j]) && res[j].b !== '-') j--;
          if (j >= 0 && isV(res[j]) && j < res.length - 1 + 1) {
            const p = res[j], a = p.v, b = t.v;
            const nv = a === b || a.slice(-1) === b ? a : (a.length > 1 ? a : (r.join[a + b] || a + b));
            res.splice(j, res.length - j, { v: nv, diph: nv.length > 1 || undefined, long: p.long });
            continue;
          }
        }
        res.push(clone(t));
      }
      return res;
    },
    // r.add (\u0259) before s + consonant at the very start of the word
    prothesis(toks, r) {
      if (isC(toks[0]) && toks[0].c === 's' && isC(toks[1])) return [{ v: r.add, long: false }, ...toks.map(clone)];
      return toks;
    },
    // a short vowel becomes long in a root of one syllable closed by one consonant (\u0259 and prefixes do not count)
    rilLengthen(toks) {
      const n = rilNucs(toks).filter(i => toks[i].v !== '\u0259');
      if (n.length !== 1) return toks;
      const t = toks[n[0]]; if (t.long || t.diph || t.nasal || !'aeiou'.includes(t.v)) return toks;
      const rest = toks.slice(n[0] + 1).filter(x => !isB(x));
      if (rest.length !== 1 || !isC(rest[0])) return toks;
      const out = toks.map(clone); out[n[0]] = { v: t.v, long: true }; return out;
    },
    // a short r.v (the reduced vowel) between the first and last vowel of a compound member is lost, one at a time,
    // unless three consonants would meet; if a consonant then stands right before r, the two swap (n.r -> rn)
    syncopeSchwa(toks, r, flags) {
      let out = toks.map(clone);
      const v = r.v || 'e';
      let changed = true;
      while (changed) {
        changed = false;
        for (const p of parts(out, ['-'])) {
          const nucs = p.filter(i => isV(out[i]));
          for (let k = 1; k < nucs.length - 1; k++) {
            const n = nucs[k], t = out[n];
            if (t.long || t.diph || t.nasal || t.v !== v) continue;
            let L = [], R = [];
            for (let j = n - 1; j >= 0 && !isV(out[j]); j--) { if (isB(out[j]) && out[j].b === '-') break; if (isC(out[j])) L.unshift(j); }
            for (let j = n + 1; j < out.length && !isV(out[j]); j++) { if (isB(out[j]) && out[j].b === '-') break; if (isC(out[j])) R.push(j); }
            if (!L.length || !R.length || L.length + R.length > 2) continue;
            const a = L[L.length - 1], b = R[0];
            if (r.swapR && out[b].c === 'r' && out[a].c !== 'r') { const tmp = out[a]; out[a] = out[b]; out[b] = tmp; }
            out.splice(n, 1); flags.lost = true; changed = true; break;
          }
          if (changed) break;
        }
      }
      return out;
    },
    // the stressed vowel (first of each compound member): r.map {from: to}; r.before: only before these (r.beforeC: r must itself stand before a consonant or the end)
    stressedVowel(toks, r) {
      let out = toks.map(clone);
      const firsts = parts(toks, ['-']).map(p => p.find(i => isV(toks[i]))).filter(i => i != null);
      for (const n of firsts.reverse()) {
        const t = out[n]; if (t.long || t.diph || t.nasal || !(t.v in r.map)) continue;
        if (r.before) {
          const nx = neighbour(out, n, 1, ['-']); if (nx.edge || !r.before.includes(tokStr(nx))) continue;
          if (r.beforeCoda) { let j = n + 1; while (isB(out[j])) j++; const nn = neighbour(out, j, 1, ['-']); if (!(nn.edge || isC(nn)) || (isC(nn) && nn.c === nx.c)) continue; }
        }
        const to = tokenize(r.map[t.v]);
        out.splice(n, 1, ...to);
      }
      return out;
    },
    // a single consonant after a short stressed vowel doubles before another vowel (not r.except)
    geminateStressed(toks, r) {
      const out = toks.map(clone);
      const firsts = parts(toks, ['-']).map(p => p.find(i => isV(toks[i]))).filter(i => i != null);
      for (const n of firsts.reverse()) {
        const t = out[n]; if (t.long || t.diph || t.nasal) continue;
        let j = n + 1; while (j < out.length && isB(out[j]) && out[j].b !== '-') j++;
        const c = out[j]; if (!isC(c) || (r.except || []).includes(c.c)) continue;
        let k = j + 1; while (k < out.length && isB(out[k]) && out[k].b !== '-') k++;
        if (!isV(out[k])) continue;
        out.splice(j, 0, clone(c));
      }
      return out;
    },
    // r.map {v:'b', \u00f0:'d'}: a voiced fricative next to another consonant (or doubled) becomes a stop, voiceless next to a voiceless consonant
    // (r.devoice {b:'p', d:'t'}); not in a word-initial cluster
    harden(toks, r) {
      const out = toks.map(clone);
      const VL = new Set(['p','t','k','f','\u03b8','s','x','h','\u0283']);
      toks.forEach((t, i) => {
        if (!isC(t) || !(t.c in r.map)) return;
        const L = neighbour(toks, i, -1, ['-']), R = neighbour(toks, i, 1, ['-']);
        // word- or member-initial cluster: nothing but consonants before it
        let j = i - 1, init = true; while (j >= 0 && !(isB(toks[j]) && toks[j].b === '-')) { if (isV(toks[j])) { init = false; break; } j--; }
        if (init) return;
        const lc = isC(L), rc = isC(R);
        if (!lc && !rc) return;
        let to = r.map[t.c];
        if ((lc && VL.has(L.c)) || (rc && VL.has(R.c))) to = r.devoice[to] || to;
        out[i] = { c: to };
      });
      return out;
    },
    // r.map {au:'\u014d', ...}: a diphthong becomes a long vowel, also when its two halves meet across an ending (rika=u\u00f0a)
    monophthong(toks, r) {
      const out = toks.map(clone);
      for (let i = 0; i < out.length; i++) {
        const t = out[i]; if (!isV(t)) continue;
        if (t.diph && r.map[t.v]) { out[i] = specFromStr(r.map[t.v]); continue; }
        if (t.diph || t.long) continue;
        let j = i + 1; while (j < out.length && isB(out[j]) && out[j].b === '=') j++;
        const n = out[j]; if (j === i + 1 || !isV(n) || n.diph || n.long) continue;
        const key = t.v + n.v; if (!r.map[key]) continue;
        out[i] = specFromStr(r.map[key]); out.splice(j, 1);
      }
      return out;
    },
    // r after a short or long simple vowel is lost before a consonant or at the end of a word, lengthening the vowel;
    // rr and r before a vowel (even across an ending) stay; a reduced e /\u0259/ just loses the r
    rLoss(toks) {
      const out = toks.map(clone);
      for (let i = 1; i < out.length; i++) {
        const t = out[i]; if (!t || !isC(t) || t.c !== 'r') continue;
        const v = out[i - 1]; if (!v || !isV(v) || v.diph) continue;
        let j = i + 1; while (j < out.length && out[j] && isB(out[j])) j++;
        const n = out[j]; if (n && isC(n) && n.c === 'r') continue; if (n && isV(n)) continue;
        if (!(v.v === 'e' && !v.long)) out[i - 1] = { ...v, long: true };
        out[i] = null;
      }
      return out.filter(Boolean);
    },
    // ---------- Old Harlish ----------
    // kh: member-initial or between vowels -> h; after a vowel before a consonant or the end: lost, the vowel lengthens; after a consonant: lost
    harKh(toks) {
      const out = toks.map(clone);
      for (let i = 0; i < out.length; i++) {
        const t = out[i]; if (!t || !isC(t) || t.c !== 'x') continue;
        let j = i - 1; while (j >= 0 && out[j] && isB(out[j]) && out[j].b !== '-') j--;
        const L = j >= 0 && out[j] && !(isB(out[j])) ? out[j] : null;
        const R = neighbour(out.filter(Boolean), out.filter(Boolean).indexOf(t), 1, ['-']);
        if (!L) { out[i] = { c: 'h' }; continue; }
        if (isV(L)) {
          if (isV(R)) { out[i] = { c: 'h' }; continue; }
          if (!L.diph && !L.long) out[j] = { ...L, long: true };
          out[i] = null; continue;
        }
        out[i] = null;
      }
      return out.filter(Boolean);
    },
    // clusters: member-initial fn kn gn -> n; a stop before a stop or s takes its sound; three consonants inside a word lose
    // the middle one unless the last two can begin a word; a word-final consonant + r/l (also nm, lm) gets e /\u0259/ between
    harClusters(toks) {
      let out = toks.map(clone);
      const STOP = 'ptkbdg';
      const segIdx = arr => arr.map((t, i) => isB(t) ? -1 : i).filter(i => i >= 0);
      // member-initial fn kn gn
      out = out.filter((t, i) => {
        if (!isC(t) || !'fkg'.includes(t.c)) return true;
        const prev = out[i - 1]; if (prev && !(isB(prev) && prev.b === '-')) return true;
        const nx = out[i + 1]; return !(nx && isC(nx) && nx.c === 'n');
      });
      // stop + stop/s assimilation (not member-initial)
      for (let i = 0; i < out.length; i++) {
        const t = out[i]; if (!isC(t) || !STOP.includes(t.c)) continue;
        const L = neighbour(out, i, -1, ['-']); if (L.edge) continue;
        const R = neighbour(out, i, 1, ['-']); if (!isC(R) || !(STOP.includes(R.c) || R.c === 's')) continue;
        out[i] = { c: R.c };
      }
      // three consonants between vowels inside a compound member
      for (const p of parts(out, ['-'])) {
        const idx = p.filter(i => !isB(out[i]));
        let k = 0;
        while (k < idx.length) {
          if (!isC(out[idx[k]]) || k === 0 || !isV(out[idx[k - 1]])) { k++; continue; }
          let e = k; while (e < idx.length && isC(out[idx[e]])) e++;
          const run = idx.slice(k, e);
          if (e < idx.length && run.length >= 3 && out[run[0]].c !== out[run[1]].c) {
            const a = out[run[run.length - 2]].c, b = out[run[run.length - 1]].c;
            const keepTwo = (STOP.includes(a) || 'fv'.includes(a)) && 'rl'.includes(b);
            const keep = new Set([run[0], ...(keepTwo ? run.slice(-2) : run.slice(-1))]);
            run.forEach(i => { if (!keep.has(i)) out[i] = { b: '~' }; });
          }
          k = e;
        }
      }
      out = out.filter(t => !(isB(t) && t.b === '~'));
      // word-final C + sonorant
      const sg = segIdx(out);
      if (sg.length >= 3) {
        const ia = sg[sg.length - 2], ib = sg[sg.length - 1];
        const A = out[ia], B = out[ib];
        if (isC(A) && isC(B) && isV(out[sg[sg.length - 3]]) || (isC(A) && isC(B))) {
          const a = A.c, b = B.c;
          if (('rl'.includes(b) && a !== b && !(a === 'r' && b === 'l')) || ('mn'.includes(b) && 'mnl'.includes(a))) out.splice(ib, 0, { v: 'e', long: false });
        }
      }
      return out;
    },
    // a short stressed e (first vowel of a compound member) before n or m that closes its syllable -> i
    harRaise(toks) {
      const out = toks.map(clone);
      const firsts = parts(toks, ['-']).map(p => p.find(i => isV(toks[i]))).filter(i => i != null);
      for (const n of firsts) {
        const t = out[n]; if (t.long || t.diph || t.nasal || t.v !== 'e') continue;
        let j = n + 1; while (j < out.length && isB(out[j]) && out[j].b !== '-') j++;
        const c = out[j]; if (!isC(c) || !'nm'.includes(c.c)) continue;
        const nx = neighbour(out, j, 1, ['-']);
        if (nx.edge || isC(nx)) out[n] = { v: 'i', long: false };
      }
      return out;
    },
    // p t k -> b d g after a vowel or l r m n and before a vowel (or r/l + vowel); not at the start of a compound member
    harVoice(toks) {
      const out = toks.map(clone);
      const M = { p: 'b', t: 'd', k: 'g' };
      toks.forEach((t, i) => {
        if (!isC(t) || !M[t.c]) return;
        const L = neighbour(toks, i, -1, ['-']); if (L.edge) return;
        if (!(isV(L) || (isC(L) && 'rlmn'.includes(L.c)))) return;
        const R = neighbour(toks, i, 1, ['-']); if (R.edge) return;
        let ok = isV(R);
        if (!ok && isC(R) && 'rl'.includes(R.c)) { const ri = toks.indexOf(R); const R2 = neighbour(toks, ri, 1, ['-']); ok = isV(R2); }
        if (ok) out[i] = { c: M[t.c] };
      });
      // s between vowels -> z
      toks.forEach((t, i) => { if (isC(t) && t.c === 's' && isV(neighbour(toks, i, -1, ['-'])) && isV(neighbour(toks, i, 1, ['-']))) out[i] = { c: 'z' }; });
      return out;
    },
    // short a, o + l before a consonant -> au, ou; short u + l -> \u016b
    harLvoc(toks) {
      const out = toks.map(clone);
      for (let i = 1; i < out.length; i++) {
        const t = out[i]; if (!t || !isC(t) || t.c !== 'l') continue;
        const v = out[i - 1]; if (!v || !isV(v) || v.diph || v.long || !'aou'.includes(v.v)) continue;
        const R = neighbour(out.filter(Boolean), out.filter(Boolean).indexOf(t), 1, ['-']);
        if (!isC(R)) continue;
        out[i - 1] = v.v === 'u' ? { v: 'u', long: true } : { v: v.v + 'u', diph: true };
        out[i] = null;
      }
      return out.filter(Boolean);
    },
    // a short stressed a (first vowel of a compound member) before a single consonant + vowel -> \u0101
    harLengthA(toks) {
      const out = toks.map(clone);
      const firsts = parts(toks, ['-']).map(p => p.find(i => isV(toks[i]))).filter(i => i != null);
      for (const n of firsts) {
        const t = out[n]; if (t.long || t.diph || t.nasal || t.v !== 'a') continue;
        let j = n + 1; while (j < out.length && isB(out[j]) && out[j].b !== '-') j++;
        if (!isC(out[j])) continue;
        let k = j + 1; while (k < out.length && isB(out[k]) && out[k].b !== '-') k++;
        if (isV(out[k])) out[n] = { v: 'a', long: true };
      }
      return out;
    },
    // ---------- Old Tydish ----------
    // strong syllables: the 1st, 3rd, 5th... vowel of each compound member (endings and suffixes count)
    // r.v: from; r.to: to (short only)
    tydStressA(toks) {
      const out = toks.map(clone);
      for (const p of parts(toks, ['-'])) {
        const nucs = p.filter(i => isV(toks[i]));
        nucs.forEach((n, k) => { const t = out[n]; if (k % 2 === 0 && !t.long && !t.diph && !t.nasal && t.v === 'a') out[n] = { v: '\u0251', long: false }; });
      }
      return out;
    },
    // \u00f0 -> d after m, n; z elsewhere; then z -> s next to a voiceless consonant
    tydDh(toks) {
      let out = toks.map(clone);
      out.forEach((t, i) => { if (!isC(t) || t.c !== '\u00f0') return; const L = neighbour(out, i, -1, ['-']); out[i] = { c: isC(L) && 'mn'.includes(L.c) ? 'd' : 'z' }; });
      const VL = new Set(['p','t','k','f','\u03b8','s','x','h','\u0283','q','\u03c7']);
      const res = out.map(clone);
      out.forEach((t, i) => { if (!isC(t) || t.c !== 'z') return; const L = neighbour(out, i, -1, ['-']), R = neighbour(out, i, 1, ['-']); if ((isC(L) && VL.has(L.c)) || (isC(R) && VL.has(R.c))) res[i] = { c: 's' }; });
      return res;
    },
    // in a weak (even) syllable a short i or u takes the backness of the vowel before it; the reduced vowel (short e
    // outside the first syllable) is skipped. Back: \u0251 o u \u014d \u016b au; front: e i \u0113 \u012b ei
    tydHarmony(toks) {
      const out = toks.map(clone);
      for (const p of parts(toks, ['-'])) {
        const nucs = p.filter(i => isV(toks[i]));
        let prev = null;
        nucs.forEach((n, k) => {
          const t = out[n];
          if (k > 0 && t.v === 'e' && !t.long && !t.diph) return;   // schwa: transparent
          if (k % 2 === 1 && prev && !t.long && !t.diph && !t.nasal) {
            const back = prev.diph ? prev.v === 'au' : ['\u0251','o','u'].includes(prev.v);
            const front = prev.diph ? prev.v === 'ei' : ['e','i'].includes(prev.v);
            if (t.v === 'i' && back) out[n] = { v: 'u', long: false };
            else if (t.v === 'u' && front) out[n] = { v: 'i', long: false };
          }
          prev = out[n];
        });
      }
      return out;
    },
    // k -> q, x -> \u03c7 next to a back vowel \u0251 o u \u014d \u016b (after au too)
    tydQ(toks) {
      const out = toks.map(clone);
      const back = t => isV(t) && (t.diph ? false : ['\u0251','o','u'].includes(t.v));
      toks.forEach((t, i) => {
        if (!isC(t) || !(t.c === 'k' || t.c === 'x')) return;
        const L = neighbour(toks, i, -1, ['-']), R = neighbour(toks, i, 1, ['-']);
        if (back(L) || back(R) || (isV(L) && L.diph && L.v === 'au')) out[i] = { c: t.c === 'k' ? 'q' : '\u03c7' };
      });
      return out;
    },
    // i, u (short and long) -> \u025b, o (\u0113, \u014d) right next to q, \u03c7 or a uvular r (r after a back vowel, or r before a consonant or the end)
    tydSink(toks) {
      const out = toks.map(clone);
      const backV = t => isV(t) && (t.diph ? t.v === 'au' : ['a','\u0251','o','u'].includes(t.v));
      const uvR = i => { const L = neighbour(toks, i, -1, ['-']), R = neighbour(toks, i, 1, ['-']); if (backV(L)) return true; return !!(R.edge || isC(R)); };
      const uvular = (t, i) => isC(t) && (t.c === 'q' || t.c === '\u03c7' || (t.c === 'r' && uvR(i)));
      toks.forEach((t, i) => {
        if (!isV(t) || t.diph || t.nasal || !['i','u'].includes(t.v)) return;
        let a = i - 1; while (a >= 0 && isB(toks[a]) && toks[a].b !== '-') a--;
        let b = i + 1; while (b < toks.length && isB(toks[b]) && toks[b].b !== '-') b++;
        const hit = (a >= 0 && !isB(toks[a]) && uvular(toks[a], a)) || (b < toks.length && !isB(toks[b]) && uvular(toks[b], b));
        if (!hit) return;
        out[i] = t.v === 'i' ? (t.long ? { v: 'e', long: true } : { v: '\u025b', long: false }) : { v: 'o', long: !!t.long };
      });
      return out;
    },
    none(toks) { return toks; },
  };


  // ---------- Astapori Valyrian: the sound changes from High Valyrian, pronunciation and paradigms ----------
  const AST_L = 'āēīōūȳ', AST_S = 'aeiouy', AST_A = AST_L + AST_S;
  const astNuc = w => [...w.matchAll(/[āa][eo]|[iu](?![āēōaeo])|[āēīōūȳaeoy]/g)].map(m => ({ i: m.index, s: m[0], e: m.index + m[0].length }));
  // which vowel carries the High Valyrian stress (counted from the start)
  function astStress(w) {
    const n = astNuc(w); if (n.length < 3) return Math.max(0, n.length - 2);
    const p = n[n.length - 2], cl = w.slice(p.e, n[n.length - 1].i);
    const heavy = p.s.length > 1 || AST_L.includes(p.s) || (cl.length >= 2 && !/^([pbtdkgqv][rl]|gh|[^aeiou]h)$/.test(cl));
    return heavy ? n.length - 2 : n.length - 3;
  }
  const AST = {
    hloss: w => w.replace(/([āēīōūȳaeiouy])h(?=[āēīōūȳaeiouy])/g, '$1'),
    zj: w => w.replace(/^i(?=[aeouāēōū])/, 'j').replace(/z(?=[iī])/g, 'j'),
    aphesis: w => w.replace(/^[ie](?=[lrz][ūī])/, '').replace(/^ki(?=r)/, 'k'),
    swap(w, verb) {
      const n = astNuc(w); if (!n.length) return w; const m = n[astStress(w)], aft = w.slice(m.e);
      const to = { e: 'i', o: 'u', i: 'e', u: 'o' }[m.s]; if (!to) return w;
      if ((m.s === 'i' || m.s === 'u') && /^([mn]|(.)\2|j|r[ie])/.test(aft)) return w;
      if (verb && !/^n[dt]/.test(aft)) return w;
      return (w.slice(0, m.i) + to + aft).replace('ii', 'i');
    },
    soft1: w => [['s', 'z'], ['b', 'v'], ['d', 'dh'], ['g', 'gh']].reduce((a, [f, t]) => a.replace(new RegExp(`([${AST_A}])${f}(?=[${AST_A}])`, 'g'), '$1' + t), w),
    soft2: w => ['pb', 'td', 'kg', 'qg'].reduce((a, [f, t]) => a.replace(new RegExp(`([${AST_A}])${f}(?=[${AST_A}])`, 'g'), '$1' + t), w),
    st: w => w.replace(new RegExp(`([${AST_A}])s(?=t)`, 'g'), '$1'),
    meta: w => w.replace(/([ktp])s/g, 's$1'),
    ht: w => w.replace(/[kp]t/g, 'ht'),
    short: w => w.replace(/[āēīōūȳ]/g, c => AST_S[AST_L.indexOf(c)]).replace(/ñ/g, 'n').replace(/rh/g, 'r').replace(/vh/g, 'v').replace(/-/g, ''),
    fin: w => astNuc(w).length > 1 ? w.replace(/([aeiouy])[snt]$/, '$1') : w,
    ia: w => w.replace(/([^āēīōūȳaeiouy])i[ao]([snt]?)$/, '$1e$2').replace(/([lk])ia/g, '$1e'),
    adj: (w, verb, pos) => pos === 'adj' ? w.replace(/i?e$/, 'i') : w,
    ae: w => w.replace(/ae/g, 'e').replace(/ao/g, 'o'),
  };
  KINDS.ast = function (toks, r, flags) {
    let w = show(toks).replace(/x/g, 'kh'); const cap = w[0] && w[0] !== w[0].toLowerCase(); w = w.toLowerCase();
    const pos = flags.pos || '', verb = pos ? /^verb/.test(pos) : /(gon|gho|ghon)$/.test(w);
    let o = AST[r.op](w, verb, pos); if (cap) o = o[0].toUpperCase() + o.slice(1);
    return o === (cap ? w[0].toUpperCase() + w.slice(1) : w) ? toks : tokenize(o);
  };
  // pronunciation: stress on the last syllable but one, unless an accent marks another; r is a tap, j [ʒ], gh [ɣ], dh [ð]
  const AST_ACC = { 'á': 'a', 'é': 'e', 'í': 'i', 'ó': 'o', 'ú': 'u', 'ý': 'y' };
  const astPlain = w => w.replace(/[áéíóúý]/g, c => AST_ACC[c]);
  function astIpa(w, fin) {
    w = w.replace(/[’'-]/g, ''); const t = []; let acc = -1;
    const C = [['gh', 'ɣ'], ['dh', 'ð'], ['dj', 'dʒ'], ['th', 'θ'], ['sh', 'ʃ'], ['kh', 'x'], ['j', 'ʒ'], ['r', 'ɾ'], ['g', 'ɡ']];
    for (let i = 0; i < w.length;) {
      const a = AST_ACC[w[i]], c = a || w[i];
      if ('aeiouy'.includes(c)) {
        if (a) acc = t.length;
        if (c === 'a' && !a && /[eo]/.test(w[i + 1] || '')) { t.push({ v: w[i + 1] === 'e' ? 'aj' : 'aw' }); i += 2; continue; }
        t.push({ v: c }); i++; continue;
      }
      const m = C.find(([x]) => w.startsWith(x, i)), o = m ? m[0] : w[i];
      t.push({ c: m ? m[1] : w[i], o }); i += o.length;
    }
    t.forEach((x, k) => { const n = t[k + 1]; if (x.o === 'n' && n && /^(k|g|gh|kh)$/.test(n.o || '')) x.c = 'ŋ'; if (x.o === 'n' && n && n.o === 'q') x.c = 'ɴ'; });
    const vi = t.map((x, k) => x.v ? k : -1).filter(k => k >= 0); if (vi.length < 2) return t.map(x => x.v || x.c).join('');
    let at = acc >= 0 ? acc : vi[fin ? vi.length - 1 : vi.length - 2], b = at;
    if (b > 0 && t[b - 1].c) { b--; if (b > 0 && t[b - 1].c && /^[lr]$/.test(t[b].o) && /^(p|b|t|d|k|g|q|gh|dh|v|h)$/.test(t[b - 1].o)) b--; }
    if (b > 0 && !t.slice(0, b).some(x => x.v)) b = 0;
    return t.map((x, k) => (k === b ? 'ˈ' : '') + (x.v || x.c)).join('');
  }
  // Old Ghiscari: popped sounds, one sound per digraph, stress on the last syllable but one (a bare verb stem has none)
  const OGH_C = [['dj','d\u0292'],['dz','dz'],['ts','ts'],['sh','\u0283'],['kh','x'],['gh','\u0263'],['ng','\u014b'],['\u1e6d','t\u02bc'],['\u1e33','k\u02bc'],['q','q\u02bc'],['\u1e63','s\u02bc'],['\u1e25','\u0127'],['\u02bf','\u0295'],['g','\u0261'],['y','j']];
  function oghIpa(w) {
    w = w.replace(/-/g, ''); const t = [], L = { '\u0101': 'a', '\u012b': 'i', '\u016b': 'u' }, V = 'aiu\u0101\u012b\u016b', isV = c => !!c && V.includes(c);
    for (let i = 0; i < w.length;) {
      const c = w[i];
      if (isV(c)) { if (/^(aw|ay|iw|uy)$/.test(w.substr(i, 2)) && !isV(w[i + 2])) { t.push({ v: c + (w[i + 1] === 'y' ? 'j' : 'w') }); i += 2; } else { t.push({ v: L[c] ? L[c] + '\u02d0' : c }); i++; } continue; }
      if (w.startsWith('ddj', i)) { t.push({ c: 'd' }); i++; continue; }
      const m = OGH_C.find(([x]) => w.startsWith(x, i)); t.push({ c: m ? m[1] : c }); i += m ? m[0].length : 1;
    }
    t.forEach((x, k) => { const n = t[k + 1]; if (x.c && n && n.c === x.c && x.c.length > 1) x.c = x.c[0]; });
    const vi = t.map((x, k) => x.v ? k : -1).filter(k => k >= 0), out = b => t.map((x, k) => (k === b ? '\u02c8' : '') + (x.v || x.c)).join('');
    if (vi.length < 2 || !t[t.length - 1].v) return out(-1);
    const at = vi[vi.length - 2]; return out(at > 0 && t[at - 1].c ? at - 1 : at);
  }
  function oghParadigm(lang, base, cls, gender) {
    const slots = [], forms = {}, cap = base[0] !== base[0].toLowerCase(), up = f => cap ? f[0].toUpperCase() + f.slice(1) : f; if (/\s/.test(base)) return null;
    const put = (group, r, c, f, o) => { const id = [group, r, c].filter(Boolean).join('|'); slots.push(Object.assign({ id, group, row: r, col: c, label: [r, c, group].filter(Boolean).join(', ').toLowerCase() }, o)); forms[id] = up(f); };
    let note = ''; const w = base.toLowerCase(), P = ['I', 'you', 'he, she, it', 'we', 'you all', 'they'];
    if (cls === 'noun') {
      const u = /u$/.test(w), s = u ? w.slice(0, -1) : w, live = gender === 'liv', one = live ? 'One' : 'One or many', two = s + (u || /[wy]$/.test(s) ? 'un' : 'n');
      const rows = [['Subject', 'u', '\u012b', ''], ['Object', 'a', 'ay', ''], ['Possessor', 'i', 'ay', ''], ['To, for', 'i', 'ay', 'ta'], ['In, at', 'i', 'ay', 'na'], ['Together with', 'i', 'ay', 'ma'], ['By means of', 'i', 'ay', 'sa']];
      rows.forEach(([r, a, p, x]) => { put('', r, one, u ? s + a + x : s + x); if (live && u) put('', r, 'Several', s + p + x); put('', r, 'A pair', two + a + x); });
      note = live && !u ? 'It has no plural of its own: the verb, or a number, shows that there are several.' : live ? '' : 'Said twice, it means \u201call sorts of\u201d: \u27e6' + w + ' ' + w + '\u27e7.';
    } else if (cls === 'verb') {
      const s = w.replace(/-$/, ''), E = ['ani', '\u0101', 'ashu', 'anay', 'atu', 'ashunu'], g = isStart(s) ? '\u0294' : '';
      const six = (grp, c, st, o) => E.forEach((e, i) => put(grp, P[i], c, st + e, o)), all = (grp, st, o) => { six(grp, 'Plain', st, o); six(grp, 'Going on', st + 'il', o); six(grp, 'Finished', st + 'it', o); };
      all('Doing it', s); all('Making someone do it (sha-)', 'sha' + g + s, { fold: true }); all('Having it done to one (na-)', 'na' + g + s, { fold: true });
      note = 'Commands use the plain \u201cyou\u201d and \u201cyou all\u201d forms: \u27e6' + s + '\u0101\u27e7!, \u27e6' + s + 'atu\u27e7!';
    } else return null;
    return { slots, forms, frames: [], note, gendered: cls === 'noun', hv: true };
  }
  const isStart = s => /^[aiu\u0101\u012b\u016b]/.test(s);
  // ---------- Andalish: worked out from the Early Andalic form (c. 3,800 BC) of each word ----------
  // "-" in an early form marks the join of a worn compound; "*" marks the stressed vowel while the changes run
  const OAN_V = 'aeiou\u0101\u0113\u012b\u014d\u016b', OAN_LONG = '\u0101\u0113\u012b\u014d\u016b';
  function oanStress(w) {
    const v = []; for (let i = 0; i < w.length; i++) if (OAN_V.includes(w[i])) v.push(i);
    if (v.length < 3) return v.length ? v[0] : -1;
    const p = v[v.length - 2], gap = w.slice(p + 1, v[v.length - 1]).replace(/-/g, '');
    return OAN_LONG.includes(w[p]) || gap.length > 1 && !/^[pbtdkg][rl]$/.test(gap) ? p : v[v.length - 3];
  }
  const OAN_LEAN = { i: { 'a': '\u00e6', 'o': '\u0153', 'u': 'y', '\u0101': '\u01e3', '\u014d': '\u0113', '\u016b': '\u0233' }, a: { e: 'ea' }, o: { e: 'eo', i: 'io' } };
  const OAN = {
    shorten: w => { const k = w.indexOf('-'); if (k < 0) return w; return w.slice(0, k) + w.slice(k + 1).replace(/^(\*?)h/, '$1').replace(/[\u0101\u0113\u012b\u014d\u016b]/g, c => 'aeiou'[OAN_LONG.indexOf(c)]); },
    soften: w => w.replace(/([aeiou\u0101\u0113\u012b\u014d\u016b])([bdg])(?=\*?[aeiou\u0101\u0113\u012b\u014d\u016b])/g, (m, v, c) => v + { b: 'v', d: '\u00f0', g: '\u0263' }[c]),
    breathe: w => w.replace(/^s(?=[lrnw])/, 'h'),
    palatal: w => w.replace(/sk/g, '\u0283').replace(/kk(?=\*?[ei\u0113\u012b])/g, '\u02a7\u02a7').replace(/k(?=\*?[ei\u0113\u012b])/g, '\u02a7').replace(/[g\u0263](?=\*?[ei\u0113\u012b])/g, 'j'),
    finals: w => w.replace(/m$/, 'n').replace(/[td]$/, '\u00fe'),
    lean: w => { const i = w.indexOf('*'); if (i < 0) return w; const v = w[i + 1], b = w.slice(i + 2), n = [...b].find(c => OAN_V.includes(c)); if (!n) return w;
      const T = 'i\u012b'.includes(n) ? OAN_LEAN.i : 'a\u0101'.includes(n) ? OAN_LEAN.a : 'e\u0113'.includes(n) ? {} : OAN_LEAN.o; return w.slice(0, i + 1) + (T[v] || v) + b; },
    nloss: w => w.replace(/([aeiou])n(?=[s\u00fef])/g, (m, v) => ({ a: '\u014d', o: '\u014d', e: '\u0113', i: '\u012b', u: '\u016b' })[v]),
    ulos: w => w.replace(/su$/, 's'),
    // Northern dialect: only the row before i, then \u01e3 closes, then a last n is dropped (not in words of one syllable)
    leani: w => { const i = w.indexOf('*'), n = [...w.slice(i + 2)].find(c => OAN_V.includes(c)); return i >= 0 && n && 'i\u012b'.includes(n) ? OAN.lean(w) : w; },
    close: w => w.replace(/\u01e3/g, '\u0113'),
    ndrop: w => (w.match(/[aeiouy\u00e6\u0153\u0101\u01e3\u0113\u012b\u014d\u016b\u0233]/g) || []).length > 1 ? w.replace(/n$/, '') : w,
    // Southern dialect
    hloss: w => w.replace(/^h(?=[lrnw])/, ''),
    glide: w => w.replace(/([\u0283\u02a7j]\*?)[ei](?=[ao\u014d])/g, '$1').replace(/e(?=[ao\u014d])/g, 'i'),
    round: w => w.replace(/y/g, 'i').replace(/\u0233/g, '\u012b').replace(/\u0153/g, 'e'),
    // Hill dialect: the glides become single vowels, the soft g becomes w or j, and a long vowel in the last syllable shortens
    smooth: w => w.replace(/ea/g, '\u00e6').replace(/e\u014d/g, '\u0113').replace(/eo/g, '\u0153').replace(/io/g, 'y'),
    gliding: w => w.replace(/([aou\u0101\u014d\u016b])\u0263/g, '$1w').replace(/([eiy\u00e6\u0153\u0113\u012b\u0233\u01e3])\u0263/g, '$1j'),
    clip: w => { const v = [...w].map((c, i) => /[aeiouy\u00e6\u0153\u0101\u01e3\u0113\u012b\u014d\u016b\u0233]/.test(c) ? i : -1).filter(i => i >= 0); if (v.length < 2) return w; const i = v[v.length - 1], k = '\u0101\u01e3\u0113\u012b\u014d\u016b\u0233'.indexOf(w[i]); return k < 0 ? w : w.slice(0, i) + 'a\u00e6eiouy'[k] + w.slice(i + 1); },
    // Coastal dialect: the glides lose their first half, breath becomes f, and p t k are voiced between vowels
    open: w => w.replace(/ea/g, 'a').replace(/e\u014d/g, '\u014d').replace(/[ei]o/g, 'o'),
    foam: w => w.replace(/^h(?=[lr])/, 'f').replace(/^hw/, 'f').replace(/^hn/, 'n'),
    voice: w => w.replace(/([aeiouy\u00e6\u0153\u0101\u01e3\u0113\u012b\u014d\u016b\u0233])([ptk])(?=\*?[aeiouy\u00e6\u0153\u0101\u01e3\u0113\u012b\u014d\u016b\u0233])/g, (m, v, c) => v + { p: 'b', t: 'd', k: 'g' }[c]),
    // Velvet dialect: breath becomes k, the vowels after the stress darken, w becomes v, middle vowels drop, and the long i and u break
    harden: w => w.replace(/^h(?=[lrnw])/, 'k'),
    darken: w => { const i = w.indexOf('*'); return i < 0 ? w : w.slice(0, i + 2) + w.slice(i + 2).replace(/e/g, 'i').replace(/o/g, 'u'); },
    vee: w => w.replace(/(k?)w/g, (m, k) => k ? m : 'v'),
    midloss: w => w.replace(/(\*[aeiou\u0101\u0113\u012b\u014d\u016b][lrn])[aiu]([bdgptkv\u00f0\u0263msnlr])(?=[aeiou\u0101\u0113\u012b\u014d\u016b])/, (m, a, c) => a + ({ '\u00f0': 'd', '\u0263': 'g' }[c] || c)),
    breaking: w => w.replace(/\u012b/g, 'ei').replace(/\u016b/g, 'ou'),
  };
  // Coastal Andalish has a hard g between vowels too, so there the soft one keeps its own letter
  const oanSpell = (w, dia) => w.replace(/[*-]/g, '').replace(/\u0263/g, dia === 'C' ? '\u0263' : 'g').replace(/\u02a7\u02a7/g, 'tch').replace(/\u0283/g, 'sh').replace(/\u02a7/g, 'ch');
  const OAN_ALL = ['shorten', 'soften', 'breathe', 'palatal', 'finals', 'lean', 'nloss', 'ulos'];
  // H is Classical Andalish (2,850 BC). The dialects of 2,500 BC: I Hill, N Northern, S Flatland, C Coastal, V Velvet
  const OAN_OPS = { H: OAN_ALL, N: ['shorten', 'soften', 'breathe', 'palatal', 'finals', 'leani', 'close', 'ndrop'], S: ['shorten', 'soften', 'breathe', 'palatal', 'finals', 'lean', 'nloss', 'ulos', 'hloss', 'glide', 'round'],
    I: [...OAN_ALL, 'smooth', 'gliding', 'clip'], C: [...OAN_ALL, 'open', 'foam', 'voice'], V: ['shorten', 'soften', 'breathe', 'harden', 'darken', 'vee', 'midloss', 'breaking'] };
  const oanMark = w => { const s = oanStress(w); return s < 0 ? w : w.slice(0, s) + '*' + w.slice(s); };
  // a join that is worn down can move the stress, so it is found again once the join is gone
  const oanStep = (op, w) => op === 'shorten' ? (w.includes('-') ? oanMark(OAN.shorten(w.replace('*', ''))) : w) : OAN[op](w);
  const oan = (w, dia) => oanSpell((OAN_OPS[dia] || OAN_ALL).reduce((a, op) => oanStep(op, a), oanMark(w)), dia);
  // a change of another kind, added by hand in the rule editor
  function oanOther(r, w) { if (!r.engine) return w; try { return oanMark(show(KINDS[r.engine.kind](tokenize(w.replace('*', '')), r.engine, {}))); } catch (x) { return w; } }
  function oanApply(word, rules, opts) {
    const cap = !!word[0] && word[0] !== word[0].toLowerCase(), up = f => cap && f ? f[0].toUpperCase() + f.slice(1) : f, steps = [];
    const dia = rules.some(r => r.engine?.op === 'voice') ? 'C' : ''; let w = oanMark(word.normalize('NFC').toLowerCase());
    rules.forEach((r, ri) => { if (opts.after != null && r.date != null && r.date <= opts.after) return;
      const n = r.engine?.kind === 'oan' ? oanStep(r.engine.op, w) : oanOther(r, w); if (n !== w) { const b = up(oanSpell(w, dia)), a = up(oanSpell(n, dia)); if (a !== b) steps.push({ id: r.id, name: r.name, before: b, after: a, ri }); w = n; } });
    const f = up(oanSpell(w, dia)); return { form: f, plain: f, steps, flags: {} };
  }
  const OAN_C = [['tch', 't\u02d0\u0283'], ['ch', 't\u0283'], ['sh', '\u0283'], ['\u00fe', '\u03b8']], OAN_START = { hl: 'l\u0325', hr: 'r\u0325', hn: 'n\u0325', hw: '\u028d' };
  function oanIpa(w, sys) {
    const vale = /^(eva|egu|rgu|eta|opo)$/.test(sys);
    const t = [], hy = /-/.test(w), M = { '\u0101': 'a\u02d0', '\u01e3': '\u00e6\u02d0', '\u0113': 'e\u02d0', '\u012b': 'i\u02d0', '\u014d': 'o\u02d0', '\u016b': 'u\u02d0', '\u0233': 'y\u02d0' }, G = { ia: 'i\u032fa', 'i\u014d': 'i\u032fo\u02d0', ea: 'e\u032fa', eo: 'e\u032fo', io: 'i\u032fo', 'e\u014d': 'e\u032fo\u02d0' }, isV = c => !!c && /[aeiouy\u00e6\u0153\u0101\u01e3\u0113\u012b\u014d\u016b\u0233]/.test(c);
    for (let i = 0; i < w.length;) {
      const c = w[i], two = w.substr(i, 2);
      if (c === '-') { i++; continue; }
      if (sys === 'vel' && (two === 'ei' || two === 'ou')) { t.push({ v: two + '\u032f', long: true }); i += 2; continue; }
      if (sys === 'egu' && /^[aeio\u00e6\u0153y]u$/.test(two) && w[i + 2] && !isV(w[i + 2])) { t.push({ v: c + 'u\u032f', long: true }); i += 2; continue; }
      if (G[two] && !vale) { t.push({ v: G[two], long: two[1] === '\u014d' }); i += 2; continue; }
      if (isV(c)) { t.push({ v: M[c] || c, long: !!M[c] }); i++; continue; }
      if (i === 0 && OAN_START[two]) { t.push({ c: OAN_START[two] }); i += 2; continue; }
      const m = OAN_C.find(([x]) => w.startsWith(x, i)); if (m) { t.push({ c: m[1], heavy: m[0] === 'tch' }); i += m[0].length; continue; }
      t.push({ c: c === 'g' ? (sys !== 'coa' && !vale && isV(w[i - 1]) && isV(w[i + 1]) ? '\u0263' : '\u0261') : c }); i++;
    }
    const vi = t.map((x, k) => x.v ? k : -1).filter(k => k >= 0), out = b => t.map((x, k) => (k === b ? '\u02c8' : '') + (x.v || x.c)).join('');
    if (hy) return w.replace(/[^-]+/g, () => out(-1)); if (vi.length < 2) return out(-1);
    // "among the ..." (-os) lost a last vowel, so its stress is counted as if that vowel were still there
    // (in the hills "-os" also comes from an old long -\u014ds, and only a leaned vowel shows which it was)
    const lost = /os$/.test(w) && vi.length > 2 && sys !== 'vel' && !vale && (sys !== 'hil' || /^[\u00e6\u0153y]$/.test(t[vi[vi.length - 2]].v)), V2 = lost ? [...vi, t.length] : vi, p = V2[V2.length - 2], gap = t.slice(p + 1, V2[V2.length - 1]).filter(x => x.c);
    const heavy = t[p].long || gap.some(x => x.heavy) || gap.length > 1 && !(gap.length === 2 && /^[pbtdk\u0261]$/.test(gap[0].c) && /^[rl]$/.test(gap[1].c));
    let at = sys === 'rgu' ? vi[0] : V2.length < 3 || heavy ? (V2.length < 3 ? vi[0] : p) : V2[V2.length - 3], b = at;
    if (at === vi[0]) b = 0; else if (t[b - 1].c) { b--; if (t[b - 1].c && /^[rl]$/.test(t[b].c) && /^[pbtdk\u0261]$/.test(t[b - 1].c)) b--; }
    return out(b);
  }
  const OAN_N = { f: ['a', 'e', 'am', 'es', '\u0113', '\u014d', 'i', 'ar', 'ar', 'ans', '\u0101rum', 'abis', 'abis', 'asu'], m: ['or', 'e', 'om', 'is', 'u', '\u0113', 'i', 'i', 'i', 'ons', '\u014drum', 'obis', 'obis', 'osu'], n: ['e', 'e', 'e', 'is', 'u', '\u0113', 'i', 'a', 'a', 'a', '\u014drum', 'obis', 'obis', 'osu'], 4: ['', '', 'em', 'es', '\u012b', 'e', 'i', 'er', 'er', 'ens', '\u014drum', 'ibis', 'ibis', 'isu'] };
  OAN_N['4n'] = OAN_N[4].map((x, i) => i === 2 ? '' : i > 6 && i < 10 ? 'a' : x); OAN_N['4e'] = OAN_N[4].map((x, i) => i < 2 ? 'e' : x);
  const OAN_CASE = ['Nominative', 'Vocative', 'Accusative', 'Genitive', 'Dative', 'Ablative', 'Locative'];
  const OAN_T = { Present: ['o', 'es', 'ed', 'emen', 'ete', 'ond'], 'Past, ongoing': ['adam', 'adas', 'adad', 'adamen', 'adate', 'adand'], Future: ['\u0113bo', '\u0113bes', '\u0113bed', '\u0113bemen', '\u0113bete', '\u0113bond'] };
  const OAN_TA = { Present: ['\u014d', '\u0101s', 'ad', '\u0101men', '\u0101te', 'and'], 'Past, ongoing': ['\u0101dam', '\u0101das', '\u0101dad', '\u0101damen', '\u0101date', '\u0101dand'], Future: ['\u0101bo', '\u0101bes', '\u0101bed', '\u0101bemen', '\u0101bete', '\u0101bond'] };
  const OAN_VOT = ['\u012bm', '\u012bs', '\u012bd', '\u012bmen', '\u012bte', '\u012bnd'], OAN_VOTP = ['\u012bmor', '\u012bsor', '\u012bdor', '\u012bmenor', '\u012btor', '\u012bndor'];
  const OAN_PF = { 'Past, finished': ['i', 'is', 'id', 'imen', 'ite', '\u0113r'], 'Had done': ['eram', 'eras', 'erad', 'eramen', 'erate', 'erand'] };
  const OAN_BE = { Present: ['h\u0113m', 'h\u0113s', 'h\u0113d', 'h\u0113men', 'h\u0113te', 'hond'], Past: ['falam', 'falas', 'falad', 'falamen', 'falate', 'faland'], Future: ['h\u0113bo', 'h\u0113bes', 'h\u0113bed', 'h\u0113bemen', 'h\u0113bete', 'h\u0113bond'], Votive: ['h\u012bm', 'h\u012bs', 'h\u012bd', 'h\u012bmen', 'h\u012bte', 'h\u012bnd'] };
  const OAN_SHIFT = { e: '\u0101', '\u0113': '\u0101', '\u014d': '\u0101', a: '\u014d', '\u0101': '\u014d', i: '\u0113', '\u012b': '\u0113', o: '\u016b', u: '\u016b', '\u016b': '\u016b' };
  // base: {stem, infl, pre} from the entry, or an early form typed by hand ("fōlam", "slera")
  function oanParadigm(lang, base, cls, gender) {
    let stem, k, pre = '', form = '';
    if (typeof base === 'object') { stem = base.stem; k = base.infl; pre = base.pre || ''; form = base.form || ''; }
    else { const b = base.toLowerCase(); if (/\s/.test(b)) return null; form = base;
      if (cls === 'verb') { stem = b.replace(/am$/, ''); k = 'v'; if (stem === b) return null; }
      else if (cls === 'adj') { stem = b.replace(/or$/, ''); k = 'a'; if (stem === b) return null; }
      else if (cls === 'noun') { const g = gender === 'f' ? 'a' : gender === 'n' ? 'e' : 'or'; k = gender === 'f' || gender === 'n' ? gender : 'm'; stem = b.endsWith(g) ? b.slice(0, -g.length) : b; if (stem === b) k = '4'; }
      else return null; }
    const dia = lang?.morphology?.dialect || 'H', slots = [], forms = {}, cap = !!form[0] && form[0] !== form[0].toLowerCase();
    // for the future the Northern dialect says "want to sail", the Flatland one "have to sail" and the Coastal one "go to sail"; the Flatland one has no locative, only an ablative for "in" and "from"
    const HELP = { N: ['remo', 'remes', 'remed', 'rememen', 'remete', 'remond'], S: ['garo', 'gares', 'gared', 'garemen', 'garete', 'garond'], C: ['umo', 'umes', 'umed', 'umemen', 'umete', 'umond'] }[dia], G3 = dia === 'C' ? OAN_G3.slice(0, 2) : OAN_G3;
    const put = (group, r, c, f, label, o) => { if (dia === 'S' && r === 'Locative') return; const id = [group, r, c].filter(Boolean).join('|'); if (dia === 'S' && r === 'Ablative') label = label.replace('ablative', 'ablative (in, from)'); f = f.split(' ').map(x => oan(x, dia)).join(' '); slots.push(Object.assign({ id, group, row: r, col: c, label }, o)); forms[id] = cap ? f[0].toUpperCase() + f.slice(1) : f; };
    let note = '';
    if (k === 'be') {
      const P = ['I', 'you', 'he, she, it', 'we', 'you (plural)', 'they'];
      for (const [t, F] of Object.entries(OAN_BE)) F.forEach((f, i) => put('', P[i], t, HELP && t === 'Future' ? 'h\u0113dam ' + HELP[i] : f, `${t.toLowerCase()}, \u201c${P[i]}\u201d`));
      put('Other forms', 'Infinitive', '', 'h\u0113dam', 'infinitive'); note = 'Its past comes from a different root, like English \u201cbe\u201d and \u201cwas\u201d.';
    } else if (k === 'pro') { base.cells.forEach((f, i) => { if (f) put('', ['Nominative', 'Accusative', 'Genitive', 'Dative', 'Ablative', 'Locative'][i], '', f, ['nominative', 'accusative', 'genitive', 'dative', 'ablative', 'locative'][i]); });
    } else if (OAN_N[k]) {
      const E = OAN_N[k]; OAN_CASE.forEach((c, i) => { if (base.only !== 'pl') put('', c, 'One', stem + E[i], c.toLowerCase() + ' singular'); if (base.only !== 'sg') put('', c, 'Many', stem + E[i + 7], c.toLowerCase() + ' plural'); });
      // the Velvet dialect has grown three more cases, from "mal", "ol" and "tur" joined to the ablative or the accusative
      if (dia === 'V') [['One', 0, 'sg', 'singular'], ['Many', 7, 'pl', 'plural']].forEach(([c, at, num, l]) => { if (base.only && base.only !== num) return; const ab = E[at + 5];
        put('', 'With', c, stem + ab + 'mal', '\u201cwith\u201d case, ' + l); put('', 'Without', c, stem + (ab === 'e' ? 'ol' : /[\u0113\u014d]$/.test(ab) ? ab + 'l' : ab + 'ol'), '\u201cwithout\u201d case, ' + l); put('', 'Across', c, stem + E[at + 2].replace(/m$/, 'n') + 'tur', '\u201cacross\u201d case, ' + l); });
    } else if (k === 'a') {
      const G = G3;
      [['One', 0, 'sg'], ['Many', 7, 'pl']].forEach(([grp, at, num]) => { if (base.only && base.only !== num) return; OAN_CASE.forEach((c, i) => G.forEach(([g, gn]) => put(grp, c, gn, stem + OAN_N[g][i + at], `${c.toLowerCase()} ${num === 'sg' ? 'singular' : 'plural'}, ${gn.toLowerCase()}`))); });
      if (base.grade) { const c0 = stem === 'wen' ? 's\u014db' : stem; [['ir', 'Greater (-ir-)', 'comparative'], ['il', 'Greatest (-il-)', 'superlative']].forEach(([s, r, l]) => G.forEach(([g, gn]) => put('Comparing', r, gn, c0 + s + OAN_N[g][0], l + ', ' + gn.toLowerCase()))); put('Adverb', 'How', '', stem + '\u0113', 'adverb'); }
    } else if (k === 'v' || k === 'va') {
      const a = k === 'va', T = a ? OAN_TA : OAN_T, P = ['I', 'you', 'he, she, it', 'we', 'you (plural)', 'they'], root = stem.slice(pre.length);
      let fin; if (a) fin = stem + '\u0101s'; else if (root === 'um') fin = pre + 's\u014dr'; else { const i = [...root].findIndex(c => OAN_SHIFT[c]); if (i < 0) return null; fin = pre + root.slice(0, i) + OAN_SHIFT[root[i]] + root.slice(i + 1); }
      const six = (grp, t, st, F, o) => F.forEach((e, i) => put(grp, P[i], t, st + e, `${(grp === 'Having it done to one' ? 'passive ' : '') + t.toLowerCase()}, \u201c${P[i]}\u201d`, o));
      six('Doing it', 'Present', stem, T.Present); six('Doing it', 'Past, ongoing', stem, T['Past, ongoing']);
      if (dia === 'I') { // "has seen" is what people say; the old finished past belongs to stories and songs
        const d = stem + (a ? 'ate' : 'ete') + ' gar'; six('Doing it', 'Past, finished', d, OAN_T.Present); six('Doing it', 'Had done', d, OAN_T['Past, ongoing']); six('Doing it', 'Past, in stories', fin, OAN_PF['Past, finished']);
        note = 'In \u201chas done\u201d, the \u201cdone\u201d half matches the thing it is done to. It is shown here in the neuter, which is also used when there is no such thing.';
      } else for (const [t, F] of Object.entries(OAN_PF)) six('Doing it', t, fin, F);
      if (HELP) HELP.forEach((x, i) => put('Doing it', P[i], 'Future', stem + 'am ' + x, `future, \u201c${P[i]}\u201d`)); else six('Doing it', 'Future', stem, T.Future); six('Doing it', 'Votive', stem, OAN_VOT); six('Doing it', 'If only', fin, OAN_VOT);
      const O = { fold: true }, pas = F => F.map(x => x.replace(/[aeio\u014d]$/, '') + 'or');
      ['Present', 'Past, ongoing', ...(HELP ? [] : ['Future'])].forEach(t => six('Having it done to one', t, stem, pas(T[t]), O)); six('Having it done to one', 'Votive', stem, OAN_VOTP, O);
      const X = 'Other forms', done = stem + (a ? 'at' : 'et');
      put(X, 'Infinitive', '', stem + 'am', 'infinitive'); put(X, 'Command', '', stem + (a ? '\u0101' : 'e'), 'command to one'); put(X, 'Command to several', '', stem + (a ? '\u0101te' : 'ete'), 'command to several');
      [['Doing', stem + 'end', 'participle, \u201cdoing\u201d'], ['Done', done, 'participle, \u201cdone\u201d'], ['Owed', stem + '\u0113n', 'participle, \u201cowed\u201d']].forEach(([r, s, l]) => G3.forEach(([g, gn]) => put('Forms that decline', r, gn, s + OAN_N[g][0], l + ', ' + gn.toLowerCase())));
    } else return null;
    return { slots, forms, frames: [], note, gendered: false, hv: true };
  }
  const OAN_G3 = [['m', 'Masculine'], ['f', 'Feminine'], ['n', 'Neuter']];
  KINDS.oan = toks => toks;
  // ---------- Dothraki: Proto-Plains changes, sound, and every form of a word ----------
  const DOT_V = 'aeiou\u0268\u0259';
  const dotVowels = w => (w.match(/[aeiou\u0268\u0259]/g) || []).length;
  const DOT = {
    fuse: w => w.replace(/t\u0283h/g, '\u0283').replace(/ph/g, 'f').replace(/th/g, '\u03b8').replace(/[kq]h/g, 'x'),
    moh: w => w.replace(/^([mnr])\u0259h/, '$1h'),
    je: w => w.replace(/([aeiou])j\u0259/g, '$1e'),
    lh: w => w.replace(/\u026c/g, '\u03b8'),
    yod: w => w.replace(/([\u0283\u0292])j/g, '$1'),
    ql: w => w.replace(/q[r\u027e]/g, 'ql'),
    u: w => w.replace(/u/g, 'o'),
    last: w => dotVowels(w) > 2 ? w.replace(/[\u0268\u0259]$/, '') : w,
    mid: w => w.replace(/\u0268/g, 'i').replace(/\u0259/g, 'e'),
    gamma: w => w.replace(/\u0263\u0263/g, 'w').replace(/^\u0263/, 'j').replace(/([aeiou\u0268\u0259])\u0263/g, '$1'),
    pb: w => w.replace(/p/g, 'f').replace(/b/g, 'v'),
  }; // the moved stress and the rolled r are heard, not written
  const dotSpell = w => w.replace(/j/g, 'y').replace(/t\u0283/g, 'ch').replace(/d\u0292/g, 'j').replace(/\u0283/g, 'sh').replace(/\u0292/g, 'zh').replace(/\u03b8/g, 'th').replace(/x/g, 'kh').replace(/\u027e/g, 'r').replace(/chch/g, 'cch').replace(/shsh/g, 'ssh').replace(/thth/g, 'tth').replace(/zhzh/g, 'zzh').replace(/khkh/g, 'kkh');
  function dotApply(word, rules, opts) {
    // a Proto-Plains word keeps its own letters (j is the y sound there) until the last step
    let w = word.normalize('NFC').toLowerCase().replace(/[-+=]/g, ''); const steps = [];
    rules.forEach((r, ri) => { if (!r.engine || opts && opts.after != null && r.date != null && r.date <= opts.after) return; let n = w; if (r.engine.kind === 'dot') n = DOT[r.engine.op] ? DOT[r.engine.op](w) : w; else try { n = show(KINDS[r.engine.kind](tokenize(w), r.engine, {})); } catch (x) {}
      if (n !== w) { steps.push({ id: r.id, name: r.name, before: w, after: n, ri }); w = n; } });
    const f = dotSpell(w); return { form: f, plain: f, steps, flags: {} };
  }
  KINDS.dot = toks => toks;
  // spelling to sounds; stress: a last consonant draws it to the last vowel, a closed syllable before a last vowel holds it, otherwise the first vowel
  const DOT_L = [['cch', 't', 't\u0283'], ['ssh', '\u0283', '\u0283'], ['tth', '\u03b8', '\u03b8'], ['zzh', '\u0292', '\u0292'], ['kkh', 'x', 'x'], ['jj', 'd', 'd\u0292'], ['ch', 't\u0283'], ['sh', '\u0283'], ['th', '\u03b8'], ['zh', '\u0292'], ['kh', 'x'], ['j', 'd\u0292'], ['y', 'j'], ['g', '\u0261']];
  function dotIpa(w, stress) {
    const at = stress && stress[w]; w = w.normalize('NFD').replace(/[^a-z-]/g, ''); if (/^-|-$/.test(w)) stress = null;
    const hy = /^-|-$/.test(w); w = w.replace(/-/g, ''); const t = [];
    for (let i = 0; i < w.length;) { const m = i && w.slice(i) === 'tthi' && /^(aka|ori|qaza|zhinda)$/.test(w.slice(0, i)) ? ['t', 't'] : DOT_L.find(([x]) => w.startsWith(x, i)); if (m) { m.slice(1).forEach(c => t.push(c)); i += m[0].length; } else t.push(w[i++]); }
    const isV = c => /^[aeiou]$/.test(c || ''), v = t.map((c, i) => isV(c) ? i : -1).filter(i => i >= 0); let s = -1;
    if (v.length > 1 && !hy) { const l = v[v.length - 1], p = v[v.length - 2]; s = at != null && v[at] != null ? v[at] : l < t.length - 1 ? l : v.length > 2 && /(.)\1eya$|(cch|ssh|tth|zzh|kkh)eya$/.test(w) ? v[v.length - 3] : l - p > 2 ? p : v[0]; }
    const out = t.map((c, i) => c === 'r' ? (i === 0 && t[1] !== 'h' || i === t.length - 1 || t[i - 1] === 'r' || t[i + 1] === 'r' ? 'r' : '\u027e') : t[i - 1] === 'q' ? ({ a: '\u0251', e: '\u025b', i: 'e', o: '\u0254' }[c] || c) : c);
    if (s >= 0) { let b = s; if (s === v[0]) { b = 0; } else if (!isV(t[b - 1])) { b--; if (/^[rl]$/.test(t[b]) && /^[tdk\u0261]$/.test(t[b - 1]) && isV(t[b - 2])) b--; } out[b] = '\u02c8' + out[b]; }
    return out.join('');
  }
  const DOT_C = ['Nominative', 'Accusative', 'Genitive', 'Allative', 'Ablative'], DOT_P = ['I', 'you', 'he, she, it', 'we', 'you (plural)', 'they'];
  const dotV = s => /[aeio]$/.test(s), dotBad = s => /([bdfghjklmnpqrstvwyz])\1$|(cch|ssh|tth|zzh|kkh)$|[wgq]$|[bdfghjklmnpqrstvwyz][wrly]$/.test(s);
  // the accusative of an inanimate noun where nothing is recorded: the last vowel falls, or is e where the bare stem could not end a word
  function dotAcc(b) { if (!dotV(b)) return b; const s = b.slice(0, -1); if (/([bdfghjklmnpqrstvwyz])\1$/.test(s) && !/(cch|ssh|tth|zzh|kkh)$/.test(s)) return s.slice(0, -1); if (/ssh$/.test(s)) return s.slice(0, -3) + 'sh'; return dotBad(s) ? s + 'e' : s; }
  function dotParadigm(lang, base, cls, gender) {
    const e = typeof base === 'object' ? base : { form: base, gender }, w0 = e.form; if (!w0 || /[\s'\u2019-]/.test(w0)) return null;
    const cap = w0[0] !== w0[0].toLowerCase(), b = w0.toLowerCase(), slots = [], forms = {}; let note = '';
    const put = (group, r, c, f, label, o) => { if (f == null) return; const id = [group, r, c].filter(Boolean).join('|'); slots.push(Object.assign({ id, group, row: r, col: c, label }, o)); forms[id] = cap ? f[0].toUpperCase() + f.slice(1) : f; };
    if (e.cells) { const n = e.cells.length > 1 ? ['One', 'Many'] : ['']; DOT_C.forEach((c, i) => n.forEach((h, k) => put('', c, h, e.cells[k][i], c.toLowerCase() + (h ? k ? ' plural' : ' singular' : '')))); return { slots, forms, frames: [], note, gendered: false, hv: true }; }
    const near = x => x && x.slice(0, Math.max(1, x.length - 3)) === b.slice(0, Math.max(1, x.length - 3)) ? x : null; // a recorded form is left out once the word is renamed
    if (cls === 'noun') {
      const g = e.gender || gender, acc = near(e.acc);
      const ani = grp => { const V = dotV(b), y = /[aeio]i$/.test(b), st = V ? b : b, S = V ? 's' : '';
        const one = [b, acc || (y ? b.slice(0, -1) + 'y' : st) + (acc ? '' : 'es'), st + S + 'i', st + S + 'aan', st + S + 'oon'], many = [st + S + 'i', V ? (y ? b.slice(0, -1) + 'y' : st) + 'es' : st + 'is', st + S + 'i', st + S + 'ea', st + S + 'oa'];
        DOT_C.forEach((c, i) => { put(grp, c, 'One', one[i], c.toLowerCase() + ' singular'); put(grp, c, 'Many', many[i], c.toLowerCase() + ' plural'); }); };
      const ina = grp => { const s = dotV(b) ? b.slice(0, -1) : b; [b, acc || dotAcc(b), s + 'i', s + 'aan', s + 'oon'].forEach((f, i) => put(grp, DOT_C[i], '', f, DOT_C[i].toLowerCase())); };
      if (g === 'ani') { ani(''); note = acc ? 'The accusative is recorded.' : ''; }
      else if (g === 'ina') { ina(''); note = 'An inanimate noun has one set of forms for one thing or many.' + (acc ? ' Its accusative is recorded.' : dotV(b) ? ' No source records its accusative, so that form is worked out from the usual pattern.' : ''); }
      else if (!cap) { ani('If animate'); ina('If inanimate'); note = 'No source says which kind of noun this is, so both sets are shown.'; }
      else return null;
    } else if (cls === 'verb') {
      if (!/at$/.test(b)) return null; const rec = near(e.past); let s, past;
      if (b === 'tat') { s = 't'; past = 'et'; }
      else if (rec) { past = rec; s = b === rec + 'lat' && dotV(rec) ? rec : b === rec + 'at' ? rec : /[aeio]lat$/.test(b) && !/l$/.test(rec) ? b.slice(0, -3) : b.slice(0, -2); }
      else { s = /[aeio]lat$/.test(b) ? b.slice(0, -3) : b.slice(0, -2); past = dotV(s) ? s : dotBad(s) ? s + 'e' : s; }
      const V = dotV(s), n = V ? s.slice(0, -1) + 'o' : s + 'o', six = V ? ['k', 'e', 'e', 'ki', 'e', 'e'].map(x => s + x) : ['ak', 'i', 'a', 'aki', 'i', 'i'].map(x => s + x);
      const no = V ? [n + 'k', s + 'o', s + 'o', n + 'ki', s + 'o', s + 'o'] : ['ok', 'i', 'o', 'oki', 'i', 'i'].map(x => s + x);
      const fv = /^[aeio]/.test(b), F = 'Statements', N = 'With vos, \u201cnot\u201d', irr = b === 'tat';
      const odd = !!rec && rec !== s && rec !== s + 'e' && !irr; const P2 = odd ? [past, past, past] : V ? [past, past, past, s + 'sh', s + 'sh', s + 'sh'] : [past, past, past, (irr ? past : s) + 'ish', (irr ? past : s) + 'ish', (irr ? past : s) + 'ish'];
      const N2 = irr ? [] : [n, n, n, n + 'sh', n + 'sh', n + 'sh'];
      [[F, 'Present', six], [F, 'Past', P2], [F, 'Future', six.map(x => (fv ? 'v' : 'a') + x)], [N, 'Present', no], [N, 'Past', N2], [N, 'Future', no.map(x => (fv ? 'v' : 'o') + x)]].forEach(([g, t, f]) => f.forEach((x, i) => put(g, DOT_P[i], t, x, `${g === N ? 'negative ' : ''}${t.toLowerCase()}, \u201c${DOT_P[i]}\u201d`)));
      const X = 'Other forms';
      [['Command', V ? s + 's' : s + 'as', n + 's'], ['Command, formal', V ? s : s + 'i', n], ['Let \u2026, may \u2026', b + 'es', null], ['Participle (old-fashioned)', V ? s + 'y' : s + 'ay', n + 'y']].forEach(([r, x, y]) => { put(X, r, 'Yes', x, r.toLowerCase()); put(X, r, 'Not', y, 'negative ' + r.toLowerCase()); });
      note = irr || odd ? 'An irregular verb: its past is ' + past + '.' + (odd ? ' No source records its plural.' : '') : !rec && /[aeio]lat$/.test(b) ? 'No source records its past, so its stem is taken to end in a vowel, as in most verbs in -lat.' : '';
    } else if (cls === 'adj') {
      const V = dotV(b), vo = /^[aeio]/.test(b), A = vo ? 'as' : 'a', O = vo ? 'os' : 'o', an = V ? 'n' : 'an';
      if (!V) { put('With a noun', 'Subject', 'One', b, 'nominative singular'); put('With a noun', 'Subject', 'Many', b + 'i', 'plural'); put('With a noun', 'Any other case', 'One', b + 'a', 'singular, not the subject'); put('With a noun', 'Any other case', 'Many', b + 'i', 'plural'); }
      [['More', A + b + an], ['Most', A + b + an + 'az'], ['Not', O + b], ['Less', O + b + an], ['Least', A + b + an + 'oz']].forEach(([r, f]) => put('Comparing', r, '', f, { More: 'comparative', Most: 'superlative', Not: 'negative', Less: '\u201cless\u201d', Least: '\u201cleast\u201d' }[r]));
      if (V) note = 'It ends in a vowel, so it never changes to match its noun.';
    } else return null;
    return { slots, forms, frames: [], note, gendered: false, hv: true };
  }
  // ---------- Proto-Plains: sound and every form of a word ----------
  const PPL_V = /[aeiou\u0268\u0259]/;
  // stress: the last vowel if a consonant ends the word, otherwise the last vowel but one
  function pplIpa(w) {
    w = w.normalize('NFC'); if (/^-|-$/.test(w)) return w.replace(/-/g, '').replace(/g/g, '\u0261').replace(/r/g, '\u027e');
    const t = w.match(/t\u0283|d\u0292|[^\s]/g) || [], v = t.map((c, i) => PPL_V.test(c) ? i : -1).filter(i => i >= 0);
    const o = t.map((c, i) => c === 'r' ? (t[i - 1] === 'r' || t[i + 1] === 'r' ? 'r' : '\u027e') : c === 'g' ? '\u0261' : c);
    if (v.length > 1) { const s = v[v.length - 1] < t.length - 1 ? v[v.length - 1] : v[v.length - 2]; let b = s;
      if (s === v[0]) b = 0; else { const p = v[v.indexOf(s) - 1]; b = Math.max(p + 1, s - 1); if (b > p + 1 && (t[s - 1] === 'h' && /^(p|t|k|q|t\u0283)$/.test(t[s - 2]) || /^[r\u027elw]$/.test(t[s - 1]) && /^[ptkqbdg\u026c]$/.test(t[s - 2]))) b--; }
      o[b] = '\u02c8' + o[b]; }
    return o.join('');
  }
  const pplBad = s => /[wgq]$|[^aeiou\u0268\u0259][wr\u027elj]$/.test(s), pplBare = s => pplBad(s) && !/(.)\1$/.test(s) ? s + '\u0259' : s.replace(/(t\u0283|d\u0292|[^aeiou])\1$/, '$1');
  const PPL_C = ['Nominative', 'Partitive', 'Accusative', 'Genitive', 'Allative', 'Ablative'];
  function pplParadigm(lang, base, cls, gender) {
    const e = typeof base === 'object' ? base : { form: base, gender }, b = e.form; if (!b || /[\s-]/.test(b)) return null;
    const slots = [], forms = {}; let note = '';
    const put = (group, r, c, f, label) => { if (f == null) return; const id = [group, r, c].filter(Boolean).join('|'); slots.push({ id, group, row: r, col: c, label }); forms[id] = f; };
    const V = PPL_V.test(b.slice(-1));
    if (e.cells) { PPL_C.forEach((c, i) => put('', c, '', e.cells[0][i], c.toLowerCase())); return { slots, forms, frames: [], note: 'The nominative is recorded. The other cases are worked out from Lhazareen.', gendered: false, hv: true }; }
    if (cls === 'noun') {
      const g = e.gender || gender, worn = /[\u0268\u0259]$/.test(b) && dotVowels(b) > 2;
      const ani = grp => { const L2 = V && !worn, st = worn ? b.slice(0, -1) : b, S = L2 ? 's' : '', G = L2 ? '\u0263' : '';
        const one = [b, st + G + 'a', st + G + '\u0259s', st + S + 'i', st + S + 'a\u0263an', st + S + 'o\u0263on'], many = [st + S + 'i', st + G + 'i', st + G + 'is', st + S + 'i', st + S + 'e\u0263a', st + S + 'u\u0263a'];
        PPL_C.forEach((c, i) => { put(grp, c, 'One', one[i], c.toLowerCase() + ' singular'); put(grp, c, 'Many', many[i], c.toLowerCase() + ' plural'); }); };
      const ina = grp => { const st = V ? b.slice(0, -1) : b; [b, st + 'a', V ? pplBare(st) : b, st + 'i', st + 'a\u0263an', st + 'o\u0263on'].forEach((f, i) => put(grp, PPL_C[i], '', f, PPL_C[i].toLowerCase())); };
      if (g === 'ani') ani(''); else if (g === 'ina') { ina(''); note = 'An inanimate noun has one set of forms for one thing or many.'; }
      else { ani('If animate'); ina('If inanimate'); note = 'Nobody knows which kind of noun this is, so both sets are shown.'; }
    } else if (cls === 'verb') {
      if (!/at\u0259$/.test(b)) return null; const s = e.root || b.slice(0, -3), W = PPL_V.test(s.slice(-1)), n = W ? s.slice(0, -1) + 'o' : s + 'o', fv = PPL_V.test(b[0]);
      const P2 = ['I', 'you', 'he, she, it', 'we', 'you (plural)', 'they'], F = 'Statements', N = '\u201cNot\u201d';
      const six = W ? ['k', 'j', 'j\u0259', 'ki', 'ji', 'ji'].map(x => s + x) : ['ak', 'aj', 'a', 'aki', 'aji', 'i'].map(x => s + x);
      const no = W ? ['k', 'j', 'j\u0259', 'ki', 'ji', 'ji'].map(x => n + x) : ['ok', 'oj', 'o', 'oki', 'oji', 'i'].map(x => s + x), past = W ? s : pplBare(s), pl = s + (W ? '\u0283' : 'i\u0283');
      [[F, 'Present', six], [F, 'Past', [past, past, past, pl, pl, pl]], [N, 'Present', no], [N, 'Past', [n, n, n, n + '\u0283', n + '\u0283', n + '\u0283']]].forEach(([g, t, f]) => f.forEach((x, i) => put(g, P2[i], t, x, `${g === N ? 'negative ' : ''}${t.toLowerCase()}, \u201c${P2[i]}\u201d`)));
      P2.forEach((r, i) => { put('Future', r, 'Yes', 'haw ' + six[i], `future, \u201c${r}\u201d`); put('Future', r, 'Not', 'haw ' + (fv ? no[i] : 'vo ' + six[i]), `negative future, \u201c${r}\u201d`); });
      const X = 'Other forms';
      [['Command', W ? s + 's' : s + 'as', n + 's'], ['Participle', W ? s + 'j' : s + 'aj', n + 'j'], ['Let \u2026, may \u2026', b + 's', null]].forEach(([r, x, y]) => { put(X, r, 'Yes', x, r.toLowerCase()); put(X, r, 'Not', y, 'negative ' + r.toLowerCase()); });
      note = 'The participle and the \u201clet\u201d form are worked out from Dothraki. The other endings are recorded.';
    } else if (cls === 'adj') {
      const vo = PPL_V.test(b[0]), A = vo ? 'as' : 'a', O = vo ? 'os' : 'o', an = V ? 'n' : 'an';
      if (!V) { put('With a noun', 'Subject', 'One', b, 'nominative singular'); put('With a noun', 'Subject', 'Many', b + 'i', 'plural'); put('With a noun', 'Any other case', 'One', b + 'a', 'singular, not the subject'); put('With a noun', 'Any other case', 'Many', b + 'i', 'plural'); }
      else note = 'It ends in a vowel, so it never changes to match its noun.';
      [['More', A + b + an], ['Most', A + b + an + 'az'], ['Not', O + b], ['Less', O + b + an], ['Least', A + b + an + 'oz']].forEach(([r, f]) => put('Comparing', r, '', f, r.toLowerCase()));
    } else return null;
    return { slots, forms, frames: [], note, gendered: false, hv: true };
  }
  // ---------- Classical Rhoynish (rho): its changes from Old Rhoynish, its sound, and every form of a word ----------
  // inside, one letter stands for one sound: S sh, K kh, G gh, X qh, H the breathed l, R the breathed r, E the throaty catch
  const RHO_IN = [['qqh', 'XX'], ['kkh', 'KK'], ['ggh', 'GG'], ['ssh', 'SS'], ['sh', 'S'], ['kh', 'K'], ['gh', 'G'], ['qh', 'X'], ['hl', 'H'], ['rh', 'R'], ['\u02bf', 'E'], ["'", '']];
  const rhoEnc = w => { const s = w.normalize('NFC').toLowerCase(); let o = ''; for (let i = 0; i < s.length;) { const p = RHO_IN.find(x => s.startsWith(x[0], i)); o += p ? p[1] : s[i]; i += p ? p[0].length : 1; } return o; };
  const RHO_OUT = { S: 'sh', K: 'kh', G: 'gh', X: 'qh', H: 'hl', R: 'rh', E: '\u02bf' };
  const rhoDec = w => w.replace(/n(?=[gGh])/g, "n'").replace(/([rskgqtdzlm])(?=h)/g, "$1'").replace(/([SKGX])\1/g, (m, c) => RHO_OUT[c][0] + RHO_OUT[c]).replace(/[SKGXHRE]/g, c => RHO_OUT[c]);
  const RHO_V = 'aeiou\u0101\u0113\u012b\u014d\u016b', RHO_L = { a: '\u0101', e: '\u0113', i: '\u012b', o: '\u014d', u: '\u016b' }, rhoV = c => !!c && RHO_V.includes(c), rhoC = c => !!c && !rhoV(c), rhoT = c => !!c && 'XKGq'.includes(c), rhoLong = c => '\u0101\u0113\u012b\u014d\u016b'.includes(c);
  const rhoMap = f => w => { let o = ''; for (let i = 0; i < w.length; i++) { const r = f(w[i], i, w); if (Array.isArray(r)) { o += r[0]; i += r[1]; } else o += r; } return o; };
  const RHO = {
    ayin: w => w.replace(/([aiu])E/g, (m, v) => RHO_L[v]).replace(/E/g, ''),
    breath: w => w.replace(/sl/g, 'H').replace(/sr/g, 'R'),
    oy: w => w.replace(/\u0101(?=[yh])/g, 'o'),
    glide: rhoMap((c, i, w) => (w[i + 1] === 'y' || w[i + 1] === 'w') && !rhoV(w[i + 2]) && ({ ay: '\u0113', iy: '\u012b', uy: '\u016b', aw: '\u014d' })[c + w[i + 1]] ? [({ ay: '\u0113', iy: '\u012b', uy: '\u016b', aw: '\u014d' })[c + w[i + 1]], 1] : c),
    rise: rhoMap((c, i, w) => c === '\u0101' && !/[XKGq]/.test(w.slice(0, i)) && !/[rR]/.test(w[i - 1] || '') && !/[rRXKGq]/.test(w[i + 1] || '') ? '\u0113' : c),
    el: rhoMap((c, i, w) => c === 'a' && w[i + 1] === 'l' && !rhoV(w[i + 2]) ? 'e' : c),
    fem: w => /at$/.test(w) ? w.slice(0, -2) + (rhoT(w[w.length - 3]) ? 'a' : 'e') : w,
    drop: w => { for (let i = 2; i < w.length - 2; i++) if (w[i] === 'i' && rhoC(w[i - 1]) && rhoV(w[i - 2]) && rhoC(w[i + 1]) && w[i + 1] !== 'y' && rhoV(w[i + 2])) { w = w.slice(0, i) + w.slice(i + 1); i--; }
      return rhoMap((c, i, s) => c === 'i' && s[i + 1] === 'y' && rhoC(s[i + 2]) ? ['\u012b', 1] : c)(w); },
    split: w => { const a = w[w.length - 2], b = w[w.length - 1]; return rhoC(a) && rhoC(b) && a !== b ? w.slice(0, -1) + (b === 'r' ? 'a' : 'i') + b : w; },
  };
  KINDS.rho = toks => toks;
  const RHO_ALL = Object.keys(RHO), rhoCap = (s, w) => s && s[0] !== s[0].toLowerCase() ? w[0].toUpperCase() + w.slice(1) : w;
  const rhoEach = (w, f) => String(w).normalize('NFC').split(/([ -])/).map(x => !x || x === ' ' || x === '-' ? x : f(x)).join('');
  const rhoSay = w => rhoEach(w, x => rhoCap(x, rhoDec(RHO_ALL.reduce((a, k) => RHO[k](a), rhoEnc(x)))));
  function rhoApply(word, rules, opts) {
    const steps = []; let w = String(word).normalize('NFC').trim(); const parts = w.split(/([ -])/).map(x => /^[ -]?$/.test(x) ? x : { x, a: rhoEnc(x) }), show = () => parts.map(p => p.x ? rhoCap(p.x, rhoDec(p.a)) : p).join('');
    rules.forEach((r, ri) => {
      if (!r.engine || opts && opts.after != null && r.date != null && r.date <= opts.after || !RHO[r.engine.op]) return;
      parts.forEach(p => { if (p.x) p.a = RHO[r.engine.op](p.a); }); const n = show(); if (n !== w) steps.push({ id: r.id, name: r.name, before: w, after: n, ri }); w = n;
    });
    return { form: w, plain: w, steps, flags: {}, tokens: [] };
  }
  const RHO_IPA = { S: '\u0283', K: 'x', G: '\u0263', X: '\u03c7', H: 'l\u0325', R: 'r\u0325', E: '\u0295', y: 'j', g: '\u0261' };
  function rhoIpa(word) {
    if (/[ -]/.test(word)) return word.split(/([ -])/).map(x => x === ' ' ? ' ' : x === '-' ? '' : x ? rhoIpa(x) : '').join('');
    const w = rhoEnc(word.replace(/-/g, '')), vi = [...w].map((c, i) => rhoV(c) ? i : -1).filter(i => i >= 0), n = vi.length; let at = -1;
    // a syllable starts with the last consonant before its vowel, or the last two if the second is r or l and a third stands before them
    const st = vi.map((v, k) => { if (!k) return 0; const p = vi[k - 1]; return v - p === 1 ? v : v - p > 3 && 'rl'.includes(w[v - 1]) ? v - 2 : v - 1; });
    if (n > 1) {
      const end = w.slice(vi[n - 1]), pen = w.slice(vi[n - 2], st[n - 1]);
      const k = end.length > 2 || end.length === 2 && rhoLong(end[0]) ? n - 1 : n === 2 || rhoLong(pen[0]) || pen.length > 1 ? n - 2 : n - 3; at = st[k];
    }
    return [...w].map((c, i) => (i === at ? '\u02c8' : '') + (c === 'r' ? (w[i - 1] === 'r' || w[i + 1] === 'r' ? 'r' : '\u027e') : rhoLong(c) ? c.normalize('NFD')[0] + '\u02d0' : RHO_IPA[c] || c)).join('');
  }
  // the seven endings serve for owners and for doers
  const RHO_P = ['I', 'you', 'he', 'she', 'we', 'you (plural)', 'they'], RHO_OWN = ['my', 'your', 'his', 'her', 'our', 'your (plural)', 'their'], RHO_E = ['im', 'as', '', 'u', 'im\u0101', 'as\u0101', '\u016bn'];
  function rhoParadigm(lang, base, cls) {
    const e = typeof base === 'object' ? base : { form: base }; if (!e.early || rhoSay(e.early) !== e.form) return null; // a word changed or added by hand has no table
    const slots = [], forms = {}, put = (group, r, c, f, label, o) => { const id = [group, r, c].filter(Boolean).join('|'); slots.push(Object.assign({ id, group, row: r, col: c, label }, o)); forms[id] = f; }; let note = '';
    if (cls === 'noun') {
      const own = (col, b, num) => { put('', 'Plain', col, rhoSay(b), num); RHO_OWN.forEach((p, i) => put('', p, col, rhoSay(b + (i === 2 ? 'i' : RHO_E[i])), `${num}, \u201c${p}\u201d`)); put('', 'Before a describing word', col, rhoSay(b + 'an'), num + ', joined with -an'); };
      own('One', e.early, 'one'); if (e.woman) own('One woman', e.woman, 'one woman'); if (e.many) own('Several', e.many, 'several');
      if (/at$/.test(e.early)) note = 'The old -at comes back before an ending.';
    } else if (cls === 'verb') {
      const g = e.going; if (!g) return null; const T = [['Done', '', e.early, 'done'], ['Going on', '', g, 'going on'], ['Had done', 'qel ', e.early, 'had done'], ['Was doing', 'qel ', g, 'was doing'], ['Will do', 'dan ', g, 'will do']];
      T.forEach(([c, pre, b, l]) => { RHO_P.forEach((p, i) => put('Doing it', p, c, pre + rhoSay(b + RHO_E[i]), `${l}, \u201c${p}\u201d`)); });
      if (e.undergo) [['Done', e.undergo[0], 'was done'], ['Going on', e.undergo[1], 'is being done']].forEach(([c, b, l]) => RHO_P.forEach((p, i) => put('Having it done to one', p, c, rhoSay(b + RHO_E[i]), `${l}, \u201c${p}\u201d`, { fold: true })));
      put('Commands', 'To one', '', rhoSay(g + 'a'), 'command to one'); put('Commands', 'To several', '', rhoSay(g + 'as\u0101'), 'command to several'); put('Commands', '\u201cDon\u2019t\u201d, to one', '', '\u014dl ' + rhoSay(g + 'as'), 'command not to'); put('Commands', '\u201cMay he \u2026\u201d', '', 'h\u0113n ' + rhoSay(g), 'wish');
    } else if (cls === 'adj') {
      const f = rhoSay(e.early + 'at'); put('', 'Masculine', '', e.form, 'masculine'); put('', 'Feminine, and every plural', '', f, 'feminine and plural');
      [['More than \u2026', e.form + ' qel', f + ' qel'], ['Less than \u2026', e.form + ' dan', f + ' dan'], ['Most', 'n\u012b ' + e.form, 'n\u012b ' + f]].forEach(([r, a, b]) => { put('Comparing', r, 'Masculine', a, r.toLowerCase() + ' masculine'); put('Comparing', r, 'Feminine, plural', b, r.toLowerCase() + ' feminine'); });
    } else return null;
    return { slots, forms, frames: [], note, gendered: false, hv: true };
  }
  // end of Classical Rhoynish
  // ---------- Lhazareen: its changes from Proto-Plains, its sound, and every form of a word ----------
  // inside, one letter stands for one sound: c t\u0283, J d\u0292, S \u0283, Z \u0292, L \u026c, M \u026e, G \u0263, P T Q K the puffed p t t\u0283 k, D dz, 0 \u0259, 1 \u0268; stressed vowels carry an accent (2 and 3 are stressed 0 and 1)
  const LZ_P = 'aeiou01\u00e4\u00f6\u00fc', LZ_A = '\u00e1\u00e9\u00ed\u00f3\u00fa23\u00e2\u00f4\u00fb', LZ_V = LZ_P + LZ_A, lzUn = c => { const i = LZ_A.indexOf(c); return i < 0 ? c : LZ_P[i]; }, lzSt = c => LZ_A[LZ_P.indexOf(c)] || c;
  const lzFr = c => ({ a: '\u00e4', o: '\u00f6', u: '\u00fc', '\u00e1': '\u00e2', '\u00f3': '\u00f4', '\u00fa': '\u00fb' })[c] || c, lzRe = (s, f) => new RegExp(s.replace(/V/g, `[${LZ_V}]`).replace(/X/g, `[^${LZ_V}]`), f || 'g');
  const LHZ_IN = [['t\u0283', 'c'], ['d\u0292', 'J'], ['\u0283', 'S'], ['\u0292', 'Z'], ['\u026c', 'L'], ['\u026e', 'M'], ['\u0263', 'G'], ['\u027e', 'r'], ['\u0259', '0'], ['\u0268', '1']];
  const lhzEnc = w => LHZ_IN.reduce((s, [a, b]) => s.split(a).join(b), w.normalize('NFC'));
  const lhzDec = w => [...w].map(c => ({ P: 'p\u02b0', T: 't\u02b0', K: 'k\u02b0', Q: 't\u0283\u02b0', D: 'dz' })[lzUn(c)] || (LHZ_IN.find(p => p[1] === lzUn(c)) || [lzUn(c)])[0]).join('');
  const lhzAcc = w => { const t = [...w], v = t.map((c, i) => LZ_P.includes(c) ? i : -1).filter(i => i >= 0); if (!v.length) return w; const i = !LZ_P.includes(t[t.length - 1]) || v.length < 2 ? v[v.length - 1] : v[v.length - 2]; t[i] = lzSt(t[i]); return t.join(''); };
  const lzVoice = { s: 'z', S: 'Z', L: 'M', x: 'G', f: 'v' }, lzHard = { b: 'p', d: 't', D: 'C', J: 'c', g: 'k', z: 's', Z: 'S', v: 'f', M: 'L' };
  const lzTwice = f => w => { let p; do { p = w; w = f(w); } while (p !== w); return w; };
  const LHZ = {
    breath: w => w.replace(/([ptkc])h/g, (m, a) => ({ p: 'P', t: 'T', k: 'K', c: 'Q' })[a]),
    umlaut: w => w.replace(lzRe('^(X*)([aou\u00e1\u00f3\u00fa])(?=X+[i\u00ed])', ''), (m, a, b) => a + lzFr(b)),
    gg: w => w.replace(/gg/g, 'dg'),
    'break': w => w.replace(/dg/g, 'dig').replace(/rl/g, 'ril').replace(/([ptkqbdgcJszSZLxGfvhmnPTKQ])([rlw])/g, '$1i$2'),
    aa: w => w.replace(lzRe('([a\u00e1])(X+)([e\u00e9])((?!G)X+)(?=[a\u00e102])'), (m, a, b, c, d) => a + b + (c === 'e' ? 'a' : '\u00e1') + d),
    'long': w => w.replace(lzRe('(X)\\1'), '$1'),
    soft: w => w.replace(/d(?=[i\u00ede\u00e9])/g, 'D').replace(/g(?=[i\u00ede\u00e9])/g, 'J'),
    dull: w => w.replace(lzRe('([0123])G(V)'), (m, a, b) => '0123'.includes(b) ? (/[23]/.test(a + b) ? '\u00e1' : 'a') : /[23]/.test(a) ? lzSt(b) : b),
    schwa: w => w.replace(lzRe('0(?=s|X+[i\u00ed])'), 'e').replace(lzRe('2(?=s|X+[i\u00ed])'), '\u00e9').replace(/0/g, 'a').replace(/2/g, '\u00e1'),
    q: w => w.replace(/q/g, 'k'),
    syn: w => w.replace(/e(j[aou\u00e1\u00f3\u00fa02])/g, '$1'),
    melt: w => w.replace(/([e\u00e9])j([i\u00ede\u00e9])/g, (m, a, b) => /[i\u00ed]/.test(b) ? 'i' + (a === '\u00e9' ? '\u00ed' : b) : a + b).replace(/([e\u00e9])j(?=[a\u00e102])/g, '$1').replace(/l(?=j)/g, 'w').replace(/m(?=j)/g, 'n'),
    w: w => w.replace(/v/g, 'w'),
    voice: w => w.replace(lzRe('(V)([sSLxf])(?=V)'), (m, a, b) => a + lzVoice[b]),
    last: w => w.replace(/[hxj]$/, ''),
    gam: lzTwice(w => w.replace(lzRe('(V)G(?=(V))'), (m, a, b) => lzUn(a) === lzUn(b) || 'eui\u00fc'.includes(lzUn(a)) && lzUn(b) === 'a' ? a : m)),
    harm: (w, o) => { if (!o.k || !o.front) return w; const t = [...w], v = t.map((c, i) => LZ_V.includes(c) ? i : -1).filter(i => i >= 0); v.slice(-o.k).forEach(i => { if (i === t.length - 1 && !LZ_V.includes(t[i - 1]) && lzUn(t[i]) === 'a') return; t[i] = lzFr(t[i]); }); return t.join(''); },
    i: w => w.replace(/1$/, '').replace(/1/g, 'i').replace(/3/g, '\u00ed'),
    hard: w => w.replace(/[bdDJgzZvM]$/, c => lzHard[c]),
  }, LHZ_ORD = Object.keys(LHZ);
  const LHZ_OUT = { c: 'ch', J: 'j', S: 'sh', Z: 'zh', M: 'zlh', L: 'lh', G: 'gh', P: 'ph', T: 'th', Q: 'chh', K: 'kh', C: 'ts', D: 'dz', j: 'y' }, lhzHeard = new Map();
  function lhzOut(w, fell) {
    const t = [...w], v = t.map((c, i) => LZ_V.includes(c) ? i : -1).filter(i => i >= 0), s = t.findIndex(c => LZ_A.includes(c)), show = fell && v.length > 1 && s === t.length - 1;
    let f = t.map((c, i) => LHZ_OUT[c] || (LZ_A.includes(c) && !show ? lzUn(c) : c)).join('');
    if (s >= 0 && v.length > 1) lhzHeard.set(f, v.indexOf(s)); return f; // which vowel is stressed, for the sound of forms with a slipped-in i
  }
  // old: a Proto-Plains word, or stem+ending; o.skip: changes that a noun undoes to keep the vowels of its dictionary form
  function lhzRun(old, o = {}, steps, rules) {
    let [st, en] = old.normalize('NFC').split('+'); if (en == null) { const m = /^(.*[^aeiou\u0268\u0259])(at\u0259|ak\u0259)$/.exec(st); if (m && /[aeiou\u0268\u0259]/.test(m[1])) { st = m[1]; en = m[2]; } else en = ''; }
    const s = lhzEnc(st), e = lhzEnc(en), rv = [...s].filter(c => LZ_P.includes(c)), q = { k: [...e].filter(c => LZ_P.includes(c)).length }; q.front = /j$/.test(s) || /[ei\u00e4\u00f6\u00fc]/.test(rv[rv.length - 1] || '');
    let w = lhzAcc(s + e), fell = false; const go = (op, r, ri) => { if (o.skip && o.skip.includes(op)) return; const n = LHZ[op](w, q); if (op === 'umlaut' && n !== w && rv.length === 1) q.front = true; if (op === 'last' && n !== w) fell = true; if (n !== w) { if (steps) steps.push({ id: r.id, name: r.name, before: lhzDec(w), after: lhzDec(n), ri, op }); w = n; } };
    if (rules) rules.forEach((r, ri) => { if (r.engine && r.engine.kind === 'lhz' && LHZ[r.engine.op]) go(r.engine.op, r, ri); }); else LHZ_ORD.forEach(op => go(op));
    return lhzOut(w, fell);
  }
  function lhzApply(word, rules, opts) {
    const steps = [], live = opts && opts.after != null ? rules.map(r => r.date != null && r.date <= opts.after ? {} : r) : rules; const f = lhzRun(word.toLowerCase().replace(/[-=]/g, ''), {}, steps, live); return { form: f, plain: f, steps, flags: {} };
  }
  KINDS.lhz = toks => toks;
  const LHZ_L = [['zlh', '\u026e'], ['chh', 't\u0283\u02b0'], ['tsh', 'ts\u02b0'], ['ph', 'p\u02b0'], ['th', 't\u02b0'], ['kh', 'k\u02b0'], ['ch', 't\u0283'], ['ts', 'ts'], ['dz', 'dz'], ['lh', '\u026c'], ['sh', '\u0283'], ['zh', '\u0292'], ['gh', '\u0263'], ['ny', '\u0272'], ['j', 'd\u0292'], ['y', 'j'], ['g', '\u0261'], ['r', '\u027e'], ['a', '\u0251'], ['\u00e4', '\u00e6'], ['\u00f6', '\u00f8'], ['\u00fc', 'y']];
  // the stressed vowel is high, or falling where a last h, x or y was lost after it (written with an accent)
  function lhzIpa(w, stress) {
    w = w.normalize('NFC').toLowerCase().replace(/\u2019/g, ''); const hy = /^-|-$/.test(w), key = w; w = w.replace(/-/g, ''); const t = []; let fall = -1;
    for (let i = 0; i < w.length;) { let c = w[i]; const u = lzUn(c); if (LZ_A.includes(c)) { fall = t.length; } const m = LHZ_L.find(([x]) => (u + w.slice(i + 1)).startsWith(x)); t.push(m ? m[1] : u); i += m ? m[0].length : 1; }
    const isV = c => /^[\u0251eiou\u00e6\u00f8y]$/.test(c || ''), v = t.map((c, i) => isV(c) ? i : -1).filter(i => i >= 0);
    let s = fall; if (s < 0 && v.length) { const l = v[v.length - 1], p = v[v.length - 2], at = stress && stress[key] != null ? stress[key] : lhzHeard.get(key); s = at != null && v[at] != null ? v[at] : v.length < 2 || l < t.length - 1 ? l : p; }
    const o = t.slice(); if (hy) return o.join('').replace(/([\u0251eiou\u00e6\u00f8y])\1/g, '$1\u02d0');
    if (s >= 0) { if (v.length > 1) { let b = s; if (isV(t[s - 1]) && t[s - 1] === t[s]) b--; if (b > 0 && !isV(t[b - 1])) b--; if (s === v[0]) b = 0; o[s] += fall >= 0 ? '\u0302' : '\u0301'; o[b] = '\u02c8' + o[b]; } else if (fall >= 0) o[s] += '\u0302'; }
    return o.join('').replace(/([\u0251eiou\u00e6\u00f8y])(\u02c8?)\1(\u0301|\u0302)/g, '$2$1$3\u02d0').replace(/([\u0251eiou\u00e6\u00f8y])(\u0301|\u0302)?\1/g, '$1$2\u02d0');
  }
  const lhzBack = w => [...w.normalize('NFC')].map(lzUn).join('').replace(/zlh/g, '\u026c').replace(/chh/g, 't\u0283h').replace(/ch/g, 't\u0283').replace(/lh/g, '\u026c').replace(/sh/g, '\u0283').replace(/zh/g, '\u0292').replace(/gh/g, '\u0263').replace(/dz/g, 'd').replace(/y/g, '\u0001').replace(/j/g, 'd\u0292').replace(/\u0001/g, 'j');
  function lhzParadigm(lang, base, cls, gender) {
    const e = typeof base === 'object' ? base : { form: base, gender }, b = e.form; if (!b || /[\s-]/.test(b)) return null;
    const slots = [], forms = {}, C = PPL_C, V0 = /[aeiou\u0268\u0259]$/; let note = '';
    const put = (group, r, c, f, label) => { if (f == null) return; const id = [group, r, c].filter(Boolean).join('|'); slots.push({ id, group, row: r, col: c, label }); forms[id] = f; };
    if (e.cells) { const n = e.cells.length > 1 ? ['One', 'Many'] : ['']; C.forEach((c, i) => n.forEach((h, k) => put('', c, h, e.cells[k][i], c.toLowerCase() + (h ? k ? ' plural' : ' singular' : '')))); return { slots, forms, frames: [], note: 'Every form here is recorded.', gendered: false, hv: true }; }
    let old = e.old && lhzRun(e.old) === b ? e.old : lhzBack(b); const st0 = []; lhzRun(old, {}, st0, LHZ_ORD.map(op => ({ engine: { kind: 'lhz', op } }))); const did = op => st0.some(s => s.op === op);
    // nouns and adjectives keep the vowels of the dictionary form all through
    const keep = s => { if (did('umlaut')) s = s.replace(/^([^aeiou\u0268\u0259]*)([aou])/, (m, a, c) => a + lzFr(c)); if (did('aa')) s = s.replace(/(a[^aeiou\u0268\u0259]+)e/, '$1a'); return s; }, N = (s, x) => lhzRun(s + '+' + x, { skip: old === e.old ? ['umlaut', 'aa'] : ['umlaut', 'aa', 'melt'] });
    if (cls === 'noun') {
      const dullEnd = /[\u0268\u0259]$/.test(old), V = V0.test(old) && !dullEnd && e.cl !== 'ina', s = keep(V || !V0.test(old) ? old : old.slice(0, -1));
      const one = V ? ['\u0263a', '\u0263\u0259s', 'si', 'sa\u0263an', 'so\u0263on'] : ['a', '\u0259s', 'i', 'a\u0263an', 'o\u0263on'], many = V ? ['si', '\u0263i', '\u0263is', '\u0283i', 'se\u0263a', 'su\u0263a'] : ['i', 'i', 'is', 'i\u0283i', 'e\u0263a', 'u\u0263a'];
      C.forEach((c, i) => { put('', c, 'One', i ? N(s, one[i - 1]) : b, c.toLowerCase() + ' singular'); put('', c, 'Many', N(s, many[i]), c.toLowerCase() + ' plural'); });
      note = 'Worked out from the noun tables that are recorded.';
    } else if (cls === 'verb') {
      const r = e.root || (/at\u0259$/.test(old) ? old.slice(0, -3) : null); if (!r) return null; const W = V0.test(r), n = W ? r.slice(0, -1) + 'o' : null, R = x => lhzRun(r + (W ? '' : '+') + x), Rn = x => W ? lhzRun(n + x) : lhzRun(r + '+o' + x), fv = /^[aeiou\u0268\u0259]/.test(r);
      const six = (W ? ['k', 'j', 'j\u0259', 'ki', 'ji', 'ji'] : ['ak', 'aj', 'a', 'aki', 'aji', 'i']).map(R), no = W ? ['k', 'j', 'j\u0259', 'ki', 'ji', 'ji'].map(Rn) : [...['k', 'j', '', 'ki', 'ji'].map(Rn), six[5]];
      const past = lhzRun(W ? r : pplBare(r)), pl = R(W ? '\u0283' : 'i\u0283'), P2 = ['I', 'you', 'he, she, it', 'we', 'you (several)', 'they'], F = 'Statements', X = '\u201cNot\u201d';
      const fut = (x, h) => { const at = lhzHeard.get(x), f = h + x; if (at != null) lhzHeard.set(f, at + (h === 'hawo' ? 2 : 1)); else lhzHeard.set(f, h === 'hawo' ? 2 : 1); return f; };
      [[F, 'Present', six], [F, 'Past', [past, past, past, pl, pl, pl]], [X, 'Present', no], [X, 'Past', [Rn(''), Rn(''), Rn(''), Rn('\u0283'), Rn('\u0283'), Rn('\u0283')]], ['Future', '', six.map(x => fut(x, fv ? 'haw' : 'ha'))], ['Future, \u201cnot\u201d', '', fv ? no.map(x => fut(x, 'haw')) : six.map(x => fut(x, 'hawo'))]].forEach(([g, t, f]) => f.forEach((x, i) => put(g, P2[i], t, x, `${/not/i.test(g) ? 'negative ' : ''}${t ? t.toLowerCase() : 'future'}, \u201c${P2[i]}\u201d`)));
      [['Command', R(W ? 's' : 'as'), Rn('s')], ['Participle', R(W ? 'j' : 'aj'), Rn('j')], ['Let \u2026, may \u2026', lhzRun(r + (W ? 'l' : '') + '+at\u0259s'), null]].forEach(([q, x, y]) => { put('Other forms', q, 'Yes', x, q.toLowerCase()); put('Other forms', q, 'Not', y, 'negative ' + q.toLowerCase()); });
      note = 'No Lhazareen verb is recorded. These are the endings of Proto-Plains run through the changes. The past shows one or several but not who, so the pronoun always follows it.';
    } else if (cls === 'adj') {
      const s = keep(/[\u0268\u0259]$/.test(old) ? old.slice(0, -1) + '\u0259' : old), vo = /^[aeiou\u0268\u0259\u00e4\u00f6\u00fc]/.test(s), A = vo ? 'as' : 'a', O = vo ? 'os' : 'o', V = V0.test(s), an = V ? 'n' : 'an', go = x => lhzRun(x, { skip: ['umlaut', 'aa'] });
      const row = (r, x, l) => { const v = V0.test(x), f = v ? [x, x, x] : [x, x + 'a', x + 'i']; ['Subject', 'Any other case', 'Many'].forEach((c, i) => put('', r, c, r === 'Plain' && !i ? b : go(f[i]), l + ', ' + c.toLowerCase())); };
      row('Plain', s, 'plain'); row('More', A + s + an, 'more'); row('Most', A + s + an + 'az', 'most'); row('Less', O + s + an, 'less'); row('Least', A + s + an + 'oz', 'least'); row('Not', O + s, 'not');
      note = V ? 'It ends in a vowel, so its plain form never changes.' : '';
    } else return null;
    return { slots, forms, frames: [], note, gendered: false, hv: true };
  }
  const AST_P = ['I', 'you', 'he, she, it', 'we', 'you (pl.)', 'they'];
  // the plural of a noun: from the language's list, or by its ending and gender
  function astPlural(w, gender, M) {
    const P = M.plural || {}, k = w + '|' + (gender || ''); if (k in P) return P[k]; if (w in P) return P[w];
    if (/a$/.test(w)) return w.slice(0, -1) + 'i';
    if (/o$/.test(w)) return gender === 'ter' ? w.slice(0, -1) + 'a' : w + 's';
    if (/[eiy]$/.test(w)) return w + 's';
    const r = /^(.+)[aeiouy]r$/.exec(w); if (r) return r[1].replace(/dh$/, 'd') + 'ri';
    return /u$/.test(w) ? w : w + 'i';
  }
  function astParadigm(lang, base, cls, gender) {
    const M = lang.morphology, slots = [], forms = {}; if (/\s/.test(base)) return null;
    const cap = base[0] !== base[0].toLowerCase(), up = f => cap ? f[0].toUpperCase() + f.slice(1) : f, acc = base.toLowerCase(); base = astPlain(acc);
    const put = (group, r, c, f, o) => { const id = [group, r, c].filter(Boolean).join('|'); slots.push(Object.assign({ id, group, row: r, col: c, label: [r, c, group].filter(Boolean).join(', ').toLowerCase() }, o)); forms[id] = f; };
    const N = M.notes || {}; let note = '';
    if (cls === 'noun') {
      const pl = astPlural(base, gender, M), v = f => /^[aeiouy]/.test(f), ter = gender === 'ter';
      const sg = up(acc), P = pl && up(pl);
      const the = ter ? (v(base) ? 'v’' + sg : 'vi ' + sg) : (v(base) ? 'j’' + sg : 'ji ' + sg), a = v(base) ? 'm’' + sg : 'me ' + sg;
      const row = (r, s, p) => { put('', r, 'Singular', s); if (P && p) put('', r, 'Plural', p); };
      row('Plain', sg, P); row('“the”', the, P && (v(pl) ? 'p’' + P : 'po ' + P)); row('“a”', a);
      row('“of the”', v(base) ? 'ez ' + the : (ter ? 'evi ' : 'eji ') + sg, P && (v(pl) ? 'ez p’' + P : 'espo ' + P)); row('“of a”', v(base) ? 'ez ' + a : 'eme ' + sg);
      note = P ? '' : N.noPl || '';
    } else if (cls === 'adj') {
      if (/a$/.test(base)) { const s = base.slice(0, -1); put('', 'Singular', 'Celestial', up(acc)); put('', 'Singular', 'Terrestrial', up(s + 'o')); put('', 'Plural', 'Celestial', up(s + 'i')); put('', 'Plural', 'Terrestrial', up(s + 'a')); note = N.adjA || ''; }
      else if (/i$/.test(base)) { put('', 'Every gender and number', '', up(acc)); note = N.adjI || ''; } else return null;
    } else if (cls === 'verb') {
      const m = /^(.*)([aeiou])gho$/.exec(base), fx = (M.fixed || {})[base] || {}; if (!m) return null;
      const v = m[2], st = (M.stem || {})[base] || m[1], pf = (M.perf || {})[base], six = (g, t, a, o) => a.forEach((f, i) => { if (f) put(g, t, AST_P[i], f, o); });
      const E = { a: ['an', 'a', 'as', 'i', 'at', 'is'], e: ['en', 'e', 'es', 'i', 'et', 'ezi'], i: ['in', 'i', 'is', 'i', 'it', 'izi'], o: ['on', 'o', 'os', 'i', 'ot', 'ozi'], u: ['un', 'u', 'us', 'i', 'ut', 'uzi'] }[v];
      const p6 = s => ['an', 'a', 'as', 'i', 'at', 'is'].map(e => s + e);
      six('Indicative', 'Present', fx.pres || E.map(e => st + e)); six('Indicative', 'Future', fx.fut || p6(m[1] + 'ozliv'));
      six('Indicative', 'Past, ongoing', fx.past || ['ilen', 'ile', 'iles', 'ilin', 'ilet', 'ilis'].map(e => m[1] + e));
      if (pf) six('Indicative', 'Past, finished', p6(pf));
      // a stem that carries the stress in the infinitive (zúghagho) keeps it in the subjunctive (zúghilis)
      const sa = /[áéíóúý]/.test(acc) ? acc.slice(0, m[1].length) : m[1]; six('Subjunctive', 'Present', fx.sub || p6(sa + 'il'));
      const ptc = m[1] + v + 'ri', other = (r, f) => put('Commands and other forms', r, '', f);
      if (!fx.noImp) other('Command, to one or to many', m[1] + ({ a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú' }[v]));
      other('Would do, they', fx.would || m[1] + 'izi'); other('Doing (participle)', fx.ptc || ptc);
      if (!fx.noPass) six('Passive (taken + participle)', 'Is or was …', ['mazedhan', 'mazedha', 'mazedhas', 'mazedhi', 'mazedhat', 'mazmedhis'].map(x => x + ' ' + ptc), { fold: true });
      note = fx.note || N.verb || '';
    } else return null;
    return { slots, forms, frames: [], note, gendered: cls === 'noun', hv: true };
  }

  // ---------- Dornic Oldtongue: 43 changes from Late Proto-Oldtongue; while they run, the stressed vowel is a capital letter ----------
  const DOR_v = 'iea\u0254ou\u0259', DOR_U = 'IEA\u0186OU\u018f', DV = '[' + DOR_v + DOR_U + ']', DM = '[\u02d0\u0303]*', DVV = DV + DM;
  const DC = '(?:t\u0283|d\u0292|ts|[ptkbdgf\u03b8sxhmn\u014brlwj\u00f0\u0263\u0283\u0292v\u027e\u0272\u0294])';
  const dorLow = s => s.replace(new RegExp('[' + DOR_U + ']', 'g'), c => DOR_v[DOR_U.indexOf(c)]);
  const dorUp = c => DOR_v.includes(c) ? DOR_U[DOR_v.indexOf(c)] : c;
  const dorVs = w => { const o = []; for (let i = 0; i < w.length; i++) if ((DOR_v + DOR_U).includes(w[i])) o.push(i); return o; };
  const dorStress = w => { w = dorLow(w); const p = dorVs(w); if (!p.length) return w; const i = p.length > 1 ? p[p.length - 2] : p[0]; return w.slice(0, i) + dorUp(w[i]) + w.slice(i + 1); };
  // like vowels merge; the stressed quality wins
  function dorMerge(w) {
    const re = new RegExp('(' + DV + ')(' + DM + ')(' + DV + ')(' + DM + ')', 'g'); let i = 0;
    for (;;) {
      re.lastIndex = i; const m = re.exec(w); if (!m) return w; i = m.index;
      if (dorLow(m[1]) !== dorLow(m[3])) { i++; continue; }
      const st = DOR_U.includes(m[1]) || DOR_U.includes(m[3]);
      w = w.slice(0, i) + (st ? dorUp(dorLow(m[1])) : m[1]) + '\u02d0' + (/\u0303/.test(m[2] + m[4]) ? '\u0303' : '') + w.slice(i + m[0].length);
    }
  }
  // one replacement: [what stands before (or null), what changes, what it becomes]
  const dorR = (l, a, b) => { const L = l && new RegExp('(?:' + l + ')$'), A = new RegExp(a, 'g'); return w => w.replace(A, (...m) => { const at = m.findIndex(x => typeof x === 'number'); if (L && !L.test(w.slice(0, m[at]))) return m[0]; return b.replace(/\$(\d)/g, (_, n) => m[n] ?? ''); }); };
  const dorS = (...p) => { const f = p.map(x => dorR(...x)); return w => f.reduce((a, g) => g(a), w); };
  const DAV = '[' + DOR_v + DOR_U + '\u02d0]', DAN = '[' + DOR_v + DOR_U + '\u02d0\u0303]', DLN = '[\u02d0\u0303]';
  const DOR = [
    dorStress,
    w => dorS([null, 'i(?=[a\u0254oueA\u0186OUE])', 'j'], [null, 'u(?=[a\u0254oeiA\u0186OEI])', 'w'])(dorMerge(w.replace(/h/g, ''))),
    dorS([DV, 'd(?=[^\u0292])(?=' + DV + ')', '\u00f0'], ['\u02d0', 'd(?=' + DV + ')', '\u00f0'], [DV, 'g(?=' + DV + ')', '\u0263'], ['\u02d0', 'g(?=' + DV + ')', '\u0263']),
    w => { const m = new RegExp('(' + DVV + DC + ')([' + DOR_v + '])(' + DC + ')(?=[' + DOR_U + '])').exec(w); return m ? w.slice(0, m.index) + m[1] + m[3] + w.slice(m.index + m[0].length) : w; },
    w => w.replace(/x/g, 'h'),
    w => dorVs(w).length >= 3 || new RegExp('\u02d0.*' + DV + '$').test(w) ? dorS([DV, '(' + DC + ')[' + DOR_v + ']$', '$1'], ['\u02d0', '(' + DC + ')[' + DOR_v + ']$', '$1'])(w) : w,
    dorS([null, '\u0186\u02d0', 'wA\u02d0'], [null, 'w?\u0186', 'wA'], [null, '\u0254', 'a']),
    dorS([null, '[aeo]j(?!' + DV + ')', 'e\u02d0'], [null, '[AEO]j(?!' + DV + ')', 'E\u02d0'], [null, '[iu]j(?!' + DV + ')', 'i\u02d0'], [null, '[IU]j(?!' + DV + ')', 'I\u02d0'], [null, '[aou]w(?!' + DV + ')', 'o\u02d0'], [null, '[AOU]w(?!' + DV + ')', 'O\u02d0'], [null, '[ei]w(?!' + DV + ')', 'u\u02d0'], [null, '[EI]w(?!' + DV + ')', 'U\u02d0']),
    dorS([null, 'k(?=[ieIEj])', 't\u0283'], [null, 'g(?=[ieIEj])', 'd\u0292'], [null, '(t\u0283|d\u0292)j', '$1']),
    w => dorMerge(w.replace(/[\u00f0\u0263]/g, '')),
    dorS([null, '^r', 'arr']),
    dorS(['[mn\u014b]', 'p', 'b'], ['[mn\u014b]', 't(?!\u0283)', 'd'], ['[mn\u014b]', 'k', 'g'], ['[mn\u014b]', 't\u0283', 'd\u0292']),
    dorS([null, '[ptkbdgf\u03b8hs](?=(?:t\u0283))', 't'], [null, '[pkbdgf\u03b8h](t(?!\u0283))', 't$1'], [null, '[ptkbdgf\u03b8h]([pk])', '$1$1'], [null, '[ptkbdgh]([s\u03b8f])', '$1$1'], [null, '[ptkbdgf\u03b8h]([bdgmn\u014b])', '$1$1'], [null, 'h([lrwj])', '$1$1']),
    dorS([DAV, 'p(?=[wrl]?' + DV + ')', 'b'], [DAV, 't(?=[wrl]?' + DV + ')', 'd'], [DAV, 'k(?=[wrl]?' + DV + ')', 'g']),
    dorS([null, 'tt\u0283', 't\u0283'], [null, '([ptkbdgf\u03b8smn\u014blwj])\\1', '$1']),
    w => w.replace(/s/g, '\u0283'),
    w => w.replace(/\u03b8/g, 's'),
    dorS([null, 'E\u02d0', 'jE'], [null, 'O\u02d0', 'wO'], [null, 'jj', 'j'], [null, 'ww', 'w'], [null, '(t\u0283|d\u0292|\u0283)j', '$1']),
    w => w.replace(new RegExp('(' + DVV + ')n(?=j?' + DV + ')', 'g'), (m, a) => a.replace(/\u02d0/g, '') + (a.includes('\u02d0') ? '\u02d0' : '') + '\u0303'),
    dorS([null, 'o(?!\u02d0)', 'u'], [null, 'e(?!\u02d0)', 'i']),
    dorS([null, '^p', 'b'], [null, '^t(?!\u0283)', 'd'], [null, '^k', 'g']),
    dorS([DV, 'l(?=' + DV + ')', 'r'], [DLN, 'l(?=' + DV + ')', 'r']),
    w => dorMerge(w.replace(/h/g, '')),
    w => w.replace(/f/g, 'h'),
    dorS([null, 'mb', 'm'], [null, 'nd(?!\u0292)', 'n'], [null, '\u014bg|ng', '\u014b']),
    w => { const p = dorVs(w); for (let k = 1; k < p.length; k++) { const a = p[k - 1], b = p[k]; if ('iuIU'.includes(w[a]) && 'aA'.includes(w[b])) w = w.slice(0, b) + { a: 'e', A: 'E' }[w[b]] + w.slice(b + 1); } return w; },
    dorS([null, 't\u0283', 'ts'], [null, 'd\u0292', 'z']),
    w => dorVs(w).length >= 2 ? w.replace(new RegExp('^[' + DOR_v + '](?=(?:ts|[bdgptkzs\u0283mnlhwj])[jwrl]?' + DV + ')'), '') : w,
    dorStress,
    dorS(['^|' + DAN, 'w', 'v']),
    dorS(['[rln]', 's', 'ts'], ['[rln]', 'z', 'dz'], ['[rln]', '\u0283', 't\u0283']),
    w => dorMerge(dorR(DAN, '[bdg](?=' + DV + ')', '')(w)),
    dorS([null, '[ie](\u02d0?\u0303?)(?=[aouAOU])', 'j'], [null, '[ou](\u02d0?\u0303?)(?=[aeiAEI])', 'w'], [null, 'jj', 'j'], [null, 'ww', 'w']),
    dorS([DAN, '(' + DC + ')[iu]$', '$1']),
    w => w.replace(/m$/, 'n'),
    dorS([null, 'nj', '\u0272'], [null, 'lj', '\u028e'], [null, 'tj', 'ts'], [null, 'dj', 'z'], [null, 'sj', '\u0283'], [null, 'kj', 'ts'], [null, 'gj', 'j'], [null, '[bv]j', 'j'], [null, '\u0283j', '\u0283'], [null, 'wj', 'j']),
    w => w.replace(/v/g, 'b'),
    w => w.replace(/[ptkbdg]$/, '\u0294'),
    w => w.replace(/\u02d0/g, ''),
    w => { const re = new RegExp('(' + DV + ')([bdgptkzs\u0283mnlrh])[iu]([bdgptkzs\u0283mnl])(?=' + DV + ')'), m = re.exec(w); if (m) w = w.slice(0, m.index) + m[1] + m[2] + m[3] + w.slice(m.index + m[0].length); return dorS([null, '[bg]([dn])', '$1'], [null, 'nr', 'ndr'], [null, 'mr', 'mbr'], [null, 'lr', 'ldr'])(w); },
    dorS([null, '(' + DV + ')(\u0303?)\u0294', '$1$2\u0301']),
    dorS([null, '(' + DV + ')n$', '$1\u0303']),
    dorS([DAN, 'h(?=' + DV + ')', '']),
  ];
  const DOR_Y = [7640, 7540, 7450, 7290, 7110, 6960, 6830, 6740, 6570, 6460, 6230, 6120, 5960, 5790, 5680, 5550, 5410, 5240, 5130, 4960, 4870, 4760, 4580, 4500, 4330, 4250, 4080, 3900, 3790, 3650, 3560, 3370, 3260, 3090, 3010, 2850, 2760, 2590, 2440, 2330, 2120, 1940, 1790];
  const dorRun = (w, from, to) => DOR.reduce((a, f, i) => DOR_Y[i] <= from && DOR_Y[i] > to ? f(a) : a, w);
  // a word with pieces that joined it later: [form, year BC, is it a prefix]; each piece changes on its own until it joins
  function dorFuse(w, parts) { let t = 9999; for (const [f, y, pre] of parts) { w = dorRun(w, t, y); const a = dorLow(dorRun(f, 9999, y)); w = pre ? a + w : w + a; t = y; } return dorRun(w, t, 0); }
  // the source of a word: "a", "a+b" (joined c. 4,700 BC, or b@year), "a:osa" (the doing of a), "a:ka" (in a), "a:caus" (make a)
  function dorSrc(s) { const k = /:(osa|ka|caus)$/.exec(s); if (k) s = s.slice(0, -k[0].length); const [w, ...r] = s.split('+'), P = r.map(x => { const [f, y] = x.split('@'); return [f, +(y || 4700)]; }); if (k) P.push(k[1] === 'caus' ? ['garajl\u0254s', 5320] : [k[1], k[1] === 'osa' ? 6780 : 7500]); return [w, P]; }
  function dorForm(src, adds = []) { const [w, P] = dorSrc(src), last = Math.min(9999, ...P.map(p => p[1])); return dorFuse(w, [...P, ...adds.map(a => [a[0], Math.min(a[1], last - 1), a[2]])].map((p, i) => [p, i]).sort((a, b) => b[0][1] - a[0][1] || a[1] - b[1]).map(x => x[0])); }
  function dorNoun(src, ...e) { return dorForm(src, e.map(x => [x, x === 'osa' ? 5300 : 7500])); }
  function dorVerb(src, o = {}) {
    const L = []; if (o.fut) L.push(['ara', 7500]); if (o.pre) L.push([o.pre, 6780, true]); if (o.caus) L.push(['garajl\u0254s', 5320]); if (o.past) L.push(['osa', 6780]);
    if (o.fut) L.push(['halo', 2950]); if (o.ob) L.push([o.ob, o.fut ? 2949 : 6780]); if (o.neg) L.push(['\u03b8ek', 2948]); if (o.ev) L.push(['koropa', 2947]);
    return dorForm(src, L);
  }
  function dorOther(r, w) { if (!r.engine) return w; try { return dorStress(show(KINDS[r.engine.kind](tokenize(dorLow(w)), r.engine, {}))); } catch (x) { return w; } }
  function dorApply(word, rules, opts) {
    const cap = !!word[0] && word[0] !== word[0].toLowerCase(), up = f => cap && f ? f[0].toUpperCase() + f.slice(1) : f, sh = w => up(dorLow(w).normalize('NFC')), steps = [];
    let w = word.toLowerCase().replace(/[-+=]/g, '').replace(/kh/g, 'x');
    rules.forEach((r, ri) => { if (opts.after != null && r.date != null && r.date <= opts.after) return;
      const n = r.engine?.kind === 'dor' ? DOR[r.engine.n - 1](w) : dorOther(r, w); if (sh(n) !== sh(w)) steps.push({ id: r.id, name: r.name, before: sh(w), after: sh(n), ri }); w = n; });
    return { form: sh(w), plain: sh(w), steps, flags: {}, marked: w };
  }
  KINDS.dor = toks => toks;
  // pronunciation: rr is rolled, r is a tap; stress falls on the last syllable but one, except in the words that writing.stress lists
  const DOR_ST = {};
  function dorIpa(w, stress) {
    w = w.normalize('NFD').replace(/-/g, ''); const v = []; for (let i = 0; i < w.length; i++) if (DOR_v.includes(w[i])) v.push(i);
    const key = w.normalize('NFC'), out = s => s.replace(/rr/g, '\u0001').replace(/r/g, '\u027e').replace(/\u0001/g, 'r').replace(/g/g, '\u0261').normalize('NFC');
    if (v.length < 2) return out(w);
    let k = stress && stress[key] != null ? stress[key] : DOR_ST[key] != null ? DOR_ST[key] : v.length - 2; k = Math.min(k, v.length - 1);
    if (!k) return '\u02c8' + out(w);
    let b = v[k]; const p = v[k - 1] + (/^[a-z\u0254][\u02d0\u0303\u0301]*/.exec(w.slice(v[k - 1])) || [' '])[0].length, cl = w.slice(p, b), C = cl.match(/ts|dz|t\u0283|d\u0292|rr|./g) || [];
    if (C.length) { let n = 1; const q = C[C.length - 1], r = C[C.length - 2]; if (r && /^[wjrl]$/.test(q) && !/^[wjrlmn\u014b]$/.test(r)) n = 2; if (r && q === 'w' && /^[rlmn\u014b]$/.test(r)) n = 2; if (C.length > 2 && n === 1 && r === '\u0283' && q === 'h') n = 1; b -= C.slice(-n).join('').length; }
    return out(w.slice(0, b)) + '\u02c8' + out(w.slice(b));
  }
  const DOR_P = [['I', 'opis', 'op', 'me'], ['you (one)', 'paris', 'par', 'you (one)'], ['he, she, it', 'senis', null, 'him, her, it'], ['we', 'l\u0254ris', 'l\u0254r', 'us'], ['you (many)', 'garis', 'gar', 'you (many)'], ['they', 'toris', 'tor', 'them']];
  function dorParadigm(lang, src, cls, kind) {
    if (!src || /\s/.test(src)) return null; const slots = [], forms = {}, F = { fold: true };
    const put = (group, r, c, f, o) => { const id = [group, r, c].filter(Boolean).join('|'); slots.push(Object.assign({ id, group, row: r, col: c, label: [r, c, group].filter(Boolean).join(', ').toLowerCase() }, o)); const v = dorVs(f), at = v.findIndex(i => DOR_U.includes(f[i])), n = dorLow(f).normalize('NFC'); if (v.length > 1 && at >= 0 && at !== v.length - 2) DOR_ST[n] = at; forms[id] = n; };
    let note = '';
    if (cls === 'noun') {
      [['Plain', ''], ['The (known)', 'ama'], ['Doer', 'isa'], ['To, for', 'ara'], ['In, on, at, with', 'ka'], ['Of', 'osa']].forEach(([r, e]) => { const E = e ? [e] : []; put('', r, 'One', dorNoun(src, ...E)); put('', r, 'Many', dorNoun(src, 'ira', ...E)); });
      note = 'The doer form is only for someone who does something to something. A word before a noun in the \u201cof\u201d form owns it.';
    } else if (cls === 'verb') {
      const T = [['Now', {}], ['Past', { past: 1 }], ['Future', { fut: 1 }]], it = kind === 'i';
      if (it) DOR_P.forEach(p => T.forEach(([t, o]) => put('', p[0], t, dorVerb(src, { ...o, ob: p[2] }))));
      else {
        DOR_P.forEach(p => T.forEach(([t, o]) => put('Doing it to him, her, it or them', p[0], t, dorVerb(src, { ...o, pre: p[1] }))));
        DOR_P.filter(p => p[2]).forEach(p => T.forEach(([t, o]) => put('He, she or it does it to \u2026', p[3], t, dorVerb(src, { ...o, pre: 'senis', ob: p[2] }), F)));
      }
      const X = 'With he, she or it: other endings', pre = it ? {} : { pre: 'senis' };
      [['Does not', { neg: 1 }], ['They say', { ev: 1 }], ['Makes someone do it', { caus: 1, pre: 'senis' }]].forEach(([r, o]) => T.forEach(([t, u]) => put(X, r, t, dorVerb(src, { ...pre, ...u, ...o }), F)));
      note = 'Before a noun, \u27e6' + dorLow(dorVerb(src, { past: 1 })).normalize('NFC') + '\u27e7 means \u201cthat ' + (it ? 'did it' : 'it was done to') + '\u201d, and on its own \u201cthe doing\u201d of it.';
    } else return null;
    return { slots, forms, frames: [], note, gendered: false, hv: true };
  }

  // ---------- Valic Oldtongue: 33 changes from Early Valic; while they run, the stressed vowel is a capital letter (as in Dornic) ----------
  const VAL_v = 'iea\u0254ou\u026a\u028a\u0259', VAL_U = 'IEA\u0186OU123', LV = '[' + VAL_v + VAL_U + ']', LL = '[' + VAL_v + VAL_U + '\u02d0]';
  const LC = '(?:t\u0283|d\u0292|ts|dz|k\u02b7|[ptkbdgfv\u03b8\u00f0sxhmn\u014brlwj\u0283\u0292z\u0272\u028e])';
  const valLow = s => s.replace(/[IEA\u0186OU123]/g, c => VAL_v[VAL_U.indexOf(c)]);
  const valUp = c => VAL_v.includes(c) ? VAL_U[VAL_v.indexOf(c)] : c;
  const valVs = w => { const o = []; for (let i = 0; i < w.length; i++) if ((VAL_v + VAL_U).includes(w[i])) o.push(i); return o; };
  const valSt = (w, i) => { w = valLow(w); return w.slice(0, i) + valUp(w[i]) + w.slice(i + 1); };
  const valFirst = w => { const p = valVs(w); return p.length && !/[IEA\u0186OU123]/.test(w) ? valSt(w, p[0]) : w; };
  // replacements in order: [what stands before (null: anything; "!x": not x), what changes, what it becomes]
  const valS = (...p) => { const f = p.map(([l, a, b]) => { const no = l && l[0] === '!', L = l && new RegExp('(?:' + (no ? l.slice(1) : l) + ')$'), A = new RegExp(a, 'g');
    return w => w.replace(A, (...m) => { const at = m[m.findIndex(x => typeof x === 'number')]; if (L && L.test(w.slice(0, at)) === no) return m[0]; return b.replace(/\$(\d)/g, (_, n) => m[n] ?? ''); }); }); return w => f.reduce((x, g) => g(x), w); };
  // can this be said? r and l between consonants carry a syllable
  function valOk(w) {
    const parts = w.split(new RegExp(LV + '\u02d0?')), N = parts.length;
    const bad = new Set(['tts', 'tst\u0283', 'tsts', 't\u0283ts', 't\u0283\u0283', '\u0283t\u0283', 'sts', 'ts\u0283', 'tss', '\u0283\u0283', 's\u0283', '\u0283s', '\u0283ts', 't\u0283s', 'm\u014b', 'n\u014b']);
    return parts.every((p, k) => {
      const c = p.match(new RegExp(LC, 'g')) || [], first = !k, last = k === N - 1, runs = [[]], liq = x => x === 'r' || x === 'l';
      c.forEach((x, i) => { const a = c[i - 1], b = c[i + 1];
        const syl = liq(x) && ((a && b) || (first && !i && b) || (last && !b && a && !'rljw'.includes(a))) && !(!b && !last);
        if (syl && !(liq(a) || liq(b) || b === 'j')) runs.push([]); else runs[runs.length - 1].push(x); });
      return runs.every((r, ri) => {
        if (r.length > (last ? 2 : 3)) return false;
        for (let i = 1; i < r.length; i++) if (r[i - 1] === r[i] || bad.has(r[i - 1] + r[i])) return false;
        if (first && valSame(r, runs[0]) && r.length > 1 && 'mnjwrl\u014b'.includes(r[0]) && !(r[0] === 'm' && r.length === 2 && 'nrl'.includes(r[1]))) return false;
        if (last && ri === runs.length - 1 && r.length > 1 && 'mn\u014bjwv'.includes(r[r.length - 1]) && !'rl'.includes(r[0])) return false;
        return true; });
    });
  }
  const valSame = (a, b) => a === b;
  const LX = '(?:ts|t\u0283|[ptkfs\u0283x])', LG = '(?=[bdg])', LW = LL.slice(0, -1);
  const VAL = [
    w => { w = w.replace(new RegExp('(' + LV + ')h(?!' + LV + ')', 'g'), '$1\u02d0').replace(/\u02d0\u02d0/g, '\u02d0').replace(/h/g, '');
      for (let i = 0; i < 3; i++) w = w.replace(new RegExp('(' + LV + ')(\u02d0?)(' + LV + ')(\u02d0?)', 'g'), (m, a, la, b, lb) => { const x = valLow(a), y = valLow(b); return x === y ? (VAL_U.includes(a) || VAL_U.includes(b) ? valUp(x) : a) + '\u02d0' : a + la + ('ie'.includes(x) || 'ie'.includes(y) ? 'j' : 'w') + b + lb; });
      return w; },
    w => { let at = -1; for (const i of valVs(w)) if (w[i + 1] === '\u02d0') at = i; return at < 0 ? w : valSt(w, at); },
    valS([null, 'k(?=[ieIEj])', 't\u0283'], [null, 'g(?=[ieIEj])', 'd\u0292'], [null, 'x(?=[ieIEj])', '\u0283']),
    valS([LL, 't(?![\u0283sr])', 's'], ['![s\u0283fx\u0254]', 't(?![\u0283sr])', 'ts']),
    valS(['![s\u0283\u014bn]', 'k(?!\u02b7)', 'x']),
    valS([null, '^b', 'p'], [null, '^d(?!\u0292)', 't'], [null, '^g', 'k'], [null, '^d\u0292', 't\u0283'], ['[s\u0283xf\u03b8pk]', 'b', 'p'], ['[s\u0283xf\u03b8p]', 'd(?!\u0292)', 't'], ['[s\u0283xf\u03b8p]', 'g', 'k']),
    valS([null, '\u03b8', 'd']),
    valS([null, '\u014b(?![gkx])', '\u014bg'], [null, 'nk', '\u014bk']),
    valS([null, 'k\u02b7', 'kv'], [null, 'w', 'v']),
    valS([null, 'e\u02d0', 'ie'], [null, 'E\u02d0', 'iE'], [null, 'o\u02d0', 'uo'], [null, 'O\u02d0', 'uO'], [null, 'a\u02d0', 'o\u02d0'], [null, 'A\u02d0', 'O\u02d0']),
    w => [...w].map((c, i) => { const nx = w[i + 1] || '', pv = w[i - 1] || ''; return 'ieou'.includes(c) && nx !== '\u02d0' && !('iu'.includes(c) && nx && 'eEoO'.includes(nx)) && !('eo'.includes(c) && pv && 'iu'.includes(pv)) ? { i: '\u026a', e: '\u026a', o: '\u028a', u: '\u028a' }[c] : c; }).join(''),
    w => w.length > 1 ? w.replace(/[\u026a\u028a]$/, '') : w,
    w => { const ch = [...w]; let dropped = false;
      for (let i = w.length - 1; i >= 0; i--) { const c = w[i];
        if (c === '\u026a' || c === '\u028a') {
          if (!dropped && valOk((ch.slice(0, i).join('') + ch.slice(i + 1).join('')).replace(/[\u026a\u028a]/g, '\u0259'))) { ch[i] = ''; dropped = true; continue; }
          ch[i] = c === '\u026a' ? 'e' : 'o'; dropped = false;
        } else if ((VAL_v + VAL_U).includes(c)) dropped = false; }
      return ch.join(''); },
    valS([null, '^s(?=[ptkmnlrvbdg])', '\u0283']),
    valS([null, 'b(?=' + LX + ')', 'p'], [null, 'v(?=' + LX + ')', 'f'], [null, 'd(?=[ptkfs\u0283x])', 't'], [null, 'g(?=' + LX + ')', 'k'], [null, 'd\u0292(?=[ptkfs\u0283x])', 't\u0283'], [null, 'ts' + LG, 'dz'], [null, 's' + LG, 'z'], ['!t', '\u0283' + LG, '\u0292'], [null, 't\u0283' + LG, 'd\u0292'], [null, 't' + LG, 'd'], [null, 'f' + LG, 'v'], [null, 'x' + LG, 'g'], [null, 'p' + LG, 'b'], [null, 'k' + LG, 'g'], [null, 'dd', 'd'], [null, 'gg', 'g'], [null, 'bb', 'b'], [null, 'ts(?=s|\u0283)', 't'], [null, 'tt', 't']),
    valS(['[aeioAEIO\u0259]', 'l(?![jl' + VAL_v + VAL_U + '])', 'w'], ['[uU]', 'l(?![jl' + VAL_v + VAL_U + '])', '\u02d0'], ['[oO]', '\u02d0w', 'w'], ['[oO]', 'w', '\u02d0']),
    w => { w = w.replace(/a(?!\u02d0)(?!w)/g, '\u0259'); return w.length > 1 ? w.replace(/\u0259$/, '') : w; },
    valS([null, 'i(?=[eE])', 'j'], [null, 'u(?=[oO])', 'v'], [null, 'jj', 'j'], [null, 'vv', 'v']),
    valS([null, 'nj', '\u0272'], [null, 'lj', '\u028e'], [null, 'tsj', 't\u0283'], ['!\u0283', 'tj', 't\u0283'], [null, 'dj', 'd\u0292'], [null, 'zj', '\u0292'], [null, 'sj', '\u0283'], [null, 'xj', '\u0283'], [null, 'kj', 't\u0283'], [null, 'gj', 'd\u0292'], [null, '(t\u0283|d\u0292|\u0283|\u0292)j', '$1']),
    valS([LL, 'b(?=' + LV + ')', 'v'], [LL, 'g(?=' + LV + ')', 'h']),
    valS([null, 'o\u02d0', 'u\u02d0'], [null, 'O\u02d0', 'U\u02d0']),
    valS([null, '([IEA\u0186OU123])(?=' + LC + LV + ')', '$1\u02d0']),
    valS([null, 'd\u0292', '\u0292']),
    w => { const at = []; for (let i = 0; i < w.length; i++) if (w[i] === '\u0259') at.push(i);
      for (const i of at.reverse()) { const t = w.slice(0, i) + w.slice(i + 1); if (new RegExp(LV + '\u02d0?' + LC + '$').test(w.slice(0, i)) && new RegExp('^' + LC + LV).test(w.slice(i + 1)) && valOk(t)) w = t; }
      return w.replace(/\u0259/g, 'e'); },
    valS([null, 'u\u02d0', 'aw'], [null, 'U\u02d0', 'Aw'], [null, 'i\u02d0', 'aj'], [null, 'I\u02d0', 'Aj']),
    valS([null, 'dz$', 'ts'], [null, 'b$', 'p'], [null, 'd$', 't'], [null, 'g$', 'k'], [null, 'v$', 'f'], [null, 'z$', 's'], [null, '\u0292$', '\u0283']),
    valS([null, '^x(?=' + LV + ')', 'h']),
    w => { const p = valVs(w); return p.length ? valSt(w, p[0]) : w; },
    valS([null, '([' + VAL_v + '])\u02d0', '$1']),
    valS(['[' + VAL_v + VAL_U + '\u02d0wj]', 'd(?=' + LV + ')', 'z']),
    valS([null, '[ae]w(?!' + LV + ')', 'o'], [null, '[AE]w(?!' + LV + ')', 'O\u02d0']),
    valS([null, '\u028e', 'j'], [null, 'jj', 'j']),
    valS(['[pkxfs\u0283]', '(?:ts|t)(?=[kpxfs\u0283mnl])', ''], ['[mn\u014b]', '[bdgk](?=[mnlptkfs\u0283x])', ''], [null, '(.)\\1', '$1'], [null, 's\u0283|\u0283s(?!t)', '\u0283'], [null, '^xs', 's'], [null, '^x\u0283', '\u0283']),
  ];
  const VAL_Y = [6860, 6720, 6600, 6450, 6300, 6160, 6020, 5880, 5740, 5600, 5450, 5300, 5140, 4990, 4850, 4710, 4570, 4430, 4290, 4150, 4010, 3870, 3730, 3590, 3450, 3310, 3170, 3030, 2890, 2750, 2620, 2490, 2360];
  const valRun = (w, from, to) => { w = valFirst(w); return VAL.reduce((a, f, i) => VAL_Y[i] <= from && VAL_Y[i] > to ? f(a) : a, w); };
  // pieces that joined later: [form, year BC, is it a prefix]; a form that starts with = is already worn down
  function valFuse(w, parts, end = 0) { let t = 9999; w = valFirst(w); for (const [f, y, pre] of parts) { w = valRun(w, t, y); const a = f[0] === '=' ? f.slice(1) : valLow(valRun(f, 9999, y)); w = pre ? a + w : w + a; t = y; } return valRun(w, t, end); }
  const VAL_SL = { up: ['gra', 6200, true], down: ['=les', 5100, true], across: ['=stox', 5100, true] };
  // a source: "a", "a+b" (joined 5,400 BC), and then :osa (doing), :ta (past), :rika (doer), :ka (in), :caus (make), :up, :down, :across
  function valSrc(s) { const [x, k] = s.split(':'); let [w, ...r] = x.split('+'); const P = r.map(b => [b, 5400]);
    if (k === 'osa') w = w.replace(/(e\u02d0|[aeiou])$/, '') + 'osa'; else if (k === 'ta' || k === 'rika') w += k; else if (k === 'ka') P.push(['ka', 6800]); else if (k === 'caus') P.push(['=griel', 5500]); else if (VAL_SL[k]) P.push(VAL_SL[k]);
    return { w, P, k, joined: r.length }; }
  const valGo = (w, P) => valFuse(w, P.map((p, i) => [p, i]).sort((a, b) => b[0][1] - a[0][1] || a[1] - b[1]).map(x => x[0]));
  // string: added straight to the word; adds: endings that joined later. In a joined word they go on its last piece
  function valForm(src, tail = '', adds = []) { const { w, P, joined } = valSrc(src); if (!joined) return valGo(w + tail, [...P, ...adds]);
    const q = P.slice(); const [b] = q.pop(), inn = adds.filter(a => a[1] >= 5400), out = adds.filter(a => a[1] < 5400); q.push(['=' + valLow(valFuse(b + tail, inn, 5400)), 5400]); return valGo(w, [...q, ...out]); }
  const VAL_E = { pl: ['ira', 'ra'], acc: ['ama', 'ma'], gen: ['isa', 'sa'], accp: ['rama', 'rama'], genp: ['risa', 'risa'] };
  function valNoun(src, k = '') { const { w, P, joined, k: q } = valSrc(src), b = joined ? P[P.length - 1][0] : w, vf = /[aeiou\u02d0]$/.test(b) ? 1 : 0, e = x => VAL_E[x][vf];
    if (!k) return valForm(src); if (VAL_E[k]) return valForm(src, e(k)); const pl = k.endsWith('p') ? e('pl') : '';
    if (k === 'ins' || k === 'insp') return valForm(src, pl, [['ka', 6800]]); if (k === 'to' || k === 'top') return valForm(src, pl, [['lega', 4450]]);
    return valForm(src, '', [['=suk', 6500], ...(k === 'du' ? [] : [[{ duacc: '=\u0259m', dugen: '=\u026as', duins: '=\u0259x' }[k], 5400]])]); }
  function valVerb(src, o = {}) { const { k } = valSrc(src), L = []; if (o.caus) L.push(['=griel', 5500]); if (o.sl) L.push(VAL_SL[o.sl]); const late = o.sl === 'down' || o.sl === 'across' || k === 'down' || k === 'across'; if (o.neg) L.push([late ? '=fe' : 'fe', late ? 5090 : 5460, true]);
    const mk = o.caus || k === 'caus'; if (o.past && mk) L.push(['=s', 4700]); if (o.past && !mk) { const { w } = valSrc(src); if (VAL_SL[k]) { const s = src.split(':')[0]; return valForm(s, 'ta', [VAL_SL[k], ...L]); } return valForm(src, 'ta', L); }
    return valForm(src, '', L); }
  function valApply(word, rules, opts) {
    const cap = !!word[0] && /[A-Z]/.test(word[0]), up = f => cap && f ? f[0].toUpperCase() + f.slice(1) : f, sh = w => up(valLow(w)), steps = [];
    let w = valFirst(word.toLowerCase().replace(/[-+=]/g, '').replace(/kh/g, 'x'));
    rules.forEach((r, ri) => { if (opts.after != null && r.date != null && r.date <= opts.after) return;
      const n = r.engine?.kind === 'val' ? VAL[r.engine.n - 1](w) : valOther(r, w); if (sh(n) !== sh(w)) steps.push({ id: r.id, name: r.name, before: sh(w), after: sh(n), ri }); w = n; });
    return { form: sh(w), plain: sh(w), steps, flags: {}, marked: w };
  }
  function valOther(r, w) { if (!r.engine) return w; try { return valFirst(show(KINDS[r.engine.kind](tokenize(valLow(w)), r.engine, {}))); } catch (x) { return w; } }
  KINDS.val = toks => toks;
  // pronunciation: stress on the first syllable; r and l away from a vowel carry a syllable
  function valIpa(w) {
    w = w.replace(/-/g, ''); const isV = c => !!c && /[ieaou\u02d0\u026a\u028a\u0259]/.test(c); let n = 0, o = '';
    for (let i = 0; i < w.length; i++) { const c = w[i], a = w[i - 1], b = w[i + 1]; o += c; if (isV(c) && c !== '\u02d0') n++; else if ((c === 'r' || c === 'l') && !isV(a) && !isV(b) && b !== 'j' && (a || b) && !(a === 'r' || a === 'l')) { o += '\u0329'; n++; } }
    return (n > 1 ? '\u02c8' : '') + o.replace(/g/g, '\u0261');
  }
  function valParadigm(lang, src, cls) {
    if (!src || /\s/.test(src)) return null; const slots = [], forms = {}, { k } = valSrc(src);
    const put = (group, r, c, f, x) => { const id = [group, r, c].filter(Boolean).join('|'); slots.push(Object.assign({ id, group, row: r, col: c, label: [r, c, group].filter(Boolean).join(', ').toLowerCase() }, x)); forms[id] = valLow(f); };
    let note = '';
    if (cls === 'noun') {
      [['Plain', '', 'du', 'pl'], ['Object', 'acc', 'duacc', 'accp'], ['Of', 'gen', 'dugen', 'genp'], ['To, for', 'to', 'top', 'top'], ['In, on, at, with', 'ins', 'duins', 'insp']].forEach(([r, a, b, c]) => { put('', r, 'One', valNoun(src, a)); put('', r, 'Two', valNoun(src, b)); put('', r, 'Many', valNoun(src, c)); });
      note = 'Only people and animals take the object form; things stay plain. \u201cTo two\u201d uses the form for many.';
    } else if (cls === 'verb') {
      const row = (r, o) => { put('', r, 'Now', valVerb(src, o)); put('', r, 'Past', valVerb(src, { ...o, past: 1 })); put('', r, 'Not', valVerb(src, { ...o, neg: 1 })); put('', r, 'Not, past', valVerb(src, { ...o, neg: 1, past: 1 })); };
      if (VAL_SL[k]) row({ up: 'Up', down: 'Down', across: 'Across' }[k], {}); else { row('Going on', {}); row('Up, to the end', { sl: 'up' }); row('Down, away', { sl: 'down' }); row('Across, over and done', { sl: 'across' }); }
      if (!k) { const X = 'Made from the verb', F = { fold: true }; put(X, 'Make someone do it', 'Now', valVerb(src, { caus: 1 }), F); put(X, 'Make someone do it', 'Past', valVerb(src, { caus: 1, past: 1 }), F); put(X, 'The one who does it', 'Now', valForm(src + ':rika'), F); put(X, 'The doing of it', 'Now', valForm(src + ':osa'), F); }
      note = 'The verb is the same for every person. With a slope word (up, down, across) the act is finished, so the \u201cnow\u201d form means \u201cwill\u201d.';
    } else return null;
    return { slots, forms, frames: [], note, gendered: false, hv: true };
  }

  // ---------- Early Mountain Oldtongue: its changes from Early Valic. Stress is always on the first syllable, so the forms carry no stress mark ----------
  const MV = '[ieaou\u00f8y]', MC = '(?:pf|ts|t\u0283|k\u02b7|[ptkbdgfv\u03b8\u00f0sxhmn\u014brlwj\u0283\u026c])', MN = '(?:ie|uo|y\u00f8|[ieaou\u00f8y]\u02d0?)';
  const mR = (a, f = 'g') => new RegExp(a, f), mSyl = w => (w.match(mR(MN)) || []).length;
  const MTN = [
    w => w.replace(/hl/g, '\u026c'),
    w => { w = w.replace(mR('(' + MV + '\u02d0?)h(?!' + MV + ')'), '$1\u02d0').replace(/\u02d0\u02d0/g, '\u02d0').replace(mR('([^h])h', 'g'), '$1');
      for (let i = 0; i < 3; i++) w = w.replace(mR('(' + MV + ')(\u02d0?)(' + MV + ')(\u02d0?)'), (m, a, la, b, lb) => a === b ? a + '\u02d0' : a + la + (/[ie]/.test(a + b) ? 'j' : 'w') + b + lb); return w; },
    w => w.replace(/k\u02b7/g, 'p'),
    w => w.replace(/x(?=[ie])/g, '\u0283'),
    w => w.replace(mR('(' + MV + '\u02d0?)p(?!f)'), '$1f').replace(mR('(^|[^sf\u0283x])p(?!f)'), '$1pf').replace(mR('(' + MV + '\u02d0?)t(?![\u0283srf])'), '$1s').replace(/(^|[^s\u0283fxt])t(?![\u0283sr])/g, '$1ts'),
    w => w.replace(/(^|[^s\u0283\u014bn])k/g, '$1x').replace(/(^|[^s\u0283\u014bn])k/g, '$1x'),
    w => w.replace(/^b/, 'p').replace(/^d/, 't').replace(/^g/, 'k').replace(/([s\u0283xf\u03b8p])b/g, '$1p').replace(/([s\u0283xf\u03b8p])d/g, '$1t').replace(/([s\u0283xf\u03b8p])g/g, '$1k'),
    w => w.replace(mR('(' + MV + '\u02d0?)\u03b8(?=' + MV + ')'), '$1\u00f0'),
    w => w.replace(mR('([aou])(?=\u02d0?' + MC + '+(?:i|j))'), (m, a) => ({ a: 'e', o: '\u00f8', u: 'y' }[a])),
    w => w.replace(/e\u02d0/g, 'ie').replace(/\u00f8\u02d0/g, 'y\u00f8').replace(/o\u02d0/g, 'uo'),
    w => mSyl(w) < 2 ? w : w.replace(mR('(' + MV + '\u02d0?' + MC + ')[iuy]$'), '$1').replace(/[iuy]$/, m => w.length > 2 && !/[ieaou\u00f8y][iuy]$/.test(w) ? 'e' : m),
    w => w.replace(mR('(' + MV + '\u02d0?)d(?=' + MV + ')'), '$1r'),
    w => w.replace(/(^|[^t])s(?=[ptkmn\u014brl\u026cw])/g, '$1\u0283'),
    w => w.length > 2 ? w.replace(/m$/, 'n') : w,
    w => mSyl(w) > 1 ? w.replace(/a$/, 'e') : w,
    w => w.replace(mR('(' + MV + '\u02d0?)b(?=' + MV + ')'), '$1v').replace(mR('(' + MV + '\u02d0?)g(?=' + MV + ')'), '$1h'),
    w => w.replace(/a\u02d0/g, 'o\u02d0'),
    w => mSyl(w) < 3 ? w : w.replace(mR('^(' + MC + '*' + MN + ')(' + MC + ')[ieaou\u00f8y](?=(' + MC + ')' + MV + ')'), (m, a, c, d) => c === d || /^[hjw]$/.test(c) || /^[hjw]$/.test(d) || /^(t?s|t?\u0283)$/.test(c) && /^(t?s|t?\u0283)$/.test(d) ? m : a + c),
    w => w.replace(mR('^(' + MC + '*)(' + MV + ')(' + MC + ')(?=' + MV + ')'), (m, a, v, c, at, s) => /^(?:ie|uo|y\u00f8)/.test(s.slice(a.length)) ? m : /^[hjwv\u00f0]$/.test(c) ? a + v + '\u02d0' + c : a + v + (c === 'pf' ? 'ppf' : c[0] + c)),
    w => w.replace(/w/g, 'v'),
    w => w.replace(/\u03b8r/g, 'tr'),
    w => w.replace(/[bdgv\u00f0]$/, c => ({ b: 'p', d: 't', g: 'k', v: 'f', '\u00f0': '\u03b8' }[c])),
    w => w.replace(/(p|f|t|k|s|\u0283|x|\u03b8)l/g, '$1\u026c'),
    w => { const m = mR('^' + MC + '*' + MN + '\u02d0?', '').exec(w); return m ? m[0] + w.slice(m[0].length).replace(/\u02d0/g, '').replace(/ie/g, 'e').replace(/uo/g, 'o').replace(/y\u00f8/g, '\u00f8') : w; },
    w => mSyl(w) < 3 ? w : w.replace(mR('(' + MN + '(?:' + MC + '|pp?f|tts))e$'), '$1'),
    w => w.replace(/([lrn])s(?!\u0283)/g, '$1ts'),
    w => w.replace(mR('^x(?=' + MV + ')'), 'h'),
  ];
  const MTN_Y = [6880, 6760, 6640, 6500, 6380, 6230, 6080, 5860, 5640, 5440, 5240, 5060, 4900, 4700, 4480, 4320, 4160, 4000, 3840, 3660, 3480, 3230, 3040, 2820, 2660, 2500, 2330];
  const mtnRun = (w, from, to) => MTN.reduce((a, f, i) => MTN_Y[i] <= from && MTN_Y[i] > to ? f(a) : a, w);
  // pieces that joined later: [form, year BC, is it a prefix]; a form that starts with = is already worn down
  // "@3350=form" is a word borrowed from Valic in that year: it starts there, and the endings it takes are worn down to that year first
  const MTN_LATE = { ama: 'am', ma: 'me', isa: 'is', sa: 'se', ira: 'ir', ra: 're', irama: 'iram', rama: 'ram', irisa: 'iris', risa: 'ris', osa: 'os', ta: 'se', rika: 'rix', '=suk': '=sux', '=ama': '=am', '=isa': '=is', '=ka': '=xe', ka: '=xe', lega: '=lehe', '=stok': '=stox' };
  function mtnFuse(w, parts, end = 0) { const ln = /^@(\d+)=(.*)$/.exec(w); if (ln) { w = ln[2]; for (const [f, , pre] of parts) { let a = MTN_LATE[f] || f; a = a.replace('=', ''); if (!pre && +ln[1] < 2660) a = a === 'lehe' ? 'leh' : /[aeiou]$/.test(w) ? a.replace(/^(.)e$/, '$1') : a; w = pre ? a + w : w + a; } return mtnRun(w, +ln[1], end); }
    let t = 9999; for (const [f, y, pre] of parts) { w = mtnRun(w, t, y); const a = f[0] === '=' ? f.slice(1) : mtnRun(f, 9999, y); w = pre ? a + w : w + a; t = y; } return mtnRun(w, t, end); }
  const MTN_SL = { up: ['=kra', 6000, true], down: ['=\u026cis', 6000, true], across: ['=stox', 6000, true], home: ['=us', 6000, true] };
  // a source: "a", "a+b" (joined 5,400 BC), and then :osa (doing), :ta (past), :rika (doer), :ka (with), :caus (make), :up, :down, :across, :home
  function mtnSrc(s) { const [x, k] = s.split(':'); let [w, ...r] = x.split('+'); const P = r.map(b => [b, 5400]);
    if (k === 'osa') w = w.replace(/(e\u02d0|[aeiou])$/, '') + (w[0] === '@' ? 'os' : 'osa'); else if (k === 'ta' || k === 'rika') w += w[0] === '@' ? MTN_LATE[k] : k; else if (k === 'ka') P.push(['ka', 6700]); else if (k === 'caus') P.push(['=krel', 5480]); else if (MTN_SL[k]) P.push(MTN_SL[k]);
    return { w, P, k, joined: r.length }; }
  const mtnGo = (w, P) => mtnFuse(w, P.map((p, i) => [p, i]).sort((a, b) => b[0][1] - a[0][1] || a[1] - b[1]).map(x => x[0]));
  function mtnForm(src, tail = '', adds = []) { const { w, P, joined } = mtnSrc(src); if (!joined) return mtnGo(w + (w[0] === '@' ? MTN_LATE[tail] || '' : tail), [...P, ...adds]);
    const q = P.slice(), [b] = q.pop(), inn = adds.filter(a => a[1] >= 5400), out = adds.filter(a => a[1] < 5400); q.push(['=' + mtnFuse(b + tail, inn, 5400), 5400]); return mtnGo(w, [...q, ...out]); }
  const MTN_E = { pl: ['ira', 'ra'], acc: ['ama', 'ma'], gen: ['isa', 'sa'], accp: ['irama', 'rama'], genp: ['irisa', 'risa'] };
  function mtnNoun(src, k = '') { const { w, P, joined } = mtnSrc(src), b = joined ? P[P.length - 1][0] : w, vf = /[aeiou\u02d0]$/.test(b) ? 1 : 0;
    if (!k) return mtnForm(src); if (MTN_E[k]) return mtnForm(src, MTN_E[k][vf]);
    if (k === 'ins' || k === 'insp') return mtnForm(src, k === 'insp' ? MTN_E.pl[vf] : '', [['ka', 6700]]);
    if (k === 'to' || k === 'top') return mtnForm(src, k === 'top' ? MTN_E.pl[vf] : '', [['lega', 4050]]);
    const D = ['=suk', 6420]; return mtnForm(src, '', k === 'du' ? [D] : [D, k === 'duto' ? ['lega', 4050] : [{ duacc: '=ama', dugen: '=isa', duins: '=ka' }[k], 6400]]); }
  function mtnVerb(src, o = {}) { const { k } = mtnSrc(src), L = [], late = MTN_SL[k]; if (o.caus) L.push(['=krel', 5480]); if (o.sl) L.push(MTN_SL[o.sl]);
    if (o.heard) L.push(['=nex', 5350]); if (o.fut) L.push(['=xa', 4450, true]); if (o.neg) L.push(['=fe', 4430, true]);
    if (o.past && (o.caus || k === 'caus')) return mtnForm(src, '', [...L.slice(0, 1), ['=se', 5470], ...L.slice(1)]);
    if (o.past && late) return mtnForm(src.split(':')[0], 'ta', [late, ...L]);
    return mtnForm(src, o.past ? 'ta' : '', L); }
  function mtnApply(word, rules, opts) {
    const cap = !!word[0] && /[A-Z]/.test(word[0]), up = f => cap && f ? f[0].toUpperCase() + f.slice(1) : f, steps = [];
    if (/ /.test(word.trim())) { const rs = word.trim().split(/ +/).map(x => mtnApply(x, rules, opts)), f = rs.map(x => x.form).join(' '), seen = {}; rs.forEach(x => x.steps.forEach(z => { seen[z.ri] = seen[z.ri] || z; })); return { form: f, plain: f, steps: Object.values(seen).sort((a, b) => a.ri - b.ri), flags: {}, marked: f }; }
    let w = word.toLowerCase().replace(/[-+=]/g, '').replace(/kh/g, 'x');
    rules.forEach((r, ri) => { if (opts.after != null && r.date != null && r.date <= opts.after) return;
      const n = r.engine?.kind === 'mtn' ? MTN[r.engine.n - 1](w) : mtnOther(r, w); if (n !== w) steps.push({ id: r.id, name: r.name, before: up(w), after: up(n), ri }); w = n; });
    return { form: up(w), plain: up(w), steps, flags: {}, marked: w };
  }
  function mtnOther(r, w) { if (!r.engine) return w; try { return show(KINDS[r.engine.kind](tokenize(w), r.engine, {})); } catch (x) { return w; } }
  KINDS.mtn = toks => toks;
  // pronunciation: stress on the first syllable; r after a consonant at the end of a word carries a syllable
  function mtnIpa(w) { w = w.replace(/-/g, ''); let n = mSyl(w); w = w.replace(mR('(' + MC + ')([rl\u026c])$'), (m, a, b) => { n++; return a + b + '\u0329'; }); return (n > 1 ? '\u02c8' : '') + w.replace(/g/g, '\u0261').replace(/(ie|uo|y\u00f8)/g, m => m[0] + m[1] + '\u032f').replace(/([ptkfvsxmn\u014brl\u026c\u0283\u03b8])\1/g, '$1\u02d0'); }
  function mtnParadigm(lang, src, cls) {
    if (!src || /\s/.test(src)) return null; src = src.replace(/-/g, ''); const slots = [], forms = {}, { k } = mtnSrc(src);
    const put = (group, r, c, f, x) => { const id = [group, r, c].filter(Boolean).join('|'); slots.push(Object.assign({ id, group, row: r, col: c, label: [r, c, group].filter(Boolean).join(', ').toLowerCase() }, x)); forms[id] = f; };
    let note = '';
    if (cls === 'noun') {
      [['Plain', '', 'du', 'pl'], ['Object', 'acc', 'duacc', 'accp'], ['Of', 'gen', 'dugen', 'genp'], ['To, for', 'to', 'duto', 'top'], ['In, on, at, with', 'ins', 'duins', 'insp']].forEach(([r, a, b, c]) => { put('', r, 'One', mtnNoun(src, a)); put('', r, 'Two', mtnNoun(src, b)); put('', r, 'Many', mtnNoun(src, c)); });
      note = 'Unlike Valic, every noun takes the object form, living or not.';
    } else if (cls === 'verb') {
      const row = (r, o) => { put('', r, 'Now', mtnVerb(src, o)); put('', r, 'Past, seen', mtnVerb(src, { ...o, past: 1 })); put('', r, 'Past, heard', mtnVerb(src, { ...o, past: 1, heard: 1 })); put('', r, 'Will', mtnVerb(src, { ...o, fut: 1 })); };
      if (MTN_SL[k]) row({ up: 'Up', down: 'Down', across: 'Across', home: 'Home' }[k], {}); else { row('Plain', {}); row('Up', { sl: 'up' }); row('Down', { sl: 'down' }); row('Across', { sl: 'across' }); row('Home', { sl: 'home' }); }
      row('Not', { neg: 1 });
      if (!k) { const X = 'Made from the verb', F = { fold: true }; put(X, 'Make someone do it', 'Now', mtnVerb(src, { caus: 1 }), F); put(X, 'Make someone do it', 'Past, seen', mtnVerb(src, { caus: 1, past: 1 }), F); put(X, 'The one who does it', 'Now', mtnForm(src + ':rika'), F); put(X, 'The doing of it', 'Now', mtnForm(src + ':osa'), F); }
      note = '\u201cSeen\u201d is for what the speaker saw; \u201cheard\u201d is for what the speaker was told.';
    } else return null;
    return { slots, forms, frames: [], note, gendered: false, hv: true };
  }

  // ---------- Meereenese Valyrian: Astapori changes up to the split, then its own. One letter stands for one sound while the changes run ----------
  const MEE_IN = [['kh', 'X'], ['sh', 'S'], ['ch', 'C'], ['dh', 'Đ'], ['gh', 'Ɣ'], ['ng', 'ng'], ['rh', 'r'], ['vh', 'v'], ['th', 'T'], ['j', 'J'], ['ñ', 'Ñ']];
  const MEE_OUT = { X: 'kh', S: 'sh', C: 'ch', 'Đ': 'dh', 'Ɣ': 'gh', T: 'th', J: 'j', Y: 'y', 'Λ': 'ly', Q: 'ng', 'Ť': 't' };
  const MEV = 'aeiouyāēīōūȳ', MEC = '[^' + MEV + ']', MEF = '(?=[eiyēīȳ]|[aā]e)', MEVV = '[' + MEV + ']';
  const meeEnc = w => MEE_IN.reduce((a, [f, t]) => a.split(f).join(t), w);
  const meeDec = (w, late) => { w = w.replace(/Ñ(?=y)/g, late ? 'n' : 'Ñ'); let o = ''; for (const c of w) o += c === 'Ñ' ? (late ? 'ny' : 'ñ') : MEE_OUT[c] || c; return o; };
  const meeR = (...p) => w => p.reduce((a, [f, t]) => a.replace(new RegExp(f, 'g'), t), w);
  const meeN = w => (w.match(new RegExp('(?:[aā][eo]|' + MEVV + ')', 'g')) || []).length;
  const viaAst = f => (w, verb, pos) => meeEnc(f(w.replace(/J/g, 'j'), verb, pos));
  const MEE = {
    hloss: viaAst(AST.hloss), zj: viaAst(AST.zj), aphesis: meeR(['^([kq])i(?=[rl])', '$1']),
    // the swap spares o before st, kt and lv, and in verbs reaches u before rn
    swap: (w, verb, pos) => { const n = viaAst(AST.swap)(w, verb, pos), m = /^(.*)o((?:st|kt|lv|rg)[^e].*)$/.exec(w); return m && n === m[1] + 'u' + m[2] ? w : verb ? n.replace(/u(?=rn)/, 'o') : n; }, soft1: viaAst(AST.soft1), soft2: viaAst(AST.soft2),
    loss: w => meeR(['(' + MEVV + '|r)[ĐƔ]' + '(?=' + MEVV + ')', '$1'], ['[ao]on$', 'an'], ['eon$', 'ean'], ['uon$', 'on'])(w),
    meta: meeR(['ks', 'sk'], ['ps', 'sp'], ['ts', 'sŤ']), ht: viaAst(AST.ht), ia: w => viaAst(AST.ia)(w).replace(/([^aeiouyāēīōūȳ])ie$/, '$1e'), ae: viaAst(AST.ae),
    weak(w, verb) {
      if (verb) w = w.replace(new RegExp('(' + MEVV + MEC + ')e(?=man?$)'), '$1');
      if (meeN(w) < 3) return w;
      w = w.replace(new RegExp('^([aeiouāēīōū])([rv])[ei](?=[rnl]' + MEVV + ')'), (m, a, b) => b === 'v' || w.startsWith('n', m.length) ? a + b : m);
      return w.replace(new RegExp('^([pbdkgqm]|t(?=.r))([aeiou]|[aā]e)([rl])(?=' + MEVV + '+' + MEC + '+' + MEVV + ')'), (m, a, b, c) => a === 'd' && c === 'l' ? m : a + c);
    },
    pal: meeR(['(' + MEC + ')\\1(?=' + MEC + ')', '$1'], ['ill', 'eΛ'], ['ll' + MEF, 'Λ'], ['nn', 'Ñ'], ['ss', 's'], ['st' + MEF, 'S'], ['tt?' + MEF, 'C'], ['Ť' + MEF, 'C'], ['^d(?=[eē]|[aā]e)', 'S'], ['(?!^)d' + MEF, 'J'], ['^z' + MEF, 'S'], ['z' + MEF, 'J'], ['s' + MEF, 'S'], ['([yȳ])s(?!$)', '$1S'], ['n' + MEF, 'Ñ'], ['lJ', 'l']),
    h: meeR(['^h' + MEF, 'S'], ['h', '']),
    short: w => w.replace(/āe/g, 'a').replace(/[āēīōūȳ]/g, c => 'aeiouy'['āēīōūȳ'.indexOf(c)]).replace(/-/g, '').replace(/([aeiouy])\1/g, '$1'),
    glide: meeR(['^J', 'Y'], ['^[iy](?=' + MEC + ')', 'Ye'], ['^e(?=[lΛm]|n[kq])', 'Ye'], ['^u(?=[nÑ])', 'wa'], ['^u(?=' + MEVV + ')', 'w'], ['^o(?=a$)', 'w']),
    fin: (w, verb) => verb ? w.replace(/n$/, '') : viaAst(AST.fin)(w),
    w: meeR(['v(?![nrÑ])', 'w']),
    fric: meeR(['^gl', 'kl'], ['^b', 'f'], ['^d', 'T'], ['^t(?=o[lrΛ])', 'T'], ['^g', 'X'], ['^z', 's'], ['b', 'v'], ['d', 'Đ'], ['g', 'Ɣ']),
    sh: meeR(['(?!^)st(?=' + MEVV + ')', 'T'], ['(' + MEVV + ')st', '$1t'], ['s(?=[ptkqŤC])', 'S'], ['s$', 'S']),
    ng: meeR(['n$', 'Q']),
    y: meeR(['Ñy(?=' + MEC + ')', 'Ñi'], ['Ñy$', 'Ñi'], ['y', 'i'], ['(' + MEC + ')ie(?=' + MEC + ')', '$1i'], ['([aeiou])\\1', '$1']),
    drop(w, verb) {
      if (verb) w = w.replace(/ea$/, 'a');
      w = w.replace(new RegExp('(' + MEC + ')\\1', 'g'), '$1');
      const m = new RegExp('^(.*' + MEVV + ')(' + MEC + '+)(' + MEVV + ')$').exec(w); if (!m) return w;
      if (verb) return m[1] + m[2] + ({ i: 'e', e: 'e', u: 'o', o: 'o' }[m[3]] || 'a');
      const c = m[2], keep = c === 'Λ' || c.length > 1 && (/[rlwnmÑ]$/.test(c) || !/^[nÑmQ]/.test(c) && !/[CJŤ]$/.test(c));
      return m[1] + c.replace(/^p$/, keep ? 'p' : 'f') + (keep ? 'a' : '');
    },
    last: (w, verb) => verb ? w : w.replace(new RegExp('(' + MEVV + ')r$'), '$1l').replace(new RegExp('^(' + MEC + '*)i$'), '$1e').replace(new RegExp('^(' + MEC + '*)[eo]$'), '$1a'),
  };
  KINDS.mee = toks => toks;
  function meeApply(word, rules, opts) {
    const src = String(word).normalize('NFC').trim(), steps = [], flags = {}, pos = opts && opts.pos || '';
    if (/ /.test(src)) { const rs = src.split(/ +/).map(x => meeApply(x, rules, opts)); return { form: rs.map(r => r.form).join(' '), plain: rs.map(r => r.plain).join(' '), steps: rs.flatMap(r => r.steps), flags, tokens: tokenize(src) }; }
    const cap = src[0] && src[0] !== src[0].toLowerCase(), up = s => cap ? s[0].toUpperCase() + s.slice(1) : s, verb = pos ? /^verb/.test(pos) : /g[oa]n$/.test(src);
    let w = meeEnc(src.toLowerCase().replace(/-/g, '')), late = false;
    rules.forEach((r, ri) => {
      if (!r.engine || opts && opts.after != null && r.date != null && r.date <= opts.after) return;
      let n = w; if (r.engine.kind === 'mee' && MEE[r.engine.op]) n = MEE[r.engine.op](w, verb, pos); else try { n = meeEnc(show(KINDS[r.engine.kind](tokenize(meeDec(w, late)), r.engine, flags))); } catch (x) {}
      const b = up(meeDec(w, late)); if (r.engine.op === 'pal') late = true; const a = up(meeDec(n, late));
      if (n !== w && a !== b) steps.push({ id: r.id, name: r.name, before: b, after: a, ri }); w = n;
    });
    const f = up(meeDec(w, true)); return { form: f, plain: f, steps, flags, tokens: [] };
  }
  // pronunciation: stress on the last syllable but one unless an accent marks another; a last unstressed a is a weak [ə]
  function meeIpa(w, fin) {
    w = w.replace(/[’'-]/g, ''); const t = []; let acc = -1;
    const C = [['gh', 'ɣ'], ['dh', 'ð'], ['th', 'θ'], ['sh', 'ʃ'], ['kh', 'x'], ['ch', 'tʃ'], ['j', 'ʒ'], ['r', 'ɾ'], ['g', 'ɡ']];
    for (let i = 0; i < w.length;) {
      const a = AST_ACC[w[i]], c = a || w[i], nx = w[i + 1] || '', n2 = w[i + 2] || '';
      if ('aeiou'.includes(c)) { if (a) acc = t.length; if (c === 'a' && !a && nx === 'o') { t.push({ v: 'aw' }); i += 2; } else { t.push({ v: c }); i++; } continue; }
      if (w.startsWith('ng', i) && n2 !== 'h') { t.push({ c: 'ŋ', o: 'ng' }); i += 2; continue; }
      if (/^[nl]y/.test(w.substr(i, 2))) { t.push({ c: c === 'n' ? 'ɲ' : 'ʎ', o: c + 'y' }); i += 2; continue; }
      const m = C.find(([x]) => w.startsWith(x, i)), o = m ? m[0] : w[i]; t.push({ c: m ? m[1] : o === 'y' ? 'j' : o, o }); i += o.length;
    }
    t.forEach((x, k) => { const n = t[k + 1]; if (x.o === 'n' && n) { if (/^(k|gh|kh)$/.test(n.o || '')) x.c = 'ŋ'; if (n.o === 'q') x.c = 'ɴ'; } });
    const vi = t.map((x, k) => x.v ? k : -1).filter(k => k >= 0); if (vi.length < 2) return t.map(x => x.v || x.c).join('');
    let at = acc >= 0 ? acc : vi[fin ? vi.length - 1 : vi.length - 2], b = at; const z = t[t.length - 1]; if (z.v === 'a' && at !== t.length - 1) z.v = 'ə';
    if (b > 0 && t[b - 1].c) { b--; if (b > 0 && t[b - 1].c && /^[lrw]$/.test(t[b].o) && /^(p|t|k|q|gh|dh|v|f|th|kh|sh|m)$/.test(t[b - 1].o)) b--; }
    if (b > 0 && !t.slice(0, b).some(x => x.v)) b = 0;
    return t.map((x, k) => (k === b ? 'ˈ' : '') + (x.v || x.c)).join('');
  }
  const MEE_UP = { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú' }, meeAcc = s => /[áéíóú]/.test(s) ? s : s.replace(/([aeiou])([^aeiou]*)$/, (m, v, c) => MEE_UP[v] + c);
  // the last consonant before an old e or i
  const meePal = s => /(ch|sh|ng|gh|kh|ly|ny|j)$/.test(s) ? s : s.replace(/(th|dh|[tdzsn])$/, c => ({ th: 'sh', dh: 'j', t: 'ch', d: 'j', z: 'j', s: 'sh', n: 'ny' }[c]));
  // the stem on its own at the end of a word: a weak a stays after most pairs of consonants, and last r is l
  const meeBare0 = s => /y$/.test(s) && !/[nl]y$/.test(s) || !/[aeiouáéíóú]/.test(s) || /[aeiou]$/.test(s) ? s + 'a' : meeDec(MEE.last(MEE.drop(meeEnc(astPlain(s) + 'a').replace(/ny/g, 'Ñ').replace(/ly/g, 'Λ').replace(/y/g, 'Y'))), true);
  // (an accent on the stem is kept)
  const meeBare = s => { const f = meeBare0(s), p = astPlain(s); return f.startsWith(p.slice(0, -1)) ? s.slice(0, p.length - 1) + f.slice(p.length - 1) : f; };
  function meePlural(w, gender, M) {
    const P = M.plural || {}, k = w + '|' + (gender || ''); if (k in P) return P[k]; if (w in P) return P[w];
    return /[aeiou]$/.test(w) ? w + 'sh' : meePal(w);
  }
  function meeParadigm(lang, base, cls, gender) {
    const M = lang.morphology, slots = [], forms = {}; if (/\s/.test(base)) return null;
    const cap = base[0] !== base[0].toLowerCase(), up = f => cap && f ? f[0].toUpperCase() + f.slice(1) : f, w = base.toLowerCase(), N = M.notes || {}; let note = '';
    const put = (group, r, c, f, o) => { const id = [group, r, c].filter(Boolean).join('|'); slots.push(Object.assign({ id, group, row: r, col: c, label: [r, c, group].filter(Boolean).join(', ').toLowerCase() }, o)); forms[id] = f; };
    if (cls === 'noun') {
      const pl = meePlural(w, gender, M), v = f => /^[aeiouáéíóú]/.test(f), ter = gender === 'ter', sg = up(w), P = pl && up(pl), row = (r, s, p) => { put('', r, 'Singular', s); if (P && p) put('', r, 'Plural', p); };
      const the = ter ? (v(w) ? 'w’' : 'we ') + sg : (v(w) ? 'y’' : 'ye ') + sg, a = (v(w) ? 'm’' : 'ma ') + sg;
      row('Plain', sg, P); row('“the”', the, P && (v(pl) ? 'p’' : 'pa ') + P); row('“a”', a);
      row('“of the”', v(w) ? 'es ' + the : (ter ? 'ewe ' : 'ej ') + sg, P && (v(pl) ? 'shp’' : 'eshpa ') + P); row('“of a”', 'esh ' + a);
      note = P ? '' : N.noPl || '';
    } else if (cls === 'adj') {
      put('', 'Singular', '', up(w)); put('', 'Plural', '', up((M.adjPl || {})[w] || (/a$/.test(w) ? w : meePal(w)))); note = N.adj || '';
    } else if (cls === 'verb') {
      const m = /^(.*?)([aeoáéó])$/.exec(w); if (!m) return null; const plain = astPlain(w), fx = (M.fixed || {})[plain] || {};
      const T = astPlain(m[2]), F = m[2] !== T || !/[aeiou]/.test(m[1]), K = m[1], pr = (M.pres || {})[plain] || K, pK = /[aeiou]$/.test(K) && T === 'a' ? K + 'sh' : meePal(K), A = f => F ? f : meeAcc(f), L = s => F ? meeAcc(s) : s;
      const six = (g, t, a, o) => a && a.forEach((f, i) => { if (f) put(g, t, AST_P[i], up(f), o); });
      const y = /y$/.test(K) && !/[nl]y$/.test(K) ? 'i' : 'e', pp = meePal(pr);
      const pf = (M.perf || {})[plain] || K + ({ a: 'edh', e: y + 'dh', o: 'udh' }[T]), long = /[aeiou]dh$/.test(pf) && pf.length > K.length + 1, q = long ? A(K) + pf.slice(K.length) : pf, qp = meePal(q);
      six('Indicative', 'Present', fx.pres || (T === 'a' ? [pr + 'ang', meeBare(pr), pr + 'ash', meeBare(pp), pr + 'ath', pp + 'ish'] : T === 'e' ? [pr + 'ing', meeBare(pr), pr + 'ish', meeBare(pr), pr + 'ith', y === 'i' ? K + 'ij' : L(K + 'ej')] : [pr + 'ung', meeBare(pr), pr + 'ush', meeBare(pp), pr + 'uth', pr + 'uj']));
      const il = T === 'a' && !F ? pK + 'il' : pK + 'íl', S = T === 'a' ? A(pK) : pK;
      six('Indicative', 'Future', fx.fut || ['ng', '', 'sh', '', 'th'].map(e => K + (T === 'e' ? 'ezliwa' : 'ozliwa') + e).concat(K + (T === 'e' ? 'ezliwish' : 'ozliwish')));
      six('Indicative', 'Past, ongoing', fx.past || [S + 'ileng', il, S + 'ilesh', S + 'iling', S + 'ileth', S + 'ilish']);
      six('Indicative', 'Past, finished', fx.perf || (long ? [q + 'ang', L(pf), q + 'ash', L(meePal(pf)), q + 'ath', qp + 'ish'] : [pf + 'ang', meeBare(pf), pf + 'ash', meeBare(meePal(pf)), pf + 'ath', meePal(pf) + 'ish']));
      six('Indicative', 'Past, finished (other forms)', fx.perf2);
      six('Subjunctive', 'Present', fx.sub || [pK + 'ín', il, S + 'ilash', il, S + 'ilath', S + 'ilish']);
      const e = y === 'i' ? 'i' : 'e'; six('Conditional', 'Would', fx.cond || (T === 'a' ? [pK + 'ing', meeBare(K), pK + 'ish', pK + 'ij', pK + 'eth', pK + 'ij'] : T === 'e' ? [K + e + 'shing', K + MEE_UP[e] + 'sh', K + e + 'shish', K + MEE_UP[e] + 'shch', K + e + 'sheth', K + MEE_UP[e] + 'sh'] : [K + 'ushing', K + 'úsh', K + 'ushish', K + 'úshch', K + 'usheth', K + 'úsh']));
      for (const [t, a] of fx.more || []) six('Other tenses', t, a);
      const o = (r, f) => f && put('Commands and other forms', r, '', up(f)), x = fx.other || {}, pt = x.ptc || K + ({ a: 'al', e: F ? 'íl' : 'il', o: 'ul' }[T]);
      const c1 = meeAcc(plain); o('Command, to one', x.c1 || (/[aeiou].*[aeiou]/.test(plain) ? c1 : plain)); o('Command, to one (other form)', x.c1b || K + ({ a: 'ásh', e: 'ísh', o: 'úsh' }[T]));
      o('Command, to many', x.c2 || K + ({ a: 'adhá', e: 'ijé', o: 'udhó' }[T])); o('Command, to many (other form)', x.c2b || K + ({ a: 'athásh', e: 'ishísh', o: 'uthúsh' }[T]));
      o('Doing (participle)', pt); o('Done (participle)', x.pp || (long ? L(pf) : meeBare(pf))); o('To have done (after ⟦onyeshkh⟧)'.replace(/[⟦⟧]/g, ''), x.inf || (long ? K + ({ a: 'edhá', e: 'idhá', o: 'udhá' }[T]) : pf + 'a'));
      if (!fx.noPass) six('Passive (mazmá + participle)', 'Is …', ['mazmang', 'mazma', 'mazmash', 'mazma', 'mazmath', 'mazmish'].map(x => x + ' ' + pt), { fold: true });
      note = fx.note || N.verb || '';
    } else return null;
    return { slots, forms, frames: [], note, gendered: cls === 'noun', hv: true };
  }
  // end of Meereenese Valyrian
  // ---------- Stormish Oldtongue: its changes from Eastern Oldtongue. Stress is always on the first syllable, so the forms carry no stress mark ----------
  const TV = '[iea\u0254ou\u0259]', TC = '(?:k\u02b7|g\u02b7|[ptkbdgfv\u03b8\u00f0szxhmn\u014brlwj\u0283\u0263])', TN = '(?:' + TV + '\u02d0?)', TL = '(' + TV + '\u02d0?)';
  const tR = (a, f = 'g') => new RegExp(a, f), tSyl = w => (w.match(tR(TN)) || []).length;
  // the first vowel is stressed: do something to it, or to all the others
  const tHead = (w, f) => { const m = tR('^' + TC + '*' + TN, '').exec(w); return m ? f(m[0]) + w.slice(m[0].length) : w; }, tTail = (w, f) => { const m = tR('^' + TC + '*' + TN, '').exec(w); return m ? m[0] + f(w.slice(m[0].length)) : w; };
  const STO = [
    w => w.replace(/^\u014b/, 'g'),
    w => w.replace(/^x/, 'h'),
    w => w.replace(tR(TL + '([bdg])(?=' + TV + ')'), (m, a, c) => a + { b: 'v', d: '\u00f0', g: '\u0263' }[c]),
    w => w.replace(tR(TL + '(k\u02b7|[tkf\u03b8x])(?=[rlw]?' + TV + ')'), (m, a, c) => a + { t: 'd', k: 'g', 'k\u02b7': 'g\u02b7', f: 'v', '\u03b8': '\u00f0', x: '\u0263' }[c]).replace(tR(TL + 's(?=' + TV + ')'), '$1z'),
    w => w.replace(/ajj/g, 'aj').replace(/aj/g, '\u0254j'),
    w => w.replace(tR('[ae](?=(?:' + TC + '+u|w))'), c => c === 'a' ? '\u0254' : 'o'),
    w => { w = w.replace(/^h(?=[rlm])/, '').replace(tR('(' + TV + ')h(?!' + TV + ')'), '$1\u02d0').replace(tR('(' + TC + ')h'), '$1');
      for (let i = 0; i < 3; i++) w = w.replace(tR('(' + TV + ')h(' + TV + ')'), (m, a, b) => a === b ? a + '\u02d0' : a + (/[ie]/.test(a + b) ? 'j' : 'w') + b); return w; },
    w => tSyl(w) > 1 ? w.replace(tR(TV + '$'), '\u0259') : w,
    w => w.replace(tR(TL + 'z(?=' + TV + ')'), '$1r'),
    w => { for (let i = 0; i < 3; i++) w = w.replace(tR('(' + TV + ')(\u02d0?)\u0263(' + TV + ')(\u02d0?)'), (m, a, l, b, k) => b === a || b === '\u0259' ? a + '\u02d0' : a + l + (/[ie]/.test(a + b) ? 'j' : 'w') + b + k); return w.replace(/\u0263/g, ''); },
    w => tSyl(w) < 2 ? w : w.replace(tR('(' + TL + TC + '|[rlmn\u014bs]' + TC + '|j)\u0259$'), (m, a) => /[mn\u014b][rlwj]$|s[rlwmn]$|r[l]$|l[r]$|\u02b7$/.test(a) ? m : a),
    w => tTail(w, s => s.replace(tR('[iea\u0254ou](?![\u02d0j])'), '\u0259')),
    w => w.replace(/k\u02b7/g, 'f').replace(/g\u02b7/g, 'w'),
    w => { const at = []; for (let i = 0; i < w.length; i++) if (w[i] === '\u0259') at.push(i); let last = 99;
      for (const i of at.reverse()) { if (last - i < 4) continue; if (tR(TN + 'j?' + TC + '$', '').test(w.slice(0, i)) && tR('^' + TC + TV, '').test(w.slice(i + 1)) && w[i - 1] !== w[i + 1]) { w = w.slice(0, i) + w.slice(i + 1); last = i; } } return w; },
    w => w.replace(/m([rl])/g, 'mb$1').replace(/n([rl])/g, 'nd$1').replace(/lr/g, 'ldr').replace(/sr/g, 'str').replace(/\u014b([rl])/g, '\u014bg$1'),
    w => w.replace(/a(?=\u02d0?[mn\u014b])/g, '\u0254'),
    w => w.replace(/\u03b8/g, 't'),
    w => w.replace(tR('^s(?=[rlw]?' + TV + ')'), 'z').replace(/^f/, 'v'),
    w => w.replace(/\u00f0/g, 'd'),
    w => w.replace(/o\u02d0/g, 'u\u02d0').replace(/\u0254\u02d0/g, 'o\u02d0').replace(/a\u02d0/g, '\u0254\u02d0'),
    w => w.replace(tR('e(?=r(?:' + TC + '|$))'), 'a'),
    w => w.replace(tR(TL + 'v(?=' + TV + ')'), '$1w'),
    w => w.replace(/sk/g, '\u0283'),
    w => tHead(w, s => s.replace(/u$/, 'o')),
    w => w.replace(tR('(' + TC + ')([rlmn])$'), (m, a, b) => /[rlwj]/.test(a) || a === b ? m : a + '\u0259' + b).replace(/([rl])([kgmfx])$/, '$1\u0259$2'),
    w => w.replace(tR(TL + 'g(?=' + TV + ')'), '$1\u0263'),
    w => tTail(w, s => s.replace(/\u0254\u02d0?j/g, 'i').replace(/ii/g, 'i')),
    w => w.replace(/([\u0254ou]\u02d0?)x/g, '$1f'),
    w => w.replace(/([mn\u014b])t/g, '$1d').replace(/([mn\u014b])k/g, '$1g').replace(/([mn\u014b])s/g, '$1z'),
    w => w.replace(tR('(' + TC + ')[td](?=[^rl\u0259iea\u0254ou\u02d0w])'), '$1').replace(tR('(' + TC + ')\\1'), '$1'),
    w => tTail(w, s => s.replace(tR('\u0259w\u0259(?=' + TC + ')'), 'u').replace(tR('\u0259w(?!' + TV + ')'), 'u')),
  ];
  const STO_Y = [7270, 7130, 7000, 6850, 6700, 6540, 6380, 6220, 6050, 5880, 5700, 5520, 5350, 5170, 5000, 4830, 4650, 4480, 4300, 4130, 3960, 3790, 3610, 3440, 3270, 3090, 2910, 2740, 2560, 2380, 2190];
  const stoRun = (w, from, to) => STO.reduce((a, f, i) => STO_Y[i] <= from && STO_Y[i] > to ? f(a) : a, w);
  // the article "uda" (6,600 BC) takes the place of a short last vowel
  const stoThe = w => tSyl(w) > 1 && /[^\u02d0]$/.test(w) && tR(TV + '$').test(w) ? w.slice(0, -1) + 'u\u00f0a' : tR('[' + TV.slice(1, -1) + '\u02d0]$').test(w) ? w + 'wu\u00f0a' : w + 'u\u00f0a';
  // a source: "a", "a+b" (joined 5,400 BC), and then :osa (doing), :ta (past), :rika (doer), :caus (make)
  function stoSrc(s) { const [x, k] = s.split(':'), [w, b] = x.split('+'); return { w, b, k }; }
  function stoForm(src, o = {}) { let { w, b, k } = stoSrc(src); const vf = x => tR(TV + '$').test(x);
    const add = x => { if (k === 'osa') x = x.replace(/(aj|[iea\u0254ou])$/, '') + 'osa'; else if (k) x += { ta: 'ta', rika: 'rika', caus: 'grajl\u0254s' }[k];
      if (o.pl) x += vf(x) || /aj$/.test(x) ? 'ra' : 'ira'; if (o.loud) x += vf(x) || /aj$/.test(x) ? 'ma' : 'ama'; if (o.past) x += 'ta';
      x = stoRun(x, 9999, 6600); if (o.the) x = stoThe(x); if (o.ins) x = stoRun(x, 6600, 6100) + 'ka'; return stoRun(x, o.ins ? 6100 : 6600, 5400); };
    let z = b ? stoRun(w, 9999, 5400) + add(b) : add(w); if (o.call) { z = stoRun(z, 5400, 3300); return stoRun(z.replace(/\u0259$/, '') + (/[iea\u0254ou\u02d0]$/.test(z) ? 'w' : '') + 'o\u02d0', 3300, 0); } return stoRun(z, 5400, 0); }
  const stoNoun = (src, o) => stoForm(src, o);
  // helping words stand before the verb; "not" (once "dust") after it
  const STO_AUX = { on: ['\u0283\u0254', '\u0283\u0254d'], will: ['tron', 'trond'] };
  function stoVerb(src, o = {}) { const aux = o.on ? STO_AUX.on : o.will ? STO_AUX.will : null; return (aux ? aux[o.past ? 1 : 0] + ' ' + stoForm(src) : stoForm(src, { past: o.past, call: o.call })) + (o.neg ? ' r\u0254' : ''); }
  function stoApply(word, rules, opts) {
    const cap = !!word[0] && /[A-Z]/.test(word[0]), up = f => cap && f ? f[0].toUpperCase() + f.slice(1) : f, steps = [];
    if (/ /.test(word.trim())) { const rs = word.trim().split(/ +/).map(x => stoApply(x, rules, opts)), f = rs.map(x => x.form).join(' '), seen = {}; rs.forEach(x => x.steps.forEach(z => { seen[z.ri] = seen[z.ri] || z; })); return { form: f, plain: f, steps: Object.values(seen).sort((a, b) => a.ri - b.ri), flags: {}, marked: f }; }
    let w = word.toLowerCase().replace(/[-+=]/g, '').replace(/kh/g, 'x');
    rules.forEach((r, ri) => { if (opts.after != null && r.date != null && r.date <= opts.after) return;
      const n = r.engine?.kind === 'sto' ? STO[r.engine.n - 1](w) : stoOther(r, w); if (n !== w) steps.push({ id: r.id, name: r.name, before: up(w), after: up(n), ri }); w = n; });
    return { form: up(w), plain: up(w), steps, flags: {}, marked: w };
  }
  function stoOther(r, w) { if (!r.engine) return w; try { return show(KINDS[r.engine.kind](tokenize(w), r.engine, {})); } catch (x) { return w; } }
  KINDS.sto = toks => toks;
  function stoIpa(w) { w = w.replace(/-/g, ''); return (tSyl(w) > 1 ? '\u02c8' : '') + w.replace(/g/g, '\u0261').replace(/\u0254j/g, '\u0254\u026a\u032f'); }
  function stoParadigm(lang, src, cls) {
    if (!src || /\s/.test(src)) return null; src = src.replace(/[-=]|\+(?=(?:osa|rika)$)/g, ''); const slots = [], forms = {};
    const put = (group, r, c, f, x) => { const id = [group, r, c].filter(Boolean).join('|'); slots.push(Object.assign({ id, group, row: r, col: c, label: [r, c, group].filter(Boolean).join(', ').toLowerCase() }, x)); forms[id] = f; };
    let note = '';
    if (cls === 'noun') {
      [['Plain', {}], ['Loud object', { loud: 1 }], ['In, on, with', { ins: 1 }], ['Called', { call: 1 }]].forEach(([r, o]) => { put('', r, 'One', stoNoun(src, o)); put('', r, 'Many', stoNoun(src, { ...o, pl: 1 })); if (!o.call) { put('', r, 'The one', stoNoun(src, { ...o, the: 1 })); put('', r, 'The many', stoNoun(src, { ...o, pl: 1, the: 1 })); } });
      note = 'The loud form is only for an object that stands first in the sentence. The called form is for shouting to someone.';
    } else if (cls === 'verb') {
      [['Plain', {}], ['Going on', { on: 1 }], ['Will', { will: 1 }], ['Not', { neg: 1 }]].forEach(([r, o]) => { put('', r, 'Now', stoVerb(src, o)); put('', r, 'Past', stoVerb(src, { ...o, past: 1 })); });
      put('', 'Shouted order', 'Now', stoVerb(src, { call: 1 }));
      if (!stoSrc(src).k) { const X = 'Made from the verb', F = { fold: true }; put(X, 'Make someone do it', 'Now', stoForm(src + ':caus'), F); put(X, 'The one who does it', 'Now', stoForm(src + ':rika'), F); put(X, 'The doing of it', 'Now', stoForm(src + ':osa'), F); }
      note = 'The verb is the same for every person.';
    } else return null;
    return { slots, forms, frames: [], note, gendered: false, hv: true };
  }
  // end of Stormish Oldtongue
  // ---------- Late Tridentine Oldtongue: its changes from Tridentine Oldtongue. Stress is always on the first syllable, so the forms carry no stress mark ----------
  const LtV = '[iea\u0254ou\u00e6]', LtC = '(?:k\u02b7|t\u0283|d\u0292|[ptkbdgfv\u03b8\u00e7szxhmn\u014b\u0272rlwj\u0283\u0292\u0263c\u025f\u028e])', LtX = LtC.replace('j', ''), LtN = LtV + '\u02d0?';
  const ltR = (a, f = 'g') => new RegExp(a, f), ltSyl = w => (w.match(ltR(LtN)) || []).length;
  const ltFront = /[ie\u00e6]/;
  const ltTail = (w, f) => { const m = ltR('^' + LtC + '*' + LtN, '').exec(w); return m ? m[0] + f(w.slice(m[0].length)) : w; };
  const LTR = [
    w => w.replace(/^s(?=[tkbdg])/, ''),
    w => w.replace(/\u00e7l/g, '\u028e').replace(/\u00e7/g, 'j').replace(/^j(?=[mnrl])/, '').replace(ltR('(' + LtC + ')j(?!' + LtV + ')'), '$1').replace(ltR('(' + LtV + ')j(?!' + LtV + ')'), '$1\u02d0'),
    w => w.replace(/^\u014b/, '\u0272'),
    w => w.replace(ltR('(' + LtV + ')\u02d0?x+(?![x' + LtV.slice(1, -1) + 'rlw])'), '$1\u02d0').replace(/x+/g, 'h'),
    w => w.replace(ltR('(^|' + LtV + '\u02d0?|[sn\u014bmrl])(k\u02b7|[tkbdgf\u03b8hs])l(?=' + LtV + ')'), '$1$2j'),
    w => w.replace(ltR('(k\u02b7|[tkbdgf\u03b8hs])r(?=' + LtV + ')'), '$1j'),
    w => w.replace(ltR('(' + LtN + ')([bdg])(?=' + LtV + ')'), (m, a, c) => a + { b: 'v', d: 'l', g: '\u0263' }[c]),
    w => w.replace(/[\u03b8hs]j/g, '\u0283').replace(/^h/, ''),
    w => { w = w.replace(/[h\u0263]/g, ''); for (let i = 0; i < 3; i++) w = w.replace(ltR('(' + LtV + ')\u02d0?\\1\u02d0?'), '$1\u02d0'); return w; },
    w => w.replace(/k\u02b7j/g, 'pj').replace(/kj/g, 'c').replace(/gj/g, '\u025f'),
    w => w.replace(/tj/g, 't\u0283').replace(/dj/g, 'd\u0292'),
    w => w.replace(/k\u02b7(?=[ie\u00e6])/g, 't').replace(/k\u02b7/g, 'p'),
    w => w.replace(ltR('(^|' + LtN + ')s(?=' + LtV + ')'), '$1h'),
    w => w.replace(/\u03b8/g, 's'),
    w => { const f = ltFront.test((w.match(ltR(LtV, '')) || [''])[0]); return ltTail(w, s => f ? s.replace(/a/g, '\u00e6').replace(/[\u0254o]/g, 'e').replace(/u/g, 'i') : s.replace(/\u00e6/g, 'a')); },
    w => w.replace(/o/g, 'u'),
    w => w.replace(/\u0254/g, 'o'),
    w => w.replace(ltR('(' + LtV + ')\u02d0?s(?=[^' + LtV.slice(1, -1) + 's\u02d0])'), '$1\u02d0'),
    w => w.replace(ltR('(' + LtN + ')([ptk])(?=' + LtV + LtX + '(?:' + LtC + '|$))'), (m, a, c) => a + { p: 'b', t: 'd', k: 'g' }[c]),
    w => w.replace(ltR('(' + LtN + ')[ptkbdg]$'), '$1'),
    w => w.replace(/w/g, 'v'),
    w => w.replace(ltR('(' + LtV + ')(\u02d0?)l(?=' + LtC + '|$)'), (m, a) => a === 'u' ? 'u\u02d0' : a + 'u'),
    w => w.replace(/e\u02d0/g, 'ei').replace(/o\u02d0/g, 'ou'),
    w => w.replace(/m$/, 'n').replace(/\u014b$/, 'n'),
    w => { w = w.replace(ltR('(' + LtN + ')h(?=' + LtV + ')'), '$1'); for (let i = 0; i < 3; i++) w = w.replace(ltR('(' + LtV + ')\u02d0?\\1\u02d0?'), '$1\u02d0'); return w; },
    w => w.replace(/d\u0292/g, '\u0292'),
    w => w.replace(ltR('(^|' + LtC + ')[ie](?=[ao\u00e6])', ''), '$1j').replace(/^u(?=[ae\u00e6io])/, 'v').replace(/jj/, 'j').replace(/([\u0272\u028ec\u025f\u0283\u0292])j/g, '$1'),
  ];
  const LTR_Y = [6730, 6560, 6390, 6210, 6040, 5870, 5700, 5520, 5350, 5180, 5000, 4830, 4650, 4480, 4300, 4130, 3960, 3780, 3610, 3440, 3260, 3090, 2910, 2740, 2570, 2400, 2230];
  const ltrRun = (w, from = 9999, to = 0) => LTR.reduce((a, f, i) => LTR_Y[i] <= from && LTR_Y[i] > to ? f(a) : a, w);
  const ltEndV = w => ltR(LtV + '$', '').test(w);
  // a source: "a", "a+b" (joined 5,000 BC), and then :osa (doing), :rika (doer), :caus (make)
  function ltrBase(s) { let [w, k] = s.split(':'); if (k === 'osa') return w.replace(ltR(LtV + '$', ''), '') + 'osa'; return w + ({ rika: 'rika', caus: 'gr\u00e6l\u0254s' }[k] || ''); }
  // f gives the last part of the word as it was in the year `to`; the first part of a compound joins it then
  function ltrBuild(s, f) { const [a, b] = s.split('+'); return b ? ltrRun(ltrRun(a, 9999, 5000) + f(ltrBase(b), 5000), 5000) : f(ltrBase(a), 0); }
  const ltrForm = s => ltrBuild(s, (w, to) => ltrRun(w, 9999, to));
  const LTR_CASE = { acc: ['ama', 'ma', 'rama'], gen: ['isa', 'sa', 'risa'], dat: ['ara', 'ra', 'rara'], ins: ['aka', 'ka', 'raka'], pl: ['ira', 'ra'] };
  const LTR_OWN = { 1: 'obis', 2: 'baris', 3: 'senis', 4: 'l\u0254ris', 5: 'garis', 6: 'toris' }, LTR_WHO = { 1: 'ob', 2: 'bar', 3: '', 4: 'l\u0254r', 5: 'gar', 6: 'tor' };
  const ltrNoun = (s, c, pl) => ltrBuild(s, (w, to) => ltrRun(w + (!c ? pl ? ltEndV(w) ? 'ra' : 'ira' : '' : pl ? LTR_CASE[c][2] : LTR_CASE[c][ltEndV(w) ? 1 : 0]), 9999, to));
  // my, your ... lean on the noun, and the persons on the verb, from 5,780 BC
  const ltLean = (a, e) => !e ? a : ltEndV(a) && ltR('^' + LtV, '').test(e) ? (ltSyl(a) > 1 ? a.slice(0, -1) + e : a + e) : ltEndV(a) || ltR('^' + LtV, '').test(e) ? a + e : a + 'a' + e;
  const ltrOwn = (s, p) => ltrBuild(s, (w, to) => ltrRun(ltLean(ltrRun(w, 9999, 5780), LTR_OWN[p]), 5780, to));
  const ltrVerb = (s, p, o = {}) => ltrBuild(s, (w, to) => { let a = ltLean(ltrRun(w + (o.past ? 'ta' : ''), 9999, 5780), LTR_WHO[p]); if (o.it) a = ltEndV(a) ? a + 'ru\u02d0' : /r$/.test(a) ? a + 'u\u02d0' : a + (/b$/.test(a) ? 'ju\u02d0' : 'aru\u02d0'); return ltrRun(a, 5780, to); });
  function ltrApply(word, rules, opts) {
    const cap = !!word[0] && /[A-Z\u00c7]/.test(word[0]), up = f => cap && f ? f[0].toUpperCase() + f.slice(1) : f, steps = [];
    if (/ /.test(word.trim())) { const rs = word.trim().split(/ +/).map(x => ltrApply(x, rules, opts)), f = rs.map(x => x.form).join(' '), seen = {}; rs.forEach(x => x.steps.forEach(z => { seen[z.ri] = seen[z.ri] || z; })); return { form: f, plain: f, steps: Object.values(seen).sort((a, b) => a.ri - b.ri), flags: {}, marked: f }; }
    let w = word.toLowerCase().replace(/[-+=]/g, '');
    rules.forEach((r, ri) => { if (opts.after != null && r.date != null && r.date <= opts.after) return;
      const n = r.engine?.kind === 'ltr' ? LTR[r.engine.n - 1](w) : ltrOther(r, w); if (n !== w) steps.push({ id: r.id, name: r.name, before: up(w), after: up(n), ri }); w = n; });
    return { form: up(w), plain: up(w), steps, flags: {}, marked: w };
  }
  function ltrOther(r, w) { if (!r.engine) return w; try { return show(KINDS[r.engine.kind](tokenize(w), r.engine, {})); } catch (x) { return w; } }
  KINDS.ltr = toks => toks;
  function ltrIpa(w) { w = w.replace(/-/g, ''); return (ltSyl(w.replace(/(?:[ao]u|ei)/g, 'a')) > 1 ? '\u02c8' : '') + w.replace(/g/g, '\u0261').replace(/([aoe\u00e6])u/g, '$1\u028a\u032f').replace(/ei/g, 'e\u026a\u032f'); }
  function ltrParadigm(lang, src, cls) {
    if (!src || /\s/.test(src)) return null; src = src.replace(/[-=]|\+(?=(?:osa|rika)$)/g, ''); const slots = [], forms = {}, F = { fold: true };
    const put = (group, r, c, f, x) => { const id = [group, r, c].filter(Boolean).join('|'); slots.push(Object.assign({ id, group, row: r, col: c, label: [r, c, group].filter(Boolean).join(', ').toLowerCase() }, x)); forms[id] = f; };
    let note = '';
    if (cls === 'noun') {
      [['Plain', null], ['Object', 'acc'], ['Of, part of', 'gen'], ['To, for', 'dat'], ['In, on, with', 'ins']].forEach(([r, c]) => { put('', r, 'One', ltrNoun(src, c)); put('', r, 'Many', ltrNoun(src, c, 1)); });
      ['my', 'your', 'his, her, its', 'our', 'your (many)', 'their'].forEach((r, i) => put('With an owner', r, 'One', ltrOwn(src, i + 1), F));
      note = 'The object form is for a finished act. An act that is going on, or does not happen, takes the form for \u201cof, part of\u201d.';
    } else if (cls === 'verb') {
      const not = src === 'fe';
      ['I', 'you', 'he, she, it', 'we', 'you (many)', 'they'].forEach((r, i) => [['Now', {}], ['Now, \u201cit\u201d', { it: 1 }], ['Past', { past: 1 }], ['Past, \u201cit\u201d', { past: 1, it: 1 }]].forEach(([c, o]) => put('', r, c, ltrVerb(src, i + 1, o))));
      if (!not && !/:/.test(src)) { const X = 'Made from the verb'; put(X, 'The doing of it', 'Now', ltrForm(src + ':osa'), F); put(X, 'The one who does it', 'Now', ltrForm(src + ':rika'), F); if (src !== 'tune') put(X, 'Make someone do it', 'Now', ltrForm(src + ':caus'), F); }
      note = not ? 'The main verb follows and stays bare.' : 'The \u201cit\u201d forms are for a thing that is already known. For \u201cnot\u201d, the bare verb follows a form of \u201cfe\u201d. For \u201cwill\u201d, \u201cthe doing of it\u201d comes before \u201cgo\u201d.';
    } else return null;
    return { slots, forms, frames: [], note, gendered: false, hv: true };
  }
  // end of Late Tridentine Oldtongue
  // ---------- Yunkish Valyrian: Astapori with four later changes; its tables are Astapori's, said with the accent ----------
  const YUN = {
    d: w => w.replace(/dh/g, 'd').replace(/Dh/g, 'D'),
    w: w => w.replace(/v(?=[ouóú])/g, 'w').replace(/V(?=[ouóú])/g, 'W'),
    th: w => w.replace(/ht/g, 'th'),
    zdl: w => w.replace(/zl/g, 'zdl'),
  };
  const yunSay = w => YUN.zdl(YUN.th(YUN.w(YUN.d(w))));
  KINDS.yun = toks => toks;
  function yunApply(word, rules, opts) {
    const src = String(word).normalize('NFC').trim(), steps = []; let w = src;
    rules.forEach((r, ri) => {
      if (!r.engine || opts && opts.after != null && r.date != null && r.date <= opts.after) return;
      let n = w; if (YUN[r.engine.op]) n = YUN[r.engine.op](w); else try { n = show(KINDS[r.engine.kind](tokenize(w), r.engine, {})); } catch (x) {}
      if (n !== w) steps.push({ id: r.id, name: r.name, before: w, after: n, ri }); w = n;
    });
    return { form: w, plain: w, steps, flags: {}, tokens: [] };
  }
  function yunParadigm(lang, base, cls, gender) {
    const p = astParadigm(lang, base, cls, gender); if (!p) return p;
    for (const k in p.forms) p.forms[k] = yunSay(p.forms[k]);
    const M = lang.morphology, b = astPlain(base.toLowerCase());
    if (cls === 'verb' && !(M.fixed || {})[b]) {
      const las = ['lan', 'la', 'las', 'li', 'lat', 'lis'];
      const at = p.slots.findIndex(s => s.row === 'Future'), add = AST_P.map((who, i) => { const id = 'Indicative|Happening now|' + who; p.forms[id] = las[i] + ' ' + base; return { id, group: 'Indicative', row: 'Happening now', col: who, label: (who + ', happening now').toLowerCase() }; });
      p.slots.splice(at < 0 ? p.slots.length : at, 0, ...add);
    }
    return p;
  }
  // end of Yunkish Valyrian
  // ---------- Late Aquiline Oldtongue: its changes from Aquiline Oldtongue. Stress is always on the first syllable, so the forms carry no stress mark ----------
  const LaV = '[iea\u0254ou\u025b]', LaC = '(?:t\u0283|d\u0292|[ptkbdgfv\u03b8szxhmn\u014brlwj\u0283\u0292\u0263c\u025f])', LaN = LaV + '\u02d0?', LaS = LaV.slice(1, -1);
  const laR = (a, f = 'g') => new RegExp(a, f), laSyl = w => (w.match(laR(LaN)) || []).length, laEndV = w => laR(LaV + '$', '').test(w);
  const laTail = (w, f) => { const m = laR('^' + LaC + '*' + LaN, '').exec(w); return m ? m[0] + f(w.slice(m[0].length)) : w; };
  const LPO = [
    w => w.replace(/^s(?=[tkbdgp])/, ''),
    w => w.replace(/^\u014b/, 'n'),
    w => w.replace(laR('(' + LaV + ')\u02d0?x+(?![x' + LaS + 'rlw])'), '$1\u02d0').replace(/x+/g, 'h'),
    w => w.replace(laR('(^|' + LaN + '|[sn\u014bmrl])([ptkbdgf\u03b8h\u0283s])l(?=' + LaV + ')'), '$1$2j'),
    w => w.replace(laR('([kgh])r(?=' + LaV + ')'), '$1j'),
    w => w.replace(laR('(' + LaN + ')([bg])(?=' + LaV + ')'), (m, a, c) => a + { b: 'v', g: '\u0263' }[c]),
    w => w.replace(/[hs\u0283]j/g, '\u0283').replace(/^h/, ''),
    w => { w = w.replace(/[h\u0263]/g, ''); for (let i = 0; i < 3; i++) w = w.replace(laR('(' + LaV + ')\u02d0?\\1\u02d0?'), '$1\u02d0'); return w; },
    w => w.replace(/kj/g, 'c').replace(/gj/g, '\u025f'),
    w => w.replace(/\u03b8/g, 'f'),
    w => w.replace(/([c\u025f])a/g, '$1\u025b'),
    w => w.replace(/\u025b/g, 'e').replace(/ee\u02d0?|e\u02d0e/g, 'e\u02d0'),
    w => w.replace(laR('(' + LaN + ')([sf\u0283])(?=' + LaV + ')'), (m, a, c) => a + { s: 'z', f: 'v', '\u0283': '\u0292' }[c]),
    w => { const f = /[ie]/.test((w.match(laR(LaV, '')) || [''])[0]); return laTail(w, s => f ? s.replace(/[a\u0254o]/g, 'e').replace(/u/g, 'i').replace(/ee\u02d0?/g, 'e\u02d0') : s); },
    w => w.replace(/o/g, 'u'),
    w => w.replace(/\u0254/g, 'o'),
    w => w.replace(laR('(' + LaV + ')\u02d0?s(?=[^' + LaS + 's\u02d0])'), '$1\u02d0'),
    w => w.replace(laR('(' + LaN + ')([ptk])(?=' + LaV + LaC + '(?:' + LaC.replace('j', '') + '|$))'), (m, a, c) => a + { p: 'b', t: 'd', k: 'g' }[c]),
    w => w.replace(/b$/, 'p').replace(/d$/, 't').replace(/g$/, 'k'),
    w => w.replace(/w/g, 'v'),
    w => w.replace(laR('([aou])(\u02d0?)l(?=' + LaC + '|$)'), (m, a) => a === 'u' ? 'u\u02d0' : a + 'u'),
    w => w.replace(/e\u02d0/g, 'i\u02d0').replace(/o\u02d0/g, 'u\u02d0'),
    w => laSyl(w) > 1 ? w.replace(laR('(' + LaN + LaC + ')' + LaV + '$'), '$1') : w,
    w => w.replace(/[m\u014b]$/, 'n'),
    w => w.replace(/a\u02d0/g, 'o\u02d0'),
    w => w.replace(/c/g, 't\u0283').replace(/\u025f/g, 'd\u0292'),
  ];
  const LPO_Y = [6420, 6270, 6110, 5940, 5770, 5600, 5430, 5260, 5090, 4920, 4750, 4580, 4410, 4220, 4040, 3870, 3700, 3530, 3360, 3180, 3010, 2850, 2690, 2540, 2390, 2260];
  const lpoRun = (w, from = 9999, to = 0) => LPO.reduce((a, f, i) => LPO_Y[i] <= from && LPO_Y[i] > to ? f(a) : a, w);
  // a source: "a", "a+b" (joined 4,600 BC), and then :osa (doing), :rika (doer), :caus (make)
  function lpoBase(s) { let [w, k] = s.split(':'); if (k === 'osa') return w.replace(laR(LaV + '$', ''), '') + 'osa'; return w + ({ rika: 'rika', caus: 'gr\u025bl\u0254s' }[k] || ''); }
  // f gives the last part of the word as it was in the year `to`; the first part of a compound joins it then
  function lpoBuild(s, f) { const [a, b] = s.split('+'); return b ? lpoRun(lpoRun(a, 9999, 4600) + f(lpoBase(b), 4600), 4600) : f(lpoBase(a), 0); }
  const lpoForm = s => lpoBuild(s, (w, to) => lpoRun(w, 9999, to));
  const LPO_CASE = { acc: ['ama', 'ma', 'rama'], gen: ['isa', 'sa', 'risa'], dat: ['ara', 'ra', 'rara'], ins: ['aka', 'ka', 'raka'] };
  const LPO_OWN = { 1: 'obis', 2: 'baris', 3: 'senis', 4: 'l\u0254ris', 5: 'garis', 6: 'toris' }, LPO_WHO = { 1: 'ob', 2: 'bar', 3: '', 4: 'l\u0254r', 5: 'gar', 6: 'tor' };
  const lpoNoun = (s, c, pl) => lpoBuild(s, (w, to) => lpoRun(w + (!c ? pl ? laEndV(w) ? 'ra' : 'ira' : '' : pl ? LPO_CASE[c][2] : LPO_CASE[c][laEndV(w) ? 1 : 0]), 9999, to));
  // my, your ... lean on the noun, and the persons on the verb, from 5,680 BC
  const laLean = (a, e) => !e ? a : laEndV(a) && laR('^' + LaV, '').test(e) ? (laSyl(a) > 1 ? a.slice(0, -1) + e : a + e) : laEndV(a) || laR('^' + LaV, '').test(e) ? a + e : a + 'a' + e;
  const lpoOwn = (s, p) => lpoBuild(s, (w, to) => lpoRun(laLean(lpoRun(w, 9999, 5680), LPO_OWN[p]), 5680, to));
  const lpoVerb = (s, p, o = {}) => lpoBuild(s, (w, to) => { let a = laLean(lpoRun(w + (o.past ? 'ta' : ''), 9999, 5680), LPO_WHO[p]); if (o.it) a = laEndV(a) || /b$/.test(a) ? a + 'ru\u02d0' : /r$/.test(a) ? a + 'u\u02d0' : a + 'aru\u02d0'; if (o.said) a = lpoRun(a, 5680, 4300) + 'ne\u02d0'; return lpoRun(a, o.said ? 4300 : 5680, to); });
  function lpoApply(word, rules, opts) {
    const cap = !!word[0] && /[A-Z\u00c7]/.test(word[0]), up = f => cap && f ? f[0].toUpperCase() + f.slice(1) : f, steps = [];
    if (/ /.test(word.trim())) { const rs = word.trim().split(/ +/).map(x => lpoApply(x, rules, opts)), f = rs.map(x => x.form).join(' '), seen = {}; rs.forEach(x => x.steps.forEach(z => { seen[z.ri] = seen[z.ri] || z; })); return { form: f, plain: f, steps: Object.values(seen).sort((a, b) => a.ri - b.ri), flags: {}, marked: f }; }
    let w = word.toLowerCase().replace(/[-+=]/g, '');
    rules.forEach((r, ri) => { if (opts.after != null && r.date != null && r.date <= opts.after) return;
      const n = r.engine?.kind === 'lpo' ? LPO[r.engine.n - 1](w) : lpoOther(r, w); if (n !== w) steps.push({ id: r.id, name: r.name, before: up(w), after: up(n), ri }); w = n; });
    return { form: up(w), plain: up(w), steps, flags: {}, marked: w };
  }
  function lpoOther(r, w) { if (!r.engine) return w; try { return show(KINDS[r.engine.kind](tokenize(w), r.engine, {})); } catch (x) { return w; } }
  KINDS.lpo = toks => toks;
  function lpoIpa(w) { w = w.replace(/-/g, ''); return (laSyl(w.replace(/(?:[ao]u|ei)/g, 'a')) > 1 ? '\u02c8' : '') + w.replace(/g/g, '\u0261').replace(/([ao])u/g, '$1\u028a\u032f').replace(/ei/g, 'e\u026a\u032f'); }
  function lpoParadigm(lang, src, cls) {
    if (!src || /\s/.test(src)) return null; src = src.replace(/[-=]|\+(?=(?:osa|rika)$)/g, ''); const slots = [], forms = {}, F = { fold: true };
    const put = (group, r, c, f, x) => { const id = [group, r, c].filter(Boolean).join('|'); slots.push(Object.assign({ id, group, row: r, col: c, label: [r, c, group].filter(Boolean).join(', ').toLowerCase() }, x)); forms[id] = f; };
    let note = '';
    if (cls === 'noun') {
      [['Plain', null], ['Object', 'acc'], ['Of, part of', 'gen'], ['To, for', 'dat'], ['In, on, with', 'ins']].forEach(([r, c]) => { put('', r, 'One', lpoNoun(src, c)); put('', r, 'Many', lpoNoun(src, c, 1)); });
      ['my', 'your', 'his, her, its', 'our', 'your (many)', 'their'].forEach((r, i) => put('With an owner', r, 'One', lpoOwn(src, i + 1), F));
      note = 'The object form is for a whole thing: a finished act, or one still to come. An act that is going on, or does not happen, takes the form for \u201cof, part of\u201d.';
    } else if (cls === 'verb') {
      const not = src === 'fe';
      ['I', 'you', 'he, she, it', 'we', 'you (many)', 'they'].forEach((r, i) => [['Now', {}], ['Now, \u201cit\u201d', { it: 1 }], ['Past', { past: 1 }], ['Past, \u201cit\u201d', { past: 1, it: 1 }]].forEach(([c, o]) => put('', r, c, lpoVerb(src, i + 1, o))));
      if (!not && !/:/.test(src)) { const X = 'Made from the verb'; put(X, 'The doing of it', 'Now', lpoForm(src + ':osa'), F); put(X, 'The one who does it', 'Now', lpoForm(src + ':rika'), F); if (src !== 'tune') put(X, 'Make someone do it', 'Now', lpoForm(src + ':caus'), F); }
      note = not ? 'The main verb follows and stays bare.' : 'The \u201cit\u201d forms are for a thing that is already known. For \u201cnot\u201d, the bare verb follows a form of \u201cfe\u201d. For things only heard about, add \u201c-n\u012b\u201d at the end.';
    } else return null;
    return { slots, forms, frames: [], note, gendered: false, hv: true };
  }
  // end of Late Aquiline Oldtongue
  // ---------- Low Valyrian: everyday High Valyrian, 1,900 to 1,300 BC ----------
  // a word is a list of {v: 1, q: vowel, l: long, el: long āe or āo, st: stressed} and {c: consonant}; I and U are the glides
  const LVA_LONG = { ā: 'a', ē: 'e', ī: 'i', ō: 'o', ū: 'u', ȳ: 'y' }, LVA_V = 'aeiouyāēīōūȳ', LVA_STOP = 'ptkqbdgj', LVA_GL = { I: 'i', U: 'u' };
  function lvaParse(s) {
    const o = []; s = s.normalize('NFC').toLowerCase().replace(/['’]/g, '');
    for (let i = 0; i < s.length;) {
      const c = s[i], n = s[i + 1] || '', two = c + n;
      if (LVA_V.includes(c)) {
        const q = LVA_LONG[c] || c, l = !!LVA_LONG[c];
        if ((c === 'i' || c === 'u') && n && LVA_V.includes(n) && !'iuyīūȳ'.includes(n)) { o.push({ c: c.toUpperCase() }); i++; continue; }
        if (q === 'a' && (n === 'e' || n === 'o')) { o.push({ v: 1, q: 'a' + n, l: true, el: l }); i += 2; continue; }
        o.push({ v: 1, q, l }); i++; continue;
      }
      if (['lj', 'rh', 'gh', 'vh', 'kh', 'th', 'sh'].includes(two)) { o.push({ c: two }); i += 2; continue; }
      o.push({ c }); i++;
    }
    return o;
  }
  const lvaVs = a => a.map((x, i) => x.v ? i : -1).filter(i => i >= 0);
  function lvaHeavy(a, i) {
    if (a[i].l) return true; let j = i + 1; while (j < a.length && !a[j].v) j++;
    let cs = a.slice(i + 1, j).map(x => x.c); if (j === a.length) return cs.length > 0;
    cs = cs.filter(c => !LVA_GL[c]); return cs.length > 2 || cs.length === 2 && !(LVA_STOP.includes(cs[0]) && 'lrsz'.includes(cs[1]));
  }
  function lvaStress(a, last) {
    const n = lvaVs(a); if (!n.length) return a; let k = n.length - 1;
    if (n.length > 1 && !last) { k--; if (n.length > 2 && !lvaHeavy(a, n[k]) && lvaHeavy(a, n[k - 1])) k--; }
    a[n[k]].st = 1; return a;
  }
  const lvaShow = a => {
    const n = lvaVs(a), pen = n[Math.max(0, n.length - 2)], bar = q => Object.keys(LVA_LONG).find(k => LVA_LONG[k] === q);
    return a.map((x, i) => {
      if (!x.v) return LVA_GL[x.c] || x.c; let q = x.q;
      if (x.l && q.length === 1) q = 'èò'.includes(q) ? q : bar(q); else if (x.el) q = 'ā' + q[1];
      if (x.done) q = x.q;
      if (x.st && i !== pen && !'èò'.includes(x.q) && !(x.l && !x.done)) q = q[0] + '\u0301' + q.slice(1);
      return q;
    }).join('').normalize('NFC');
  };
  const LVA_YOD = { t: 'ts', d: 'dz', s: 'sh', z: 'zh', n: 'ñ', l: 'lj' }, LVA_PAL = ['ñ', 'lj', 'j', 'sh', 'zh', 'ts', 'dz'];
  const LVA = {
    h(a) {
      const o = [];
      for (let x of a) { if (x.c === 'h') continue; if (x.c === 'rh') x = { c: 'r' }; if (x.c === 'vh') x = { c: 'v' };
        const p = o[o.length - 1]; if (p && p.v && x.v && p.q === x.q && x.q.length === 1) { p.l = true; if (x.st) p.st = 1; continue; } o.push(x); }
      return o;
    },
    fin(a) { const n = lvaVs(a), e = a.length - 1, l = a[e]; if (l.c === 'z') l.c = 's'; if (l.c === 'm') l.c = 'n'; if (l.c === 't' && n.length > 1 && a[e - 1].v && !a[e - 1].l && !a[e - 1].st) a.pop(); return a; },
    sync(a) {
      const n = lvaVs(a), k = n.findIndex(i => a[i].st), i = n[k + 1]; if (k < 0 || k !== n.length - 3 || a[i].l) return a;
      const L = a[i - 1], R = a[i + 1], N = a[i + 2]; if (L.v || !a[i - 2] || !a[i - 2].v || !R || R.v || !N || !(N.v || LVA_GL[N.c])) return a;
      const l = L.c, r = R.c, has = (s, c) => s.split(' ').includes(c);
      const ok = has('r l', l) && has('p t k q b d g m n s z v', r) || has('s z', l) && has('p t k b d g m l n v', r) || l === 'n' && has('d t k g s z q', r) || l === 'm' && has('p b s z n', r) || has('p t k q b d g v', l) && has('r l', r) && !(has('t d', l) && r === 'l');
      if (!ok) return a; if (l === 's' && has('b d g', r)) L.c = 'z'; if (l === 'z' && has('p t k', r)) L.c = 's'; a.splice(i, 1); return a;
    },
    yod(a) {
      const o = [];
      for (const x of a) { const p = o[o.length - 1], pp = o[o.length - 2];
        if (x.c === 'I' && p && p.c) { if (LVA_PAL.includes(p.c)) continue; if (p.c === 't' && pp && pp.c === 's') { o.pop(); pp.c = 'sh'; continue; } if (LVA_YOD[p.c]) { if (pp && pp.c === p.c) o.pop(); o[o.length - 1] = { c: LVA_YOD[p.c] }; continue; } }
        o.push(x); }
      return o;
    },
    diph(a) { a.forEach(x => { if (x.v && x.q.length === 2 && !x.el) { x.q = x.q === 'ae' ? 'è' : 'ò'; x.l = true; } }); return a; },
    len(a) { a.forEach(x => { if (!x.v) return; x.done = 1; if (x.q.length === 1 && !x.l) x.q = { e: 'è', o: 'ò', i: 'e', u: 'o' }[x.q] || x.q; x.l = x.el = false; }); return a; },
    weak(a) { a.forEach(x => { if (x.v && !x.st) x.q = { è: 'e', ò: 'o' }[x.q] || x.q; }); return a; },
  };
  const LVA_ORDER = ['h', 'fin', 'sync', 'yod', 'diph', 'len', 'weak'], LVA_LAST = /^(memēbātās|kelītīs|sātās|sōvēs)$/;
  const lvaCap = (src, w) => src && src[0] !== src[0].toLowerCase() ? w[0].toUpperCase() + w.slice(1) : w;
  // a High Valyrian form as Low Valyrian says it; last: stressed on the last syllable, as commands are
  const lvaSay = (w, last) => { let a = lvaStress(lvaParse(w), last); if (!lvaVs(a).length) return w; for (const k of LVA_ORDER) a = LVA[k](a); return lvaCap(w, lvaShow(a)); };
  KINDS.lva = toks => toks;
  function lvaApply(word, rules, opts) {
    const src = String(word).normalize('NFC').trim(), steps = [];
    if (/ /.test(src)) { const rs = src.split(/ +/).map(x => lvaApply(x, rules, opts)); return { form: rs.map(r => r.form).join(' '), plain: rs.map(r => r.plain).join(' '), steps: rs.flatMap(r => r.steps), flags: {}, tokens: [] }; }
    let a = lvaStress(lvaParse(src), LVA_LAST.test(src.toLowerCase())), w = src;
    if (!lvaVs(a).length) return { form: src, plain: src, steps, flags: {}, tokens: [] };
    // stress is only written once it can no longer be told from the length of the vowels
    const say = () => { const s = a.map(x => ({ ...x })); if (!s.some(x => x.done)) s.forEach(x => delete x.st); return lvaCap(src, lvaShow(s)); };
    w = say(); const from = w;
    rules.forEach((r, ri) => {
      if (!r.engine || opts && opts.after != null && r.date != null && r.date <= opts.after || !LVA[r.engine.op]) return;
      a = LVA[r.engine.op](a); const n = say(); if (n !== w) steps.push({ id: r.id, name: r.name, before: w === from ? src : w, after: n, ri }); w = n;
    });
    return { form: w, plain: w, steps, flags: {}, tokens: [] };
  }
  function lvaIpa(w) {
    const C = [['lj', 'ʎ'], ['ts', 'ts'], ['dz', 'dz'], ['sh', 'ʃ'], ['zh', 'ʒ'], ['gh', 'ɣ'], ['kh', 'x'], ['th', 'θ'], ['ñ', 'ɲ'], ['j', 'ɟ'], ['g', 'ɡ']], A = { á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u', ý: 'y', è: 'ɛ', ò: 'ɔ' };
    const t = []; let acc = -1; w = w.replace(/[’'-]/g, '');
    for (let i = 0; i < w.length;) {
      const c = w[i], n = w[i + 1] || '';
      if (/[aeiouyáéíóúýèò]/.test(c)) {
        if (/[iu]/.test(c) && /[aeoáéóèò]/.test(n)) { t.push({ c: c + '\u032f', g: 1 }); i++; continue; }
        if (A[c]) acc = t.length; const q = A[c] || c;
        if (/[aá]/.test(c) && /[eo]/.test(n)) { t.push({ v: 'a' + n + '\u032f' }); i += 2; continue; }
        t.push({ v: q }); i++; continue;
      }
      const m = C.find(x => w.startsWith(x[0], i)); if (m) { t.push({ c: m[1] }); i += m[0].length; } else { t.push({ c }); i++; }
    }
    t.forEach((x, k) => { const n = t[k + 1]; if (x.c === 'n' && n && /^[kɡɣx]$/.test(n.c || '')) x.c = 'ŋ'; if (x.c === 'n' && n && n.c === 'q') x.c = 'ɴ'; });
    const vi = t.map((x, k) => x.v ? k : -1).filter(k => k >= 0), str = () => t.map(x => x.v || x.c).join(''); if (vi.length < 2) return str();
    let b = acc >= 0 ? acc : vi[vi.length - 2]; const c = k => k > 0 && t[k - 1].c;
    if (c(b)) { b--; if (t[b].g && c(b)) b--; if (/^[lr]$/.test(t[b].c) && c(b) && /^[ptkqbdɡvɟ]$/.test(t[b - 1].c)) b--; else if (/^[ptkbdɡ]$/.test(t[b].c) && c(b) && b === 1 ) b--; }
    if (!t.slice(0, b).some(x => x.v)) b = 0;
    return t.map((x, k) => (k === b ? 'ˈ' : '') + (x.v || x.c)).join('');
  }
  // the tables are High Valyrian's, with the endings that lived on, put through the same changes
  function lvaParadigm(langs, lang, base, cls, gender) {
    const M = lang.morphology, N = M.notes || {}, hv = langs.hv, key = base.toLowerCase() + '|' + cls + (cls === 'noun' ? '|' + (gender || '') : ''), src = (M.src || {})[key];
    if (!hv || !src || /\s/.test(base)) return null;
    const own = cls === 'noun' && !!(hv.morphology.ownNumber || {})[src.toLowerCase()], p = paradigm(langs, 'hv', src, cls, gender === 'n' ? 'ter' : gender); if (!p) return null;
    const slots = [], forms = {}, put = (group, r, c, f, o) => { if (!f) return; const id = [group, r, c].filter(Boolean).join('|'); slots.push(Object.assign({ id, group, row: r, col: c, label: [r, c, group].filter(Boolean).join(', ').toLowerCase() }, o)); forms[id] = f; };
    const S = (id, last) => p.forms[id] ? lvaSay(p.forms[id], last) : ''; let note = '';
    if (cls === 'noun') {
      put('', 'Plain', 'Singular', base); put('', 'Plain', 'Plural', S('Accusative|Plural')); put('', 'Oblique', 'Singular', S('Genitive|Singular')); put('', 'Oblique', 'Plural', S('Genitive|Plural'));
      note = forms['Plain|Plural'] ? '' : own ? N.own : N.noPl;
    } else if (cls === 'adj') {
      const two = !!p.forms['Singular|Nominative|Lunar, solar'], G = two ? [['Lunar, solar', 'Lunar, solar'], ['Neuter', 'Terrestrial, aquatic']] : [['Lunar', 'Lunar'], ['Solar', 'Solar'], ['Neuter', 'Terrestrial']];
      for (const [num, cs] of [['Singular', 'Nominative'], ['Plural', 'Accusative']]) for (const [r, c] of [['Plain', cs], ['Oblique', 'Genitive']]) for (const [g, h] of G) put(num, r, g, S([num, c, h].join('|')));
      note = N.adj;
    } else if (cls === 'verb') {
      const W = ['I', 'you', 'he, she, it', 'we', 'you (pl.)', 'they'], six = (g, t, from) => W.forEach(who => put(g, t, who, S(from + '|' + who)));
      six('Indicative', 'Present', 'Indicative|Present'); six('Indicative', 'Past', 'Indicative|Perfect'); six('Indicative', 'Past, ongoing', 'Indicative|Imperfect');
      const X = 'Commands, participles and infinitives', done = S(X + '|Done (participle)') || S(X + '|Done (perfect participle)');
      if (done && !M.noHave.includes(src)) W.forEach((who, i) => put('Indicative', 'Perfect', who, M.have[i] + ' ' + done));
      six('Indicative', 'Future', 'Indicative|Future'); six('Subjunctive', 'Present', 'Subjunctive|Present');
      for (const t of [['Present', 'Present'], ['Past', 'Perfect']]) for (const who of ['I; he, she, it', 'we; they', 'you']) put('Passive', t[0], who, S('Passive|' + t[1] + '|' + who));
      put(X, 'Command, to one', '', S(X + '|Command, to one', true)); put(X, 'Command, to several', '', S(X + '|Command, to several', true));
      put(X, 'Doing (participle)', '', S(X + '|Doing (participle)')); put(X, 'Done (participle)', '', done); put(X, 'To be done (passive infinitive)', '', S(X + '|To be done (passive infinitive)'));
      note = N.verb;
    }
    if (!slots.length) return null;
    return { slots, forms, frames: [], note, gendered: false, hv: true };
  }
  // end of Low Valyrian
  // ---------- Middle Flatland Andalish and Pentoshi ----------
  // Old Flatland Andalish, 2,500 to 1,500 BC. A word is a list of {v: vowel, l: long, g: i glides into it, st: stressed} and {c: consonant}
  const ESA_LONG = { ā: 'a', ē: 'e', ī: 'i', ō: 'o', ū: 'u', ǣ: 'æ' }, ESA_BAR = { a: 'ā', e: 'ē', i: 'ī', o: 'ō', u: 'ū', æ: 'ǣ' };
  const oneOf = (list, x) => list.split(' ').includes(x), esaVs = a => a.map((x, i) => x.v ? i : -1).filter(i => i >= 0);
  function esaParse(w) {
    const s = w.normalize('NFC').toLowerCase(), o = [];
    for (let i = 0; i < s.length;) {
      const two = s.slice(i, i + 2); if (oneOf('ch sh gh', two)) { o.push({ c: two }); i += 2; continue; }
      const g = s[i] === 'i' && /[aoāō]/.test(s[i + 1] || ''), q = s[g ? i + 1 : i];
      if (/[aeiouæāēīōūǣ]/.test(q)) { const x = { v: ESA_LONG[q] || q, l: !!ESA_LONG[q] }; if (g) x.g = 1; o.push(x); i += g ? 2 : 1; } else { o.push({ c: q }); i++; }
    }
    return o;
  }
  function esaStress(a) {
    const n = esaVs(a); if (!n.length) return a; let k = n.length - 1;
    if (k > 0) { k--; const i = n[k], cs = n[k + 1] - i - 1, heavy = a[i].l || cs > 2 || cs === 2 && !(oneOf('p t k b d g f þ ð', a[i + 1].c) && oneOf('r l', a[i + 2].c)); if (!heavy && k > 0) k--; }
    a[n[k]].st = 1; return a;
  }
  const esaShow = a => a.map(x => x.v ? (x.g ? 'i' : '') + (x.l ? ESA_BAR[x.v] : x.v) : x.c).join('');
  const esaCut = (a, c) => { const l = a[a.length - 1], p = a[a.length - 2]; if (esaVs(a).length > 1 && l.c === c && p.v && !p.st) a.pop(); return a; };
  const ESA = {
    short(a) { a.forEach(x => { if (x.v && !x.st) x.l = false; }); return a; },
    ae(a) { a.forEach(x => { if (x.v === 'æ') x.v = 'e'; }); return a; },
    longA(a) { a.forEach(x => { if (x.v === 'a' && x.l) x.v = 'o'; }); return a; },
    finalN: a => esaCut(a, 'n'), finalR: a => esaCut(a, 'r'),
    open(a) { a.forEach((x, i) => { if (x.v && x.st && a[i + 1] && a[i + 1].c && a[i + 2] && a[i + 2].v) x.l = true; }); return a; },
    middle(a) {
      const n = esaVs(a), k = n.findIndex(i => a[i].st), i = n[k + 1]; if (k < 0 || k + 1 >= n.length - 1 || a[i].l || a[i].g) return a;
      const L = a[i - 1], R = a[i + 1]; if (!L.c || !a[i - 2] || !a[i - 2].v || !R || !R.c || !a[i + 2] || !a[i + 2].v || L.c === R.c) return a;
      const l = L.c, r = R.c, ok = oneOf('l r n m', l) && oneOf('p t k b d g s z f v ð þ ch sh', r) || oneOf('l r', l) && oneOf('n m', r) || oneOf('p t k b d g f v ð þ s', l) && oneOf('l r', r) || l === 's' && oneOf('p t k n', r);
      if (ok) a.splice(i, 1); return a;
    },
    j(a) { if (a[0].g) { delete a[0].g; a.unshift({ c: 'j' }); } return a; },
    finalTh(a) { const l = a[a.length - 1], p = a[a.length - 2]; if (esaVs(a).length > 1 && l.c === 'þ' && p && p.v && !p.st) l.c = 's'; return a; },
    lower(a) { a.forEach(x => { if (x.v && !x.st) x.v = { i: 'e', u: 'o' }[x.v] || x.v; }); return a; },
    softG(a) { a.forEach((x, i) => { if (x.c === 'g' && i && a[i - 1].v && a[i + 1] && a[i + 1].v) x.c = 'gh'; }); return a; },
    h: a => a.filter(x => x.c !== 'h'),
  };
  // Pentoshi, from the written form of Low Valyrian: {v: 1, q: vowel, st: stressed} and {c: consonant}; I and U are the glides
  const PNT_ACC = { á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u', ý: 'y' }, PNT_PAL = 'ts dz sh zh ñ lj ch j';
  const pntGl = x => !!x && (x.c === 'I' || x.c === 'U'), pntFront = x => !!x && (x.v ? /^[eièy]/.test(x.q) && x.q !== 'y' : x.c === 'I'), pntPoly = a => esaVs(a).length > 1;
  function pntParse(w) {
    const s = w.normalize('NFC').toLowerCase(), o = [];
    for (let i = 0; i < s.length;) {
      const c = s[i], n = s[i + 1] || '', two = c + n;
      if (c === '’') { i++; continue; } // keeps a and e or o apart
      if ((c === 'i' || c === 'u') && /[aeoáéóèò]/.test(n)) { o.push({ c: c.toUpperCase() }); i++; continue; }
      if (c === 'u' && /[iy]/.test(n) && s[i - 1] === 'g') { o.push({ c: 'U' }); i++; continue; }
      if (/^[aá][eo]$/.test(two)) { o.push({ v: 1, q: 'a' + n, ...(c === 'á' && { st: 1 }) }); i += 2; continue; }
      if (/[aeiouyèòáéíóúý]/.test(c)) { const x = { v: 1, q: PNT_ACC[c] || c }; if (PNT_ACC[c] || /[èò]/.test(c)) x.st = 1; o.push(x); i++; continue; }
      if (oneOf('lj ts dz sh zh ch gh kh th', two)) { o.push({ c: two }); i += 2; continue; }
      o.push({ c }); i++;
    }
    const n = esaVs(o); if (n.length && !o.some(x => x.st)) o[n[Math.max(0, n.length - 2)]].st = 1; return o;
  }
  const pntShow = a => {
    const n = esaVs(a), pen = n[Math.max(0, n.length - 2)];
    return a.map((x, i) => !x.v ? LVA_GL[x.c] || x.c : x.st && i !== pen && !/[èò]/.test(x.q) ? x.q[0] + '\u0301' + x.q.slice(1) : x.q).join('').normalize('NFC').replace(/chch/g, 'cch');
  };
  // three in a row are said as two, and i melts into a consonant that already holds it
  const pntTidy = a => {
    const o = []; for (const x of a) { const p = o[o.length - 1], pp = o[o.length - 2]; if (p && !p.v && !x.v && p.c === x.c && pp && !pp.v) continue; if (x.c === 'I' && p && p.c !== 'ts' && oneOf(PNT_PAL, p.c)) continue; o.push(x); }
    return o;
  };
  const PNT = {
    finalS(a) { if (pntPoly(a) && a[a.length - 1].c === 's') a.pop(); return a; },
    y(a) { a.forEach(x => { if (x.q === 'y') x.q = 'i'; }); return a; },
    tt(a) { for (let i = 1; i < a.length - 1; i++) if (oneOf('p k q', a[i].c) && oneOf('t ts', a[i + 1].c) && a[i - 1].v) a[i] = { c: 't' }; return a; },
    ch(a) {
      const o = [];
      for (let i = 0; i < a.length; i++) { const x = a[i], n = a[i + 1];
        if (x.c === 's' && n && n.c === 'k' && pntFront(a[i + 2])) { o.push({ c: 'sh' }); i++; if (a[i + 1].c === 'I') i++; continue; }
        if ((x.c === 'k' || x.c === 'g') && pntFront(n)) { o.push({ c: x.c === 'k' ? 'ch' : 'j' }); if (n.c === 'I') i++; continue; } o.push(x); }
      return o;
    },
    finals(a) { const l = a[a.length - 1], p = a[a.length - 2]; if (pntPoly(a) && oneOf('n t r', l.c) && !(p && p.st)) a.pop(); const e = a[a.length - 1]; if (pntPoly(a) && !e.v && !pntGl(e) && e.c !== 's') a.push({ v: 1, q: 'e' }); return a; },
    melt(a) { for (let i = 0; i < a.length - 1; i++) if (oneOf('p b k g', a[i].c) && a[i + 1].c === 'l') { const n = a[i + 2]; if (pntGl(n) || n && n.q === 'i') a.splice(i + 1, 1); else a[i + 1] = { c: 'I' }; } return a; },
    double(a) {
      for (let i = 0; i < a.length; i++) if (a[i].v && /[èò]/.test(a[i].q)) { const x = a[i + 1], n = a[i + 2];
        if (a[i].st && x && !x.v && !pntGl(x) && n && (n.v || pntGl(n) || n.c === 'r' && oneOf('p t k q b d g v', x.c)) && !oneOf('ts dz sh zh ñ lj j', x.c)) a.splice(i + 1, 0, { c: x.c });
        a[i].q = { è: 'e', ò: 'o' }[a[i].q]; }
      return a;
    },
    close(a) { a.forEach(x => { if (x.v && x.q.length === 2) x.q = x.q === 'ae' ? 'e' : 'o'; }); return a; },
    soften(a) { for (let i = 1; i < a.length - 1; i++) { const x = a[i], n = a[i + 1]; if (oneOf('b d g þ', x.c) && a[i - 1].v && (n.v || pntGl(n) || n.c === 'r')) x.c = { b: 'v', d: 'ð', þ: 'ð', g: 'gh' }[x.c]; } return a; },
    q(a) { a.forEach((x, i) => { const n = a[i + 1]; if (x.c === 'gh' && !(i && a[i - 1].v && n && (n.v || pntGl(n) || n.c === 'r'))) x.c = 'g'; x.c = { q: 'k', kh: 'k', þ: 't', th: 't' }[x.c] || x.c; if (!x.c) delete x.c; }); return a; },
    nn(a) { for (let i = 1; i < a.length - 2; i++) { const m = { nd: 'n', mb: 'm', ld: 'l' }[a[i].c + a[i + 1].c]; if (m && (a[i + 2].v || pntGl(a[i + 2]))) a[i + 1] = { c: m }; } return a; },
    ss(a) { for (let i = 1; i < a.length - 1; i++) if (oneOf('k p g', a[i].c) && a[i - 1].v) { if (oneOf('s z', a[i + 1].c)) { a[i] = { c: 's' }; a[i + 1] = { c: 's' }; } else if (a[i + 1].c === 'sh') a.splice(i, 1); } return a; },
    j(a) { a.forEach(x => { if (x.c === 'zh') x.c = 'j'; if (x.c === 'dz') x.c = 'z'; }); return a; },
    z(a) { for (let i = 1; i < a.length - 1; i++) if (a[i].c === 's' && a[i - 1].v && a[i + 1].v) a[i].c = 'z'; return a; },
  };
  const PNT_ORDER = ['finalS', 'y', 'tt', 'ch', 'finals', 'melt', 'double', 'close', 'soften', 'q', 'nn', 'ss', 'j', 'z'];
  // a form of the parent language as the daughter says it
  const pntSay = w => / /.test(w) ? w.split(' ').map(pntSay).join(' ') : lvaCap(w, pntShow(PNT_ORDER.reduce((a, k) => pntTidy(PNT[k](a)), pntParse(w))));
  const esaSay = w => / /.test(w) ? w.split(' ').map(esaSay).join(' ') : lvaCap(w, esaShow(Object.keys(ESA).reduce((a, k) => ESA[k](a), esaStress(esaParse(w)))));
  KINDS.esa = KINDS.pnt = toks => toks;
  function stepApply(word, rules, opts, ops, parse, show, tidy) {
    const src = String(word).normalize('NFC').trim(), steps = [];
    if (/ /.test(src)) { const rs = src.split(/ +/).map(x => stepApply(x, rules, opts, ops, parse, show, tidy)); return { form: rs.map(r => r.form).join(' '), plain: rs.map(r => r.plain).join(' '), steps: rs.flatMap(r => r.steps), flags: {}, tokens: [] }; }
    let a = parse(src), w = src; if (!esaVs(a).length) return { form: src, plain: src, steps, flags: {}, tokens: [] };
    rules.forEach((r, ri) => {
      if (!r.engine || opts && opts.after != null && r.date != null && r.date <= opts.after || !ops[r.engine.op]) return;
      a = tidy(ops[r.engine.op](a)); const n = lvaCap(src, show(a)); if (n !== w) steps.push({ id: r.id, name: r.name, before: w, after: n, ri }); w = n;
    });
    return { form: w, plain: w, steps, flags: {}, tokens: [] };
  }
  const esaApply = (w, rules, opts) => stepApply(w, rules, opts, ESA, x => esaStress(esaParse(x)), esaShow, a => a);
  const pntApply = (w, rules, opts) => stepApply(w, rules, opts, PNT, pntParse, pntShow, pntTidy);
  // marks the last syllable but two
  const stressAnte = w => { const m = [...w.matchAll(/(?:[iu](?=[aeo]))?([aeiou])/g)], k = m[m.length - 3]; if (!k) return w; const i = k.index + k[0].length; return (w.slice(0, i) + '\u0301' + w.slice(i)).normalize('NFC'); };
  function pntIpa(w, esa) {
    const C = [['cch', 'ttʃ'], ['ch', 'tʃ'], ['sh', 'ʃ'], ['lj', 'ʎ'], ['ts', 'ts'], ['gh', 'ɣ'], ['ñ', 'ɲ'], ['j', 'dʒ'], ['g', 'ɡ'], ['þ', 'θ']], t = []; let acc = -1; w = w.replace(/[’'-]/g, '');
    for (let i = 0; i < w.length;) {
      const c = w[i], n = w[i + 1] || '';
      if (/[aeiouáéíóúāēīōū]/.test(c)) {
        if (/i/.test(c) && /[aeoáéóāō]/.test(n) || !esa && c === 'u' && /[aeoáéó]/.test(n)) { t.push({ c: c === 'i' ? 'j' : 'w', g: 1 }); i++; continue; }
        if (PNT_ACC[c] || ESA_LONG[c]) acc = t.length; t.push({ v: PNT_ACC[c] || (ESA_LONG[c] ? ESA_LONG[c] + 'ː' : c) }); i++; continue;
      }
      const m = C.find(x => w.startsWith(x[0], i)); t.push({ c: m ? m[1] : c }); i += m ? m[0].length : 1;
    }
    t.forEach((x, k) => { const n = t[k + 1]; if (x.c === 'n' && n && /^[kɡ]$/.test(n.c || '')) x.c = 'ŋ'; });
    const vi = t.map((x, k) => x.v ? k : -1).filter(k => k >= 0), str = () => t.map(x => x.v || x.c).join(''); if (vi.length < 2) return str();
    let b = acc >= 0 ? acc : vi[vi.length - 2]; if (esa && acc < 0 && vi.length > 2 && vi[vi.length - 1] - b < 3) b = vi[vi.length - 3];
    const c = k => k > 0 && t[k - 1].c;
    if (c(b)) { b--; if (t[b].g && c(b)) b--; if (/^[lr]$/.test(t[b].c) && c(b) && /^[ptkbdɡvðɣfθ]$/.test(t[b - 1].c)) b--; if (t[b].c === 'ttʃ') { t[b].c = 'tʃ'; t.splice(b, 0, { c: 't' }); b++; } }
    if (!t.slice(0, b).some(x => x.v)) b = 0;
    return t.map((x, k) => (k === b ? 'ˈ' : '') + (x.v || x.c)).join('');
  }
  const newTable = () => { const slots = [], forms = {}; return { slots, forms, put(group, r, c, f) { if (!f) return; const id = [group, r, c].filter(Boolean).join('|'); slots.push({ id, group, row: r, col: c, label: [r, c, group].filter(Boolean).join(', ').toLowerCase() }); forms[id] = f; }, done: note => slots.length ? { slots, forms, frames: [], note, gendered: false, hv: true } : null }; };
  // nouns are levelled on their plain form; verbs are Old Flatland Andalish's own, put through the changes
  const esaStem = (form, end) => { let s = form.replace(/[aeo]$/, ''); if (s === form) return ''; if (end[0] === 'e') s = s.replace(/kk$/, 'tch').replace(/sk$/, 'sh').replace(/k$/, 'ch').replace(/gh$|g$/, 'j').replace(/i$/, ''); return s + end; };
  function esaParadigm(langs, lang, base, cls, gender) {
    const M = lang.morphology, N = M.notes || {}, src = (M.src || {})[base.toLowerCase() + '|' + cls + (cls === 'noun' ? '|' + (gender || '') : '')], T = newTable(); if (!src || !langs.san) return null;
    const p = paradigm(langs, 'san', src, cls, gender); if (!p) return null; const S = k => p.forms[k] ? esaSay(p.forms[k]) : '';
    if (cls === 'noun') {
      let of = esaStem(base, 'es'), pl = esaStem(base, gender === 'n' ? 'a' : 'os'); if (!of) { of = S('Genitive|One'); pl = of.replace(/es$/, gender === 'n' ? 'a' : 'os'); }
      T.put('', 'Plain', 'One', base); T.put('', 'Plain', 'Several', pl); T.put('', '“Of”', 'One', of); T.put('', '“Of”', 'Several', of); return T.done(N.noun);
    }
    if (cls === 'adj') {
      const m = S('One|Nominative|Masculine'), f = S('One|Nominative|Feminine'), n = S('One|Nominative|Neuter'); if (!m) return null;
      T.put('', 'One', 'Masculine', m); T.put('', 'One', 'Feminine', f); T.put('', 'One', 'Neuter', n); T.put('', 'Several', 'Masculine', m + 's'); T.put('', 'Several', 'Feminine', m + 's'); T.put('', 'Several', 'Neuter', f); return T.done(N.adj);
    }
    const W = ['I', 'you', 'he, she, it', 'we', 'you (plural)', 'they'], be = src.infl === 'be', g = be ? '' : 'Doing it|', past = i => (S(g + W[i] + '|Past, finished') || S(g + W[i] + '|Past'));
    W.forEach((who, i) => T.put('', 'Present', who, S(g + who + '|Present')));
    W.forEach((who, i) => T.put('', 'Past', who, i === 5 && !be ? past(1).replace(/s$/, '').replace(/[ei]$/, '') + 'os' : past(i)));
    W.forEach((who, i) => T.put('', 'Future', who, base + ['ghāro', 'ghāres', 'ghāres', 'ghārme', 'ghārte', 'ghāros'][i]));
    T.put('Other forms', 'To do it; the deed', '', base); T.put('Other forms', 'Command, to one', '', S('Other forms|Command')); T.put('Other forms', 'Command, to several', '', S('Other forms|Command to several'));
    return T.done(be ? N.be : N.verb);
  }
  // Pentoshi: a noun or adjective swaps its last vowel, and the new ending goes through the same changes as the word did
  function pntParadigm(langs, lang, base, cls, gender) {
    const M = lang.morphology, N = M.notes || {}, src = (M.src || {})[base.toLowerCase() + '|' + cls + (cls === 'noun' ? '|' + (gender || '') : '')], T = newTable(); if (!src || / /.test(base)) return null;
    const end = v => { const s = src.replace(/([aeiouyèò])[sntr]$/, '$1'); if (!/.[aeiouy]$/.test(s) || !/[aeiouyèòáéíóú]/.test(s.slice(0, -1).replace(/[iu]$/, ''))) return base;
      let q = s.slice(0, -1); if (v === 'i') q = q.replace(/i$/, ''); return pntSay(q + v); };
    if (cls === 'noun') {
      const [one, many] = { lun: ['na', 'ni'], sol: ['ni', 'ni'], n: ['ni', 'na'] }[gender] || []; if (!one) return null; const pl = end(gender === 'n' ? 'a' : 'i');
      T.put('', 'Plain', 'One', base); T.put('', 'Plain', 'Several', pl); T.put('', 'With “the”', 'One', one + ' ' + base); T.put('', 'With “the”', 'Several', many + ' ' + pl); return T.done(pl === base ? N.same : N.noun);
    }
    if (cls === 'adj') {
      const two = /a$/.test(base), o = two ? end('o') : base; T.put('', 'One', 'Lunar', base); T.put('', 'One', 'Solar', o); T.put('', 'One', 'Mixed', o);
      T.put('', 'Several', 'Lunar', end('i')); T.put('', 'Several', 'Solar', end('i')); T.put('', 'Several', 'Mixed', end('a')); return T.done(N.adj);
    }
    if (src[0] === '+') { // a verb from the Andals, with the endings that most verbs have
      const st = src.slice(1).replace(/agon$/, ''), f = (one, many) => [pntSay(st + one), pntSay(st + many)], t = /[td]$|[^aeiou]{2}$/.test(st) ? 'at' : 't', done = pntSay(st + t + 'a');
      const fut = base.replace(/o$/, '') + 'ez', row = (name, x) => { T.put('', name, 'One', x[0]); T.put('', name, 'Several', x[1]); };
      row('Present', f('a', 'e')); row('Past', f(t + 'a', t + 'e')); row('Past, ongoing', f('ele', 'ele').map(() => pntSay(stressAnte(st + 'ele')))); row('Perfect', ['eza ' + done, 'eze ' + done]); row('Future', [fut + 'a', fut + 'e']); row('Passive', ['essa ' + done, 'esse ' + done]); row('Command', f('á', 'atá'));
      T.put('Other forms', 'Doing (participle)', '', pntSay(stressAnte(st + 'are'))); T.put('Other forms', 'Done (participle)', '', done); return T.done(N.verb);
    }
    const hv = langs.hv, p = hv && paradigm(langs, 'hv', src, 'verb'); if (!p) return null;
    const S = (id, last) => p.forms[id] ? pntSay(lvaSay(p.forms[id], last)) : '', X = 'Commands, participles and infinitives|', done = S(X + 'Done (participle)') || S(X + 'Done (perfect participle)');
    const two = (name, a, b) => { T.put('', name, 'One', a); T.put('', name, 'Several', b); }, both = (name, t) => two(name, S(`Indicative|${t}|he, she, it`), S(`Indicative|${t}|they`));
    both('Present', 'Present'); both('Past', 'Perfect'); both('Past, ongoing', 'Imperfect'); if (done && !(M.noHave || []).includes(src)) two('Perfect', 'eza ' + done, 'eze ' + done);
    if ((M.oldFuture || []).includes(src)) both('Future', 'Future'); else two('Future', base.replace(/o$/, '') + 'eza', base.replace(/o$/, '') + 'eze');
    if (done && !(M.noPassive || []).includes(src) && p.forms['Passive|Present|I; he, she, it']) two('Passive', 'essa ' + done, 'esse ' + done);
    two('Command', S(X + 'Command, to one', true), S(X + 'Command, to several', true));
    T.put('Other forms', 'Doing (participle)', '', S(X + 'Doing (participle)')); T.put('Other forms', 'Done (participle)', '', done); return T.done(N.verb);
  }
  // end of Pentoshi
  // ---------- The Vale of Arryn, 2,500 to 2,200 BC: Early Vale Andalish (eva), Early Gullish (egu), Early Runestone Gullish (rgu) ----------
  const VGL_V = 'aeiouyæœāēīōūȳǣ', VGL_LONG = 'āēīōūȳǣ', VGL_A = '[' + VGL_V + ']', VGL_C = '[^' + VGL_V + ']';
  const vglShort = c => { const i = VGL_LONG.indexOf(c); return i < 0 ? c : 'aeiouyæ'[i]; }, vglVs = w => [...w].map((c, i) => VGL_V.includes(c) ? i : -1).filter(i => i >= 0), vglRe = (s, f) => new RegExp(s, f || 'g');
  function vglStress(w) {
    const n = vglVs(w); if (n.length < 2) return n.length ? n[0] : -1; if (n.length === 2) return n[0];
    const p = n[n.length - 2], mid = w.slice(p + 1, n[n.length - 1]).replace(/ch|sh/g, 'C');
    return VGL_LONG.includes(w[p]) || mid.length > 1 && !/^[ptkbdgfv][rl]$/.test(mid) ? p : n[n.length - 3];
  }
  const vglShorten = (w, s) => vglVs(w).length > 1 ? [...w].map((c, i) => i === s ? c : vglShort(c)).join('') : w;
  const VGL = {
    glide: w => w.replace(vglRe(`([aouāōū])[gɣ](?=${VGL_A})`), '$1w').replace(vglRe(`([eiyæœēīȳǣ])[gɣ](?=${VGL_A})`), '$1j'),
    shorten: w => vglShorten(w, vglStress(w)),
    last: w => { const n = vglVs(w), i = n[n.length - 1]; return n.length > 1 && /[iu]/.test(w[i]) ? w.slice(0, i) + (w[i] === 'i' ? 'e' : 'o') + w.slice(i + 1) : w; },
    middle: w => {
      const n = vglVs(w), s = vglStress(w);
      for (let k = 1; k < n.length - 1; k++) { const i = n[k]; if (i > s && 'aeiouyæœ'.includes(w[i]) && 'lrnm'.includes(w[i - 1]) && VGL_V.includes(w[i - 2]) && (x => x.length === 1 || x === 'ch' || x === 'sh')(w.slice(i + 1, n[k + 1]))) { w = w.slice(0, i) + w.slice(i + 1); break; } }
      return w.replace(vglRe(`([lrnm])\\1(?=${VGL_C})`), '$1').replace(vglRe(`(${VGL_C})nm`), '$1m');
    },
    nasal: w => { const s = vglStress(w); return s >= 0 && w[s] === 'a' && /[nm]/.test(w[s + 1] || '') ? w.slice(0, s) + 'o' + w.slice(s + 1) : w; },
    ghloss: w => w.replace(vglRe(`(${VGL_A})ɣ(${VGL_A})`), (m, a, b) => vglShort(a) === vglShort(b) ? VGL_LONG['aeiouyæ'.indexOf(vglShort(a))] || a : a + b),
    voice: w => w.replace(vglRe(`(${VGL_A})([sf])(?=${VGL_A})`), (m, v, c) => v + (c === 's' ? 'z' : 'v')),
    lu: w => w.replace(vglRe(`([${VGL_LONG}])l(?=[^${VGL_V}l])`), '$1').replace(vglRe(`([aeiouyæœ])l(?=[^${VGL_V}l])`), '$1u').replace(/uu/g, 'ū').replace(/uw/g, 'w'),
    rdrop: w => vglVs(w).length > 1 ? w.replace(/r$/, '') : w,
    // Runestone: p t k were never voiced there, so every plain b d g between vowels goes back to them; the stress is on the first syllable
    hard: w => w.replace(vglRe(`(${VGL_A})([bdg])(?=${VGL_A})`), (m, v, c) => v + { b: 'p', d: 't', g: 'k' }[c]),
    first: w => vglShorten(w, vglVs(w)[0]),
  };
  const VGL_OPS = { eva: ['glide', 'shorten', 'last', 'middle', 'nasal'], egu: ['ghloss', 'voice', 'shorten', 'lu', 'rdrop', 'last'], rgu: ['hard', 'ghloss', 'first'] };
  KINDS.vgl = toks => toks;
  function vglApply(word, rules, opts) {
    const src = String(word).normalize('NFC').trim(), steps = [];
    if (/ /.test(src)) { const rs = src.split(/ +/).map(x => vglApply(x, rules, opts)); return { form: rs.map(r => r.form).join(' '), plain: rs.map(r => r.plain).join(' '), steps: rs.flatMap(r => r.steps), flags: {}, tokens: [] }; }
    const rv = rules.some(r => r.engine && /^[a-z]_/.test(r.engine.op || '')); let a = src.toLowerCase(), w = src; if (rv) a = rvrMark(a);
    rules.forEach((r, ri) => {
      if (!r.engine || opts && opts.after != null && r.date != null && r.date <= opts.after) return;
      if (r.engine.kind === 'vgl') a = VGL[r.engine.op] ? VGL[r.engine.op](a) : a; else try { a = show(KINDS[r.engine.kind](tokenize(rv ? rvrClean(a) : a), r.engine, {})); if (rv) a = '|' + rvrFold(a); } catch (x) {}
      const n = lvaCap(src, rv ? rvrClean(a) : a); if (n !== w) steps.push({ id: r.id, name: r.name, before: w, after: n, ri }); w = n;
    });
    return { form: w, plain: w, steps, flags: {}, tokens: [] };
  }
  // a form of the parent dialect as the daughter says it
  const vglSay = (w, id) => id === 'plh' ? w.split(' ').map(x => pooSay(x)).join(' ') : id === 'lak' ? w.split(' ').map(x => lakSay(x)).join(' ') : id === 'grn' ? w.split(' ').map(x => grnSay(x)).join(' ') : id === 'aql' ? w.split(' ').map(x => aqSay(x)).join(' ') : id === 'mdd' ? w.split(' ').map(x => mudSay(x)).join(' ') : id === 'rvr' ? w.split(' ').map(x => rvrSay(x)).join(' ') : w.split(' ').map(x => lvaCap(x, VGL_OPS[id].reduce((a, op) => VGL[op](a), x.toLowerCase()))).join(' ');
  const VGL_THE = {
    eva: { m: [['vor', 'von', 'vis', 'vu'], ['vi', 'vons', 'vōro', 'vœves']], f: [['va', 'von', 'ves', 'vē'], ['var', 'vons', 'vāro', 'væves']], n: [['ve', 've', 'vis', 'vu'], ['va', 'va', 'vōro', 'vœves']] },
    egu: { m: [['usho', 'ushon', 'yshes'], ['yshe', 'ushos', 'ushōron']], f: [['usha', 'ushan', 'ushes'], ['ushos', 'ushos', 'ushāron']] },
  };
  // base: the entry, with its stem and class, and form = the word in the parent dialect; a loan has only its own stem
  function vglParadigm(langs, lang, base, cls, gender) {
    const id = lang.morphology.dialect, N = lang.morphology.notes || {}, T = newTable(); if (typeof base !== 'object') return null;
    const loan = !!base.loan, p = oanParadigm({ morphology: { dialect: id === 'eva' ? 'N' : 'C' } }, loan ? { form: 'pap', stem: 'pap', infl: base.infl } : base, cls, gender); if (!p) return null;
    const F = k => { const f = p.forms[k]; if (!f) return ''; const s = vglSay(f, id); return loan ? lvaCap(base.form, base.stem + s.slice(3)) : s; };
    const CASE = { eva: ['Nominative', 'Accusative', 'Genitive', 'Dative'], egu: ['Nominative', 'Accusative', 'Genitive'], rgu: OAN_CASE }[id], W = ['I', 'you', 'he, she, it', 'we', 'you (plural)', 'they'];
    if (cls === 'noun') {
      const f = (c, n) => id === 'egu' && base.infl === 'f' && n === 'Many' && c === 'Nominative' ? F('Accusative|Many') : F(c + '|' + n), A = (VGL_THE[id] || {})[base.gender || gender];
      CASE.forEach(c => ['One', 'Many'].forEach(n => T.put('', c, n, f(c, n))));
      if (A && /^\p{Ll}/u.test(base.form)) CASE.forEach((c, i) => ['One', 'Many'].forEach((n, k) => { const x = f(c, n); if (x) T.put('With “the”', c, n, A[k][i] + ' ' + x); }));
      return T.done(id === 'egu' && base.infl === 'f' ? N.fem : N.noun);
    }
    if (base.infl === 'pro') { CASE.forEach(c => T.put('', c, '', F(c))); return T.done(N.pro); }
    if (cls === 'adj') {
      const G = id === 'eva' ? ['Masculine', 'Feminine', 'Neuter'] : ['Masculine', 'Feminine'];
      ['One', 'Many'].forEach(n => CASE.forEach(c => G.forEach(g => T.put(n, c, g, F([n, id === 'egu' && n === 'Many' && g === 'Feminine' && c === 'Nominative' ? 'Accusative' : c, g].join('|'))))));
      ['Greater (-ir-)', 'Greatest (-il-)'].forEach(r => G.forEach(g => T.put('Comparing', r, g, F('Comparing|' + r + '|' + g)))); T.put('Adverb', 'How', '', F('Adverb|How'));
      return T.done(N.adj);
    }
    const be = base.infl === 'be', D = be ? '' : 'Doing it|', fut = i => { const x = F(D + W[i] + '|Future'), [a, b] = x.split(' '); return id === 'egu' ? b + ' ' + a : x; };
    // the ongoing past keeps one stem all through, that of "I was"
    const on = F(D + 'I|Past, ongoing').replace(/[ao]n?$/, ''), ON = id === 'eva' ? ['a', 'as', 'aþ', 'ame', 'ate', 'anþ'] : ['an', 'as', 'aþ', 'amen', 'ade', 'oþ'];
    const level = x => { let n = on.split('ð').length - 1, i = -1; while (n-- > 0) i = x.indexOf('ð', i + 1); return i < 0 ? x : on + x.slice(i + 1); };
    const row = (t, f) => W.forEach((who, i) => T.put('', t, who, f(i))), six = (t, k) => row(t, i => F(D + W[i] + '|' + (k || t)));
    six('Present');
    if (be) { six('Past'); row('Future', fut); six('Votive'); return T.done(N.be); }
    if (id === 'rgu') six('Past, ongoing'); else row('Past, ongoing', i => on + ON[i]);
    const X = 'Forms that decline|', G = id === 'eva' ? ['Masculine', 'Feminine', 'Neuter'] : ['Masculine', 'Feminine'];
    if (id === 'eva') {
      const d = F(X + 'Done|Neuter'), h = ['garo', 'gares', 'gareþ', 'garme', 'garte', 'garonþ'], h2 = ['garða', 'garðas', 'garðaþ', 'garðame', 'garðate', 'garðanþ'];
      row('Has done', i => d + ' ' + h[i]); row('Had done', i => d + ' ' + h2[i]); six('Past, in stories', 'Past, finished');
    } else { six('Past, finished'); six('Had done'); }
    row('Future', fut); six('Votive'); if (id === 'rgu') six('If only');
    const who = id === 'egu' ? [2, 5] : [0, 1, 2, 3, 4, 5], PS = 'Having it done to one';
    ['Present', 'Past, ongoing', ...(id === 'egu' ? [] : ['Votive'])].forEach(t => who.forEach(i => T.put(PS, t, W[i], t === 'Past, ongoing' && id !== 'rgu' ? level(F(PS + '|' + W[i] + '|' + t)) : F(PS + '|' + W[i] + '|' + t))));
    [['Infinitive', 'Infinitive'], ['Command', 'Command'], ['Command to several', 'Command to several']].forEach(([a, b]) => T.put('Other forms', a, '', F('Other forms|' + b)));
    ['Doing', 'Done', 'Owed'].forEach(r => G.forEach(g => T.put('Forms that decline', r, g, F(X + r + '|' + g))));
    return T.done(N.verb);
  }
  // end of the Vale
  // ---------- The Riverlands, 2,430 to 2,200 BC: Early Trident Andalish (eta), from Hill, and Old Poolish (opo), from Coastal ----------
  Object.assign(VGL, {
    unbreath: w => w.replace(/^h(?=[rn])/, ''),
    lower: w => w.replace(vglRe(`(^|${VGL_C})([iu])(?=r)`), (m, a, c) => a + (c === 'i' ? 'e' : 'o')),
    unround: w => w.replace(/y/g, 'i').replace(/\u0233/g, '\u012b'),
    hardgh: w => w.replace(/\u0263/g, 'g'),
    ll: w => w.replace(/ld/g, 'll'),
    weaka: w => { const n = vglVs(w), i = n[n.length - 1]; return n.length > 1 && w[i] === 'a' && i < w.length - 1 && vglStress(w) !== i ? w.slice(0, i) + 'e' + w.slice(i + 1) : w; },
  });
  Object.assign(VGL_OPS, { eta: ['unbreath', 'shorten', 'lower', 'last', 'unround'], opo: ['hardgh', 'shorten', 'll', 'voice', 'last', 'weaka'] });
  // “the” and “a”, one and then several; the cases are nominative, accusative, genitive (Trident only) and dative
  const RIV_THE = {
    eta: { m: [['vor', 'von', 'vis', 'vu'], ['vi', 'v\u014ds', 'v\u014dron', 'v\u0153ves']], f: [['va', 'van', 'ves', 'v\u0113'], ['var', 'v\u014ds', 'v\u0101ron', 'v\u00e6ves']], n: [['ve', 've', 'vis', 'vu'], ['va', 'va', 'v\u014dron', 'v\u0153ves']] },
    opo: { m: [['shor', 'shon', 'sho'], ['she', 'shos', 'shoves']], f: [['sha', 'shan', 'she'], ['shar', 'shos', 'shaves']] },
  }, RIV_A = {
    eta: { m: ['pel', 'pelon', 'peles', 'pelo'], f: ['pela', 'pelan', 'peles', 'pele'], n: ['pele', 'pele', 'peles', 'pelo'] },
    opo: { m: ['pol', 'polon', 'polo'], f: ['pala', 'palen', 'pele'] },
  };
  function rivParadigm(lang, base, cls, gender) {
    const id = lang.morphology.dialect, tri = id === 'eta', N = lang.morphology.notes || {}, T = newTable(), loan = !!base.loan;
    const p = oanParadigm({ morphology: { dialect: tri ? 'I' : 'C' } }, loan ? { form: 'pap', stem: 'pap', infl: base.infl } : base, cls, gender); if (!p) return null;
    const F = k => { const f = p.forms[k]; if (!f) return ''; const s = vglSay(f, id); return loan ? lvaCap(base.form, base.stem + s.slice(3)) : s; };
    const CASE = tri ? ['Nominative', 'Accusative', 'Genitive', 'Dative'] : ['Nominative', 'Accusative', 'Dative'], W = ['I', 'you', 'he, she, it', 'we', 'you (plural)', 'they'], G = tri ? ['Masculine', 'Feminine', 'Neuter'] : ['Masculine', 'Feminine'];
    if (cls === 'noun') {
      const g = base.gender || gender, low = /^\p{Ll}/u.test(base.form), f = (c, n) => F(c + '|' + n);
      CASE.forEach(c => ['One', 'Many'].forEach(n => T.put('', c, n, f(c, n))));
      if (low && RIV_THE[id][g]) CASE.forEach((c, i) => ['One', 'Many'].forEach((n, k) => { const x = f(c, n); if (x) T.put('With \u201cthe\u201d', c, n, RIV_THE[id][g][k][i] + ' ' + x); }));
      if (low && RIV_A[id][g]) CASE.forEach((c, i) => { const x = f(c, 'One'); if (x) T.put('With \u201ca\u201d', c, 'One', RIV_A[id][g][i] + ' ' + x); });
      return T.done(N.noun);
    }
    if (base.infl === 'pro') { CASE.forEach(c => T.put('', c, '', F(c))); return T.done(N.pro); }
    if (cls === 'adj') {
      ['One', 'Many'].forEach(n => CASE.forEach(c => G.forEach(g => T.put(n, c, g, F([n, c, g].join('|'))))));
      ['Greater (-ir-)', 'Greatest (-il-)'].forEach(r => G.forEach(g => T.put('Comparing', r, g, F('Comparing|' + r + '|' + g)))); T.put('Adverb', 'How', '', F('Adverb|How'));
      return T.done(N.adj);
    }
    const be = base.infl === 'be', D = be ? '' : 'Doing it|', six = (t, k) => W.forEach(who => T.put('', t, who, F(D + who + '|' + (k || t)))), PS = 'Having it done to one', X = 'Forms that decline|';
    if (be) { ['Present', 'Past', 'Future', 'Votive'].forEach(t => six(t)); return T.done(N.be); }
    six('Present'); six('Past, ongoing');
    if (tri) { six('Has done', 'Past, finished'); six('Had done'); six('Past, in stories'); } else { six('Past, finished'); six('Had done'); }
    six('Future'); six('Votive'); six('If only');
    ['Present', 'Past, ongoing', ...(tri ? ['Future'] : []), 'Votive'].forEach(t => W.forEach(who => T.put(PS, t, who, F(PS + '|' + who + '|' + t))));
    ['Infinitive', 'Command', 'Command to several'].forEach(a => T.put('Other forms', a, '', F('Other forms|' + a)));
    ['Doing', 'Done', 'Owed'].forEach(r => G.forEach(g => T.put('Forms that decline', r, g, F(X + r + '|' + g))));
    return T.done(N.verb);
  }
  // end of the Riverlands
  // ---------- Riverish (rvr), 2,200 BC to 300 AC, from Early Trident Andalish ----------
  // Inside the changes C = ch, S = sh; "|" follows a verb's unstressed first part, "'" a vowel kept clear in the second half of a compound
  const RVR_PRE = /^(?:tor|hin|ner|mal|us|ol|al|r\u0153n|ren|mol|\u012bl|re)/, RVR_V = 'aeiou\u00e6\u0153y\u0101\u0113\u012b\u014d\u016b\u01e3\u0233', RVR_S = '\u0101\u0113\u012b\u014d\u016b\u01e3', RVR_L = { a: '\u0101', e: '\u0113', i: '\u012b', o: '\u014d', u: '\u016b' }, RVR_CC = '[bcdfghjklmnprstvwzx\u0263\u014b\u00fe\u00f0CS]';
  const RVR_VERB = new Set('alhindan allaman aluman hinho\u00f0an hint\u014dvan hinuman malb\u012bran malstr\u00e6nnan maluman mollaman molw\u014dnan nerhindan nerornan nerswelan olpakan oltawan oluman ref\u014dlan r\u0153nho\u00f0an torhindan torho\u00f0an usdr\u00e6kkan ushuman usjaldan'.split(' '));
  const RVR_CUT = Object.fromEntries('\u012blm|prula \u014dlm|prula lisa|wne lul|hinda hw\u014dn|san hwon|dornor lufh|arna d\u014dn|san grem|\u014dme sam|erwe sel|b\u014dre luf|t\u012bna san|tale grem|awne tal|erwe grem|b\u014dre hwon|t\u0153rnor ch\u012bv|o\u00f0or run|rufor erw|alwor tal|soma b\u014dr|pere l\u014dd|sele r\u016bm|teme glis|gremor tal|welor septa|slera j\u0113m|liwor j\u0101w|ule sp\u0113r|soma sos|\u0153rdor b\u0153m|folor gam|s\u0153ptor gam|duche ant|avor ant|\u00e6mma n\u0101m|gremor'.split(' ').map(x => [x.replace('|', ''), x.indexOf('|')]));
  const rvrNuc = w => [...w.matchAll(new RegExp(`i[oa]|ie|uo|ei|eu|ou|[${RVR_V}]`, 'g'))].map(m => [m.index, m.index + m[0].length]);
  const rvrFold = w => w.replace(/ch/g, 'C').replace(/sh/g, 'S');
  // how: { pre, cut } for a form of a word that has an unstressed first part or is a compound
  const rvrHow = w => { w = w.toLowerCase(); return { pre: RVR_VERB.has(w) ? w.match(RVR_PRE)[0].length : 0, cut: RVR_CUT[w] || 0 }; };
  function rvrMark(w0, how) {
    const h = how || rvrHow(w0), all = rvrFold(w0), p = all.slice(0, h.pre); let w = all.slice(h.pre);
    if (h.cut) { const n = rvrFold(w0.slice(0, h.cut)).length, i = w.slice(n).search(new RegExp(`[${RVR_V}]`)); if (i >= 0) w = w.slice(0, n + i + 1) + "'" + w.slice(n + i + 1); }
    return p + '|' + w;
  }
  const rvrClean = w => w.replace(/[|']/g, '').replace(/C/g, 'ch').replace(/S/g, 'sh').replace(/Q/g, 'ts');
  const rvrOp = (f, g) => x => { const i = x.indexOf('|'), p = x.slice(0, i), w = x.slice(i + 1); return (g ? g(p) : p) + '|' + f(w); };
  const RVR_IA = { '\u0153': 'o', '\u00e6': 'a', '\u01e3': '\u0101' }, RVR_RE = s => new RegExp(s, 'g');
  const RVR_OPS = {
    r_breath: rvrOp(w => w.replace(/h(?=[lw])/g, '')),
    r_lean: rvrOp(w => w.replace(/([CSj])([\u0153\u00e6\u01e3])/g, (m, a, b) => a + RVR_IA[b]).replace(/[\u0153\u00e6\u01e3]/g, m => 'i' + RVR_IA[m]), p => p.replace(/\u0153/g, 'io')),
    r_stress: rvrOp(w => { const n = rvrNuc(w); return n.length ? w.slice(0, n[0][1]) + w.slice(n[0][1]).replace(RVR_RE(`[${RVR_S}]`), m => m === '\u01e3' ? '\u00e6' : 'aeiou'['\u0101\u0113\u012b\u014d\u016b'.indexOf(m)]) : w; }),
    r_er: rvrOp(w => rvrNuc(w).length > 1 ? w.replace(/or$/, 'er') : w),
    r_th: rvrOp(w => w.replace(/\u00fe/g, 't').replace(/\u00f0/g, 'd').replace(/td/g, 'd')),
    r_gh: rvrOp(w => w.replace(/n?g/g, m => m === 'g' ? '\u0263' : m), p => p.replace(/g/g, '\u0263')),
    r_vz: rvrOp(w => w.replace(RVR_RE(`^f(?=[lr${RVR_V}])`), 'v').replace(RVR_RE(`^s(?=[${RVR_V}])`), 'z').replace(RVR_RE(`([${RVR_V}'])([fs])(?=[${RVR_V}])`), (m, a, c) => a + (c === 'f' ? 'v' : 'z'))),
    r_kh: rvrOp(w => w.replace(RVR_RE(`([${RVR_V}'])([kp])(?=[${RVR_V}])`), (m, a, c) => a + (c === 'k' ? 'x' : 'f'))),
    r_weak: rvrOp(w => { const n = rvrNuc(w); if (!n.length) return w; const b = n[0][1] + (w[n[0][1]] === "'" ? 1 : 0); return w.slice(0, b) + w.slice(b).replace(RVR_RE(`(i[oa]|[${RVR_V}])('?)`), (m, a, c) => c ? m : 'e'); }, p => p.replace(/io/g, 'e')),
    r_eu: rvrOp(w => w.replace(/io/g, 'eu').replace(/ia/g, 'ie')),
    r_break: rvrOp(w => { const n = rvrNuc(w)[0]; return n ? w.slice(0, n[0]) + w.slice(n[0], n[1]).replace('\u0113', 'ie').replace('\u014d', 'uo') + w.slice(n[1]) : w; }),
    r_open: rvrOp(w => { const n = rvrNuc(w)[0]; return n && n[1] - n[0] === 1 && RVR_L[w[n[0]]] && new RegExp(`^${RVR_CC}[${RVR_V}]`).test(w.slice(n[1])) ? w.slice(0, n[0]) + RVR_L[w[n[0]]] + w.slice(n[1]) : w; }),
    r_middle: rvrOp(w => {
      for (let k = 0; k < 2; k++) {
        const n = rvrNuc(w);
        for (let i = 0; i + 2 < n.length; i++) {
          const [a2, b2] = n[i + 1], c = w.slice(n[i][1], a2), d = w.slice(b2, n[i + 2][0]), one = c.length === 1, two = c.length === 2;
          if (w.slice(a2, b2) !== 'e' || w[b2] === "'" || c.includes("'")) continue;
          if (one && d.length === 1 && 'lrnmvzsdfbx\u0263CS'.includes(c) && !('mn'.includes(c) && 'lr'.includes(d)) && !'jwh'.includes(d) && !('d\u0263x'.includes(c) && !'dtlrvn'.includes(d)) || two && c[1] === d && 'lrnxs'.includes(c[0]) || two && d === 't' && /^(nd|ld|rd|st|rt)$/.test(c)) {
            w = (w.slice(0, a2) + w.slice(b2)).replace(/([lrnxs])[dt]t/g, '$1t').replace(/dt/g, 't'); break;
          }
        }
      }
      return w.replace(/v(?=[tk])/g, 'f').replace(/z(?=[tk])/g, 's');
    }),
    r_kht: rvrOp(w => w.replace(/[pfkCx\u0263]t/g, 'xt')),
    r_melt: rvrOp(w => w.replace(RVR_RE(`([${RVR_V}]'?)d(?=[${RVR_V}])`), '$1j').replace(RVR_RE(`([${RVR_V}]'?)b(?=[${RVR_V}])`), '$1v')),
    r_ng: rvrOp(w => w.replace(/nd/g, '\u014b').replace(/mb/g, 'm').replace(/ng(?=.)/g, '\u014b')),
    r_ei: rvrOp(w => w.replace(/\u012b/g, 'ei').replace(/\u016b/g, 'ou'), p => p.replace(/\u012b/g, 'ei')),
    r_single: rvrOp(w => w.replace(/([bdfgklmnprstvzxCS])\1/g, '$1')),
    r_last: rvrOp(w => {
      w = w.replace(/'/g, ''); const n = rvrNuc(w); if (n.length < 2) return w;
      const [a1, b1] = n[n.length - 2], [a2, b2] = n[n.length - 1], t = w.slice(b2), c = w[a2 - 1], gap = a2 - b1; if (w.slice(a2, b2) !== 'e' || gap !== 1) return w;
      if ((b1 - a1 === 2 || RVR_S.includes(w[a1])) && /^[st]?$/.test(t)) return t === 's' && 'szSC'.includes(c) || t === 't' && c === 't' ? w : w.slice(0, a2) + t;
      return t === '' && 'jw'.includes(c) ? w.slice(0, a2) : w;
    }),
    r_hard: rvrOp(w => w.replace(/[bd\u0263vz]+(?=[st]?$)/, m => [...m].map(c => 'ptxfs'['bd\u0263vz'.indexOf(c)]).join(''))),
  };
  Object.assign(VGL, RVR_OPS); VGL_OPS.rvr = Object.keys(RVR_OPS);
  // a word, or a form of it, of Early Trident as Riverish says it
  const rvrSay = (w, how) => w ? lvaCap(w, rvrClean(VGL_OPS.rvr.reduce((a, op) => VGL[op](a), rvrMark(w.toLowerCase(), how)))) : '';
  // small words that stand on their own have broken off their verbs; the other first parts stay
  const RVR_OFF = /^(tor|hin|ner|mal|ol|ren|r\u0153n)/, RVR_HAVE = ['\u0263e', '\u0263es', '\u0263et', '\u0263emen', '\u0263et', '\u0263et'];
  function rvrParadigm(lang, base, cls, gender) {
    const N = lang.morphology.notes || {}, T = newTable();
    if (base.table) { base.table.forEach(r => T.put(...r)); return T.done(base.tableNote || ''); }
    const p = rivParadigm({ morphology: { dialect: 'eta' } }, base.borrowed ? { ...base, loan: true } : base, cls, gender); if (!p) return null;
    const how = rvrHow(base.form), R = (w, h) => rvrSay(w, h || how), F = k => R(p.forms[k]), low = /^\p{Ll}/u.test(base.form);
    if (cls === 'noun') {
      const ver = /^(m|ver)$/.test(base.gender || gender), one = base.only === 'pl' ? '' : F('Nominative|One'), st = String(p.forms['Nominative|One'] || ''), many = base.only === 'sg' || !low ? '' : /^4e?$/.test(base.infl) || ver ? F('Nominative|Many') : R((base.infl === '4n' ? st : st.slice(0, -1)) + 'os');
      T.put('', 'On its own', 'One', one); T.put('', 'On its own', 'Many', many); if (!low) { if (!one) T.put('', 'On its own', '', F('Nominative|Many')); return T.done(N.name); }
      const the = (r, a, b) => { if (one) T.put('With \u201cthe\u201d', r, 'One', a + ' ' + one); if (many) T.put('With \u201cthe\u201d', r, 'Many', b + ' ' + many); };
      the('Doing it', ver ? 'ver' : 've', 've'); the('Done to', ver ? 'ven' : 've', 've'); the('Of it, unfinished or denied', 'ves', 'ves');
      if (one) [['Doing it', ver ? 'pel' : 'pele'], ['Done to', ver ? 'pelen' : 'pele'], ['Of it, unfinished or denied', 'pels']].forEach(([r, a]) => T.put('With \u201ca\u201d', r, 'One', a + ' ' + one));
      return T.done(ver ? N.ver : /^4e?$/.test(base.infl) ? N.old : N.ve);
    }
    if (base.infl === 'pro') { T.put('', 'Doing it', '', F('Nominative')); T.put('', 'Done to', '', F('Accusative')); return T.done(N.pro); }
    if (cls === 'adj') {
      const both = (r, m, n) => { T.put('', r, 'Beside a ver word', F(m)); T.put('', r, 'Beside a ve word, or several', F(n)); };
      const num = p.forms['One|Nominative|Masculine'] ? 'One' : 'Many'; both('Plain', num + '|Nominative|Masculine', num + '|Nominative|Neuter');
      [['Greater', 'Greater (-ir-)'], ['Greatest', 'Greatest (-il-)']].forEach(([r, k]) => both(r, 'Comparing|' + k + '|Masculine', 'Comparing|' + k + '|Neuter'));
      return T.done(N.adj);
    }
    const W = ['I', 'you', 'he, she, it', 'we', 'you (plural)', 'they'], row = (g, t, f) => W.forEach((w, i) => T.put(g, t, w, f(i)));
    if (base.infl === 'be') { row('', 'Present', i => F('Present|' + W[i])); row('', 'Past', i => F('Past|' + W[i])); row('', 'Future', i => R(base.form) + ' ' + RVR_HAVE[i]); return T.done(N.be); }
    const off = how.pre ? (base.form.match(RVR_OFF) || [''])[0] : '', cut = w => off && w ? w.slice(off.length) : w, tail = off ? ' \u2026 ' + off.replace('\u0153', 'e') : '';
    const inf = R(base.form), b = base.form.replace(/[^nm]?n$/, ''), P = [R(b + 'a'), F('Present|you'), F('Present|he, she, it'), F('Present|we'), R(b + 'a\u00fe'), R(b + 'a\u00fe')], done = F('Forms that decline|Done|Neuter');
    row('', 'Present', i => cut(P[i]) + tail); row('', 'Past', i => cut(done) + ' ' + RVR_HAVE[i] + tail); row('', 'Future', i => cut(inf) + ' ' + RVR_HAVE[i] + tail);
    if (base.old) row('', 'Past, in one word', i => F('Past, in stories|' + W[i]));
    const X = 'Other forms'; T.put(X, 'Infinitive', '', inf); T.put(X, 'Command', '', cut(F(X + '|Command')) + tail); T.put(X, 'Command to several', '', cut(F(X + '|Command to several')) + tail);
    T.put(X, 'Done, beside a ver word', '', F('Forms that decline|Done|Masculine')); T.put(X, 'Done, beside a ve word', '', done);
    if (!base.plain) T.put(X, 'Having it done: he, she, it', '', done + ' tuoft');
    return T.done(off ? N.off : N.verb);
  }
  // the first syllable is stressed, except after an unstressed first part
  const RVR_KEYS = [...RVR_VERB].map(w => { const r = rvrSay(w), p = rvrClean(VGL_OPS.rvr.reduce((a, op) => VGL[op](a), rvrMark(w)).split('|')[0]); return [p.length, r.slice(0, p.length) + (r.slice(p.length).match(new RegExp(`^[^${RVR_V}]*[${RVR_V}]`)) || [''])[0]]; });
  function rvrIpa(w) {
    const x = w.replace(/-/g, ''), k = RVR_KEYS.find(([, s]) => x.startsWith(s)), at = k ? k[0] : 0, n = rvrNuc(x).length;
    const say = s => s.replace(/(ie|uo|ei|eu|ou)/g, m => m + '\u032f').replace(/[\u0101\u0113\u012b\u014d\u016b]/g, m => 'aeiou'['\u0101\u0113\u012b\u014d\u016b'.indexOf(m)] + '\u02d0').replace(/ch/g, 't\u0283').replace(/sh/g, '\u0283').replace(/\u00fe/g, '\u03b8').replace(/hl/g, 'l\u0325').replace(/hw/g, '\u028d').replace(/g/g, '\u0261');
    return n < 2 ? say(x) : say(x.slice(0, at)) + '\u02c8' + say(x.slice(at));
  }
  // end of Riverish
  // ---------- Muddish (mdd), 2,200 BC to 300 AC, from Early Trident Andalish. Uses the marks and word lists of Riverish ----------
  const MUD_V = 'aeiou\u00e6\u0153\u0101\u0113\u012b\u014d\u016b\u01e3', MUD_L = { a: '\u0101', e: '\u0113', i: '\u012b', o: '\u014d', u: '\u016b', '\u00e6': '\u01e3' }, MUD_S = Object.fromEntries(Object.entries(MUD_L).map(([a, b]) => [b, a]));
  const mudNuc = w => [...w.matchAll(new RegExp(`ie|uo|ei|ou|ai|au|[${MUD_V}]`, 'g'))].map(m => [m.index, m.index + m[0].length]);
  const mudTail = (w, f) => { const n = mudNuc(w); return n.length ? w.slice(0, n[0][1]) + f(w.slice(n[0][1])) : w; };
  // a light word has i, e, \u00e6 or \u0153 in its first syllable
  const mudLight = w => { const n = mudNuc(w)[0]; return !!n && /[ei\u00e6\u0153\u0113\u012b\u01e3]/.test(w[n[0]]); };
  const mudSwap = (w, cs, m) => w.replace(RVR_RE(`([${MUD_V}'])([${cs}])(?=[${MUD_V}])`), (x, a, c) => a + m[c]);
  const MUD_END = /^(pt|st|kt|xt|rt|lt|nt|nd|rd|ld|mp|lk|rk|lp|lm|rm|lf|lv|rv|ls|rs|ns)$/;
  const MUD_OPS = {
    m_stress: rvrOp(w => mudTail(w, s => s.replace(/[\u0101\u0113\u012b\u014d\u016b\u01e3]/g, c => MUD_S[c]))),
    m_match: rvrOp(w => mudLight(w) ? mudTail(w, s => s.replace(/[aou](?!')/g, 'e')) : w),
    m_e: rvrOp(w => w.replace(/\u0153/g, 'e'), p => p.replace(/\u0153/g, 'e')),
    m_v: rvrOp(w => w.replace(/h?w/g, m => m === 'w' ? 'v' : m)),
    m_er: rvrOp(w => mudNuc(w).length > 1 ? w.replace(/or$/, 'er') : w),
    m_th: rvrOp(w => w.replace(/\u00fe/g, 't').replace(/\u00f0/g, 'd').replace(/td/g, 'd')),
    m_drop: rvrOp(w => {
      const n = mudNuc(w); if (n.length < 2 || !/e$/.test(w) || !mudLight(w)) return w;
      const [a1, b1] = n[n.length - 2], g = w.slice(b1, n[n.length - 1][0]).replace(/'/g, ''), one = g.length === 1;
      if (!(one && (!/[jw]/.test(g) || MUD_S[w[a1]]) || g.length === 2 && (g[0] === g[1] || MUD_END.test(g)))) return w;
      w = w.slice(0, -1); return n.length === 2 && one && MUD_L[w[a1]] ? w.slice(0, a1) + MUD_L[w[a1]] + w.slice(a1 + 1) : w;
    }),
    m_shl: rvrOp(w => w.replace(/hw/g, 'Sv').replace(/hl/g, 'Sl')),
    m_vz: rvrOp(w => mudSwap(w, 'fs', { f: 'v', s: 'z' })),
    m_weak: rvrOp(w => mudTail(w, s => s.replace(RVR_RE(`[${MUD_V}](?!')`), 'e'))),
    m_soft: rvrOp(w => mudSwap(w, 'ptk', { p: 'b', t: 'd', k: 'g' })),
    m_ei: rvrOp(w => w.replace(/\u0113/g, 'ei').replace(/\u014d/g, 'ou')),
    m_long: rvrOp(w => w.replace(/\u01e3/g, '\u0113')),
    m_r: rvrOp(w => { const n = mudNuc(w)[0]; if (!n) return w; const c = w.slice(n[0], n[1]); return w[n[1]] === 'r' && w.length > n[1] + 1 && /^[eo]$/.test(c) ? w.slice(0, n[0]) + (c === 'e' ? 'ie' : 'uo') + w.slice(n[1]) : w; }),
    m_nn: rvrOp(w => w.replace(/nd/g, 'nn').replace(/mb/g, 'mm')),
    m_middle: rvrOp(w => {
      for (let k = 0; k < 2; k++) {
        const n = mudNuc(w);
        for (let i = 0; i + 2 < n.length; i++) {
          const [a2, b2] = n[i + 1], c = w.slice(n[i][1], a2), d = w.slice(b2, n[i + 2][0]), one = c.length === 1, two = c.length === 2;
          if (w.slice(a2, b2) !== 'e' || w[b2] === "'" || c.includes("'")) continue;
          if (one && d.length === 1 && 'lrnmvzsdfbgCS'.includes(c) && !('mn'.includes(c) && 'lr'.includes(d)) && !'jwh'.includes(d) && !('dgb'.includes(c) && !'dlrvn'.includes(d)) || two && c[0] === c[1] && 'lrns'.includes(c[0]) && 'td'.includes(d) && d || two && d === 'd' && 'td'.includes(c[1])) {
            w = (w.slice(0, a2) + w.slice(b2)).replace(/([lrns])\1([td])/g, '$1$2').replace(/([ptkfsCS])d/g, '$1t').replace(/gd/g, 'xt').replace(/bd/g, 'pt').replace(/zd/g, 'st').replace(/vd/g, 'ft').replace(/([lrn])[td][td]/g, '$1t'); break;
          }
        }
      }
      return w;
    }),
    m_sh: rvrOp(w => w.replace(/^s(?=[ptkmnlrw])/, 'S')),
    m_ai: rvrOp(w => w.replace(/\u012b/g, 'ai').replace(/\u016b/g, 'au'), p => p.replace(/\u012b/g, 'ai')),
    m_hard: rvrOp(w => w.replace(/'/g, '').replace(/[bdvz]+(?=[st]?$)/, m => [...m].map(c => 'ptfs'['bdvz'.indexOf(c)]).join(''))),
    m_n: w => w,
  };
  Object.assign(VGL, MUD_OPS); VGL_OPS.mdd = Object.keys(MUD_OPS);
  const mudSay = (w, how) => w ? lvaCap(w, rvrClean(VGL_OPS.mdd.reduce((a, op) => VGL[op](a), rvrMark(w.toLowerCase(), how)))) : '';
  // a weak last -n is only said before a vowel, n, t, d or h, and at a pause
  const mudN = s => s.replace(/(^| )((?:[^ ]*[^n ])?[ea])n(?= [^aeiou\u00e6\u0101\u0113ntdh\u2026])/g, '$1$2');
  const MUD_AUX = ['ga', 'gas', 'gat', 'gamen', 'gat', 'gat'];
  function mudParadigm(lang, base, cls, gender) {
    const N = lang.morphology.notes || {}, T = newTable();
    if (base.table) { base.table.forEach(r => T.put(...r)); return T.done(base.tableNote || ''); }
    const p = rivParadigm({ morphology: { dialect: 'eta' } }, base.borrowed ? { ...base, loan: true } : base, cls, gender); if (!p) return null;
    const how = rvrHow(base.form), R = w => mudSay(w, how), F = k => R(p.forms[k]), low = /^\p{Ll}/u.test(base.form), W = ['I', 'you', 'he, she, it', 'we', 'you (plural)', 'they'];
    if (cls === 'noun') {
      const g = { ver: 'm', va: 'f', ve: 'n' }[base.gender || gender] || base.gender || gender, one = base.only === 'pl' ? '' : F('Nominative|One'), m0 = String(p.forms['Nominative|Many'] || ''), many = base.only === 'sg' || !low ? '' : R(/^(n|4n)$/.test(base.infl) ? m0.slice(0, -1) + 'ar' : m0);
      T.put('', 'On its own', 'One', one); T.put('', 'On its own', 'Many', many); if (!low) { if (!one) T.put('', 'On its own', '', F('Nominative|Many')); return T.done(N.name); }
      const A = { m: ['ver', 'ven', 'vu'], f: ['va', 'van', 'vei'], n: ['ve', 've', 'vu'] }[g]; if (!A) return T.done('');
      [['Doing it', A[0], 've'], ['Done to', A[1], 've'], ['Of it, unfinished or denied', 'ves', 'ves'], ['In it, to it', A[2], 'vef']].forEach(([r, a, b]) => { if (one) T.put('With \u201cthe\u201d', r, 'One', mudN(a + ' ' + one)); if (many) T.put('With \u201cthe\u201d', r, 'Many', b + ' ' + many); });
      if (one) [['Doing it', 'pel'], ['Done to', g === 'n' ? 'pel' : 'pelen'], ['Of it, unfinished or denied', 'pels']].forEach(([r, a]) => T.put('With \u201ca\u201d', r, 'One', mudN(a + ' ' + one)));
      // before an ending that begins with a vowel, a last hard sound is soft again
      const own = (w, e) => { if (!w) return ''; const V = `[${MUD_V}]`; if (/^e/.test(e)) return (new RegExp(V + '[ptkfs]$').test(w) ? w.slice(0, -1) + { p: 'b', t: 'd', k: 'g', f: 'v', s: 'z' }[w.slice(-1)] : w.replace(/e$/, '')) + e; return (e[0] === 'j' && new RegExp(V + '[^' + MUD_V + ']e$').test(w) ? w.slice(0, -1) : w) + e; };
      [['My', 'em'], ['Your', 'jel'], ['Our', 'ez'], ['Your (plural)', 'jez'], ['His, her, its, their own', 'sem']].forEach(([r, e]) => { T.put('Whose it is', r, 'One', own(one, e)); T.put('Whose it is', r, 'Many', own(many, e)); });
      return T.done(g === 'm' ? N.ver : g === 'f' ? N.va : N.ve);
    }
    if (base.infl === 'pro') { T.put('', 'Doing it', '', F('Nominative')); T.put('', 'Done to', '', F('Accusative')); T.put('', 'To', '', F('Dative')); return T.done(N.pro); }
    if (cls === 'adj') {
      const num = p.forms['One|Nominative|Masculine'] ? 'One' : 'Many', both = (r, m, n) => { T.put('', r, 'Beside a ver word', F(m)); T.put('', r, 'Beside a va or ve word, or several', F(n)); };
      both('Plain', num + '|Nominative|Masculine', num + '|Nominative|Neuter'); [['Greater', 'Greater (-ir-)'], ['Greatest', 'Greatest (-il-)']].forEach(([r, k]) => both(r, 'Comparing|' + k + '|Masculine', 'Comparing|' + k + '|Neuter'));
      return T.done(N.adj);
    }
    const GO = ['umo', 'umes', 'ume\u00fe', 'umemen', 'umete', 'umo\u00fe'].map(w => mudSay(w)), row = (t, f) => W.forEach((w, i) => T.put('', t, w, f(i)));
    if (base.infl === 'be') { row('Present', i => F('Present|' + W[i])); row('Past', i => F('Past|' + W[i])); row('Future', i => R('h\u0113\u00f0ende') + ' ' + GO[i]); return T.done(N.be); }
    const done = F('Forms that decline|Done|Neuter'), doing = F('Forms that decline|Doing|Neuter'), X = 'Other forms';
    row('Present', i => F('Present|' + W[i])); row('Past', i => done + ' ' + MUD_AUX[i]); row('Future', i => doing + ' ' + GO[i]);
    if (base.old) row('Past, in one word', i => F('Past, in stories|' + W[i]));
    T.put(X, 'Infinitive', '', R(base.form)); T.put(X, 'Command', '', F(X + '|Command')); T.put(X, 'Command to several', '', F(X + '|Command to several')); T.put(X, 'Doing', '', doing);
    T.put(X, 'Done, beside a ver word', '', F('Forms that decline|Done|Masculine')); T.put(X, 'Done, beside a va or ve word', '', done);
    if (!base.plain) T.put(X, 'Having it done: he, she, it', '', done + ' souvet');
    return T.done(N.verb);
  }
  const MUD_KEYS = [...RVR_VERB].map(w => { const r = mudSay(w), p = rvrClean(VGL_OPS.mdd.reduce((a, op) => VGL[op](a), rvrMark(w)).split('|')[0]); return [p.length, r.slice(0, p.length) + (r.slice(p.length).match(new RegExp(`^[^${MUD_V}]*[${MUD_V}]`)) || [''])[0]]; });
  function mudIpa(w) {
    const x = w.replace(/-/g, ''), k = MUD_KEYS.find(([, s]) => x.startsWith(s)), at = k ? k[0] : 0, n = mudNuc(x).length;
    const say = s => s.replace(/(ie|uo|ei|ou|ai|au)/g, m => m + '\u032f').replace(/[\u0101\u0113\u012b\u014d\u016b\u01e3]/g, m => MUD_S[m] + '\u02d0').replace(/([bdfgklmnprstvzj])\1/g, '$1\u02d0').replace(/ch/g, 't\u0283').replace(/sh/g, '\u0283').replace(/\u00fe/g, '\u03b8').replace(/\u014b/g, '\u014b').replace(/hl/g, 'l\u0325').replace(/hw/g, '\u028d').replace(/g/g, '\u0261');
    return n < 2 ? say(x) : say(x.slice(0, at)) + '\u02c8' + say(x.slice(at));
  }
  // end of Muddish
  // ---------- Aquilish (aql), 2,200 BC to 300 AC, from Early Trident Andalish. Uses the marks and word lists of Riverish, and the first changes of Muddish ----------
  const aqNuc = w => [...w.matchAll(new RegExp(`ea|oa|[${MUD_V}]`, 'g'))].map(m => [m.index, m.index + m[0].length]);
  const aqTail = (w, f) => { const n = aqNuc(w); return n.length ? w.slice(0, n[0][1]) + f(w.slice(n[0][1])) : w; };
  const AQ_END = /^(pt|st|kt|rt|lt|nt|nd|rd|ld|mp|mb|lk|rk|lp|lm|rm|lf|rf|lv|rv|ls|rs|ns|rn|rl|ln|lb|rb|n\u00fe|r\u00fe|l\u00fe|r\u00f0|l\u00f0)$/;
  const aqLong = (w, ok) => { const n = aqNuc(w)[0]; return n && MUD_L[w[n[0]]] && ok.test(w.slice(n[1])) ? w.slice(0, n[0]) + MUD_L[w[n[0]]] + w.slice(n[1]) : w; };
  const aqHard = w => w.replace(/[bdgvz\u00f0]+$/, m => [...m].map(c => 'ptkfs\u00fe'['bdgvz\u00f0'.indexOf(c)]).join(''));
  const AQ_OPEN = new RegExp(`^[^${MUD_V}'][${MUD_V}]`);
  const AQ_OPS = {
    a_stress: MUD_OPS.m_stress, a_match: MUD_OPS.m_match, a_oe: MUD_OPS.m_e, a_v: MUD_OPS.m_v, a_er: MUD_OPS.m_er,
    a_climb: rvrOp(w => w.replace(/\u0113/g, '\u012b').replace(/\u014d/g, '\u016b')),
    a_e: rvrOp(w => w.replace(/\u00e6/g, 'e').replace(/\u01e3/g, '\u0113')),
    a_drop: rvrOp(w => {
      const n = aqNuc(w); if (n.length < 2 || !/[aeiou]$/.test(w)) return w;
      const [a1, b1] = n[n.length - 2], g = w.slice(b1, n[n.length - 1][0]).replace(/'/g, ''), one = g.length === 1;
      if (!(one && g !== 'j' || g.length === 2 && (g[0] === g[1] || AQ_END.test(g)))) return w;
      w = w.slice(0, -1); return n.length === 2 && one && MUD_L[w[a1]] ? w.slice(0, a1) + MUD_L[w[a1]] + w.slice(a1 + 1) : w;
    }),
    a_hard: rvrOp(aqHard),
    a_h: rvrOp(w => w.replace(/h/g, ''), p => p.replace(/h/g, '')),
    a_open: rvrOp(w => aqLong(w, AQ_OPEN)),
    a_weak: rvrOp(w => aqTail(w, s => s.replace(RVR_RE(`[${MUD_V}](?!')`), 'e'))),
    a_sh: rvrOp(w => w.replace(/C/g, 'S')),
    a_gh: rvrOp(w => w.replace(RVR_RE(`([ng]?)g(?=[${MUD_V}rl])`), (m, a) => a ? m : 'h')),
    a_nd: rvrOp(w => aqLong(w, /^(nd|mb)/)),
    a_ea: rvrOp(w => w.replace(/\u0113/g, 'ea').replace(/[\u0101\u014d]/g, 'oa')),
    a_middle: rvrOp(w => {
      for (let k = 0; k < 2; k++) {
        const n = aqNuc(w);
        for (let i = 0; i + 2 < n.length; i++) {
          const [a2, b2] = n[i + 1], c = w.slice(n[i][1], a2), d = w.slice(b2, n[i + 2][0]), one = c.length === 1, two = c.length === 2 && c[0] === c[1], D = d.length === 1;
          if (w.slice(a2, b2) !== 'e' || w[b2] === "'" || c.includes("'")) continue;
          if (one && D && 'lrnmvsdfbS\u00fe\u00f0'.includes(c) && !('mn'.includes(c) && 'lr'.includes(d)) && !'jwh'.includes(d) && !('db'.includes(c) && !'drvn'.includes(d)) || two && 'lrns'.includes(c[0]) && D && 'tdm'.includes(d) || two && D && c[1] === d) {
            w = (w.slice(0, a2) + w.slice(b2)).replace(/(.)\1+/g, '$1$1').replace(/([lrns])\1(?=[tdm])/g, '$1'); break;
          }
        }
      }
      return w.replace(/([ptkfsS])d/g, '$1t').replace(/bd/g, 'pt').replace(/vd/g, 'ft').replace(/dt|td/g, 'tt');
    }),
    a_ou: x => { const i = x.indexOf('|'), p = x.slice(0, i), w = x.slice(i + 1); return (new RegExp(`^[^l${MUD_V}]`).test(w) ? p.replace(/^[aou]l$/, 'ou') : p) + '|' + w.replace(RVR_RE(`([${MUD_V}']?)[aou]l(?=[^l${MUD_V}'])`), (m, a) => a ? m : 'ou'); },
    a_r: rvrOp(w => w.replace(/r(?=[sS\u00fe])/g, '')),
    a_n: rvrOp(w => { w = w.replace(/'/g, ''); return aqNuc(w).length > 1 && /[^mnj]en$/.test(w) && !/[bcdfghklprstvS\u00fe\u00f0][rlw]en$|[aeiou]en$/.test(w) ? w.slice(0, -2) + (/[pbfv]en$/.test(w) ? 'm' : 'n') : w; }),
    a_single: rvrOp(w => w.replace(/([^aeiou])\1/g, '$1')),
  };
  Object.assign(VGL, AQ_OPS); VGL_OPS.aql = Object.keys(AQ_OPS);
  const aqSay = (w, how) => w ? lvaCap(w, rvrClean(VGL_OPS.aql.reduce((a, op) => VGL[op](a), rvrMark(w.toLowerCase(), how)))) : '';
  const AQ_VOW = new RegExp(`^[${MUD_V}]`, 'i');
  function aqParadigm(lang, base, cls, gender) {
    const N = lang.morphology.notes || {}, T = newTable();
    if (base.table) { base.table.forEach(r => T.put(...r)); return T.done(base.tableNote || ''); }
    const p = rivParadigm({ morphology: { dialect: 'eta' } }, base.borrowed ? { ...base, loan: true } : base, cls, gender); if (!p) return null;
    const how = rvrHow(base.form), R = w => aqSay(w, how), F = k => R(p.forms[k]), low = /^\p{Ll}/u.test(base.form), W = ['I', 'you', 'he, she, it', 'we', 'you (plural)', 'they'];
    if (cls === 'noun') {
      const ver = /^(m|ver)$/.test(base.gender || gender), one = base.only === 'pl' ? '' : F('Nominative|One'), m0 = String(p.forms['Accusative|Many'] || ''); let many = base.only === 'sg' || !low ? '' : R(m0);
      if (many && !/es$/.test(many)) many = R(m0.slice(0, -1) + 'os');
      T.put('', 'On its own', 'One', one); T.put('', 'On its own', 'Many', many); if (!low) { if (!one) T.put('', 'On its own', '', F('Nominative|Many')); return T.done(N.name); }
      const ve = w => AQ_VOW.test(w) ? "v'" + w : 've ' + w;
      [['Doing it', 'ver'], ['Done to, or with a small word', 'ven']].forEach(([r, a]) => { if (one) T.put('With \u201cthe\u201d', r, 'One', ver ? a + ' ' + one : ve(one)); if (many) T.put('With \u201cthe\u201d', r, 'Many', ve(many)); });
      if (one) T.put('With \u201cthe\u201d', 'Of it, unfinished or denied', 'One', 'ves ' + one); if (many) T.put('With \u201cthe\u201d', 'Of it, unfinished or denied', 'Many', 'ves ' + many);
      if (one) [['Doing it', 'pel'], ['Done to, or with a small word', ver ? 'pelen' : 'pel'], ['Of it, unfinished or denied', 'pels']].forEach(([r, a]) => T.put('With \u201ca\u201d', r, 'One', a + ' ' + one));
      // a last sound that has hardened is soft again before a vowel, as it is in the plural
      const soft = many && aqHard(many.slice(0, -2)) === one ? many.slice(0, -2) : one;
      [['My', 'em'], ['Your', 'jel'], ['Our', '\u012bs'], ['Your (plural)', 'j\u012bs'], ['His, her, its, their own', 'sem']].forEach(([r, e]) => { if (one) T.put('Whose it is', r, 'One', (AQ_VOW.test(e) ? soft : one) + e); if (many) T.put('Whose it is', r, 'Many', many + e); });
      return T.done(ver ? N.ver : N.ve);
    }
    if (base.infl === 'pro') { T.put('', 'Doing it', '', F('Nominative')); T.put('', 'Done to', '', F('Accusative')); return T.done(N.pro); }
    if (cls === 'adj') {
      const num = p.forms['One|Nominative|Masculine'] ? 'One' : 'Many', both = (r, m, n) => { T.put('', r, 'Beside a ver word', F(m)); T.put('', r, 'Beside a ve word, or several', F(n)); };
      both('Plain', num + '|Nominative|Masculine', num + '|Nominative|Neuter'); [['Greater', 'Greater (-ir-)'], ['Greatest', 'Greatest (-il-)']].forEach(([r, k]) => both(r, 'Comparing|' + k + '|Masculine', 'Comparing|' + k + '|Neuter'));
      return T.done(N.adj);
    }
    const row = (t, f) => W.forEach((w, i) => T.put('', t, w, f[i])), now = W.map(w => F('Present|' + w)), X = 'Other forms', Y = 'Pointing to a known thing'; let past;
    if (base.infl === 'be') { row('Now, or to come', now); row('Past', W.map(w => F('Past|' + w))); return T.done(N.be); }
    const s = F('Past, in stories|I');
    if (/^(.*[^aeiou])?s\u012br$/.test(s) && /uman$/.test(base.form)) past = ['', 'es', 'e\u00fe', 'men', 'et', 'e\u00fe'].map(e => s + e);
    else { const st = F('Past, ongoing|he, she, it').replace(/[d\u00f0]e\u00fe$/, '\u00f0'); past = [F('Past, ongoing|I'), st + 'es', st, st + (/\u00f0men$/.test(F('Past, ongoing|we')) ? 'men' : 'emen'), st + 'et', st]; }
    row('Now, or to come', now); row('Past', past);
    if (!base.plain) [['He, she or it, now or to come', now[2]], ['He, she or it, past', past[2]]].forEach(([r, v]) => [['A ver word', 'en'], ['A ve word', 'e'], ['Several', 'es']].forEach(([c, e]) => T.put(Y, r, c, v + e)));
    T.put(X, 'Infinitive', '', R(base.form)); T.put(X, 'Command', '', F(X + '|Command')); T.put(X, 'Command to several', '', F(X + '|Command to several'));
    T.put(X, 'Done, beside a ver word', '', F('Forms that decline|Done|Masculine')); T.put(X, 'Done, beside a ve word, or several', '', F('Forms that decline|Done|Neuter'));
    return T.done(N.verb);
  }
  const AQ_KEYS = [...RVR_VERB].map(w => { const r = aqSay(w), p = rvrClean(VGL_OPS.aql.reduce((a, op) => VGL[op](a), rvrMark(w)).split('|')[0]); return [p.length, r.slice(0, p.length) + (r.slice(p.length).match(new RegExp(`^[^${MUD_V}]*[${MUD_V}]`)) || [''])[0]]; });
  function aqIpa(w) {
    const x = w.replace(/[-']/g, ''), k = AQ_KEYS.find(([, s]) => x.startsWith(s)), at = k ? k[0] : 0, n = (x.match(new RegExp(`ea|oa|ou|[${MUD_V}]`, 'g')) || []).length;
    const say = s => s.replace(/([bdfkpstv\u00fe\u00f0h])([nm])$/, '$1$2\u0329').replace(/(ea|oa|ou)/g, m => m + '\u032f').replace(/[\u0101\u0113\u012b\u014d\u016b]/g, m => MUD_S[m] + '\u02d0').replace(/ch/g, 't\u0283').replace(/sh/g, '\u0283').replace(/\u00fe/g, '\u03b8').replace(/g/g, '\u0261');
    return n < 2 ? say(x) : say(x.slice(0, at)) + '\u02c8' + say(x.slice(at));
  }
  // end of Aquilish
  // ---------- Grennish (grn), 2,200 BC to 300 AC, from Early Trident Andalish. Uses the marks and word lists of Riverish and the vowel tables of Muddish; inside the changes Q = ts ----------
  const grnNuc = w => [...w.matchAll(new RegExp(`ai|au|[${MUD_V}]`, 'g'))].map(m => [m.index, m.index + m[0].length]);
  const grnTail = (w, f) => { const n = grnNuc(w); return n.length ? w.slice(0, n[0][1]) + f(w.slice(n[0][1])) : w; };
  // a short word has a short first vowel and only one consonant after it
  const grnShort = w => { const n = grnNuc(w)[0]; return !!n && n[1] - n[0] === 1 && !!MUD_L[w[n[0]]] && new RegExp(`^[^${MUD_V}'][${MUD_V}]`).test(w.slice(n[1])); };
  const GRN_END = /^(pt|st|kt|rt|lt|nt|nd|rd|ld|mp|mb|lk|rk|lp|lm|rm|lf|rf|lv|rv|rw|lw|ls|rs|rn|rl|ln|lb|rb|n\u00fe|r\u00fe|l\u00fe|r\u00f0|l\u00f0|ng)$/;
  const GRN_E = RVR_RE(`[${MUD_V}](?!')`);
  const GRN_OPS = {
    n_stress: rvrOp(w => grnTail(w, s => s.replace(/[\u0101\u0113\u012b\u014d\u016b\u01e3]/g, c => MUD_S[c]))),
    n_low: rvrOp(w => w.replace(/[iu](?=r)/g, m => m === 'i' ? 'e' : 'o')),
    n_er: rvrOp(w => grnNuc(w).length > 1 ? w.replace(/or$/, 'er') : w),
    n_breath: rvrOp(w => w.replace(/h(?=[lw])/g, 'x')),
    n_weak: rvrOp(w => { if (!grnShort(w)) return grnTail(w, s => s.replace(GRN_E, 'e')); const k = grnNuc(w)[1][1]; return w.slice(0, k) + w.slice(k).replace(GRN_E, 'e'); }),
    n_ns: rvrOp(w => w.replace(RVR_RE(`([${MUD_V}])n(?=[sf\u00fe])`), (m, a) => MUD_L[a] || a)),
    n_ts: rvrOp(w => w.replace(/C/g, 'Q')),
    n_drop: rvrOp(w => {
      const n = grnNuc(w); if (grnShort(w) || n.length < 2 || !/e$/.test(w)) return w;
      const g = w.slice(n[n.length - 2][1], n[n.length - 1][0]).replace(/'/g, '');
      return g.length === 1 && g !== 'j' || g.length === 2 && (g[0] === g[1] || GRN_END.test(g)) ? w.slice(0, -1).replace(/([rl])w$/, '$1v') : w;
    }),
    n_ai: rvrOp(w => w.replace(/\u0113/g, 'ai').replace(/\u014d/g, 'au')),
    n_soft: rvrOp(w => w.replace(RVR_RE(`([${MUD_V}'])([bg])(?=[${MUD_V}])`), (m, a, c) => a + (c === 'b' ? 'v' : 'j'))),
    n_o: rvrOp(w => w.replace(/\u0101/g, '\u014d')),
    n_ya: rvrOp(w => { const n = grnNuc(w)[0]; return n && w[n[0]] === 'e' && new RegExp(`^r[^${MUD_V}r']`).test(w.slice(n[1])) ? w.slice(0, n[0]) + (w[n[0] - 1] === 'j' ? 'a' : 'ja') + w.slice(n[1]) : w; }),
    n_e: rvrOp(w => w.replace(/\u00e6/g, 'e').replace(/\u01e3/g, '\u0113')),
    // the weight of the first syllable was settled long before: the second vowel of a short word is never dropped
    n_middle: rvrOp(w => {
      const short = grnShort(w);
      for (let k = 0; k < 2; k++) {
        const n = grnNuc(w);
        for (let i = 0; i + 2 < n.length; i++) {
          const [a2, b2] = n[i + 1], c = w.slice(n[i][1], a2), d = w.slice(b2, n[i + 2][0]), D = d.length === 1;
          if (short && !i || w.slice(a2, b2) !== 'e' || w[b2] === "'" || c.includes("'")) continue;
          if (c.length === 1 && D && 'lrnmvwsdfbS\u00fe\u00f0k'.includes(c) && !('mn'.includes(c) && 'lr'.includes(d)) && !'jwxh'.includes(d) && !('dbk'.includes(c) && !'drvn'.includes(d)) && !(c === 'w' && !'rln'.includes(d)) || c.length === 2 && c[0] === c[1] && 'lrns'.includes(c[0]) && D && 'tdm'.includes(d) || c.length === 2 && c[0] === c[1] && c[1] === d) {
            w = (w.slice(0, a2) + w.slice(b2)).replace(/(.)\1+/g, '$1$1').replace(/([lrns])\1(?=[tdm])/g, '$1'); break;
          }
        }
      }
      return w.replace(/([ptkfsS])d/g, '$1t').replace(/dt|td/g, 'tt');
    }),
    n_short: rvrOp(w => { const n = grnNuc(w)[0]; return n && /^[\u012b\u016b\u014d\u0113]$/.test(w.slice(n[0], n[1])) && new RegExp(`^[^${MUD_V}'][^${MUD_V}'jw]`).test(w.slice(n[1])) ? w.slice(0, n[0]) + MUD_S[w[n[0]]] + w.slice(n[1]) : w; }),
    n_n: rvrOp(w => grnNuc(w).length > 1 ? w.replace(/([aeiou])n$/, '$1') : w),
    n_w: rvrOp(w => w.replace(RVR_RE(`([${MUD_V}])v(?=[${MUD_V}])`), '$1w')),
    n_on: rvrOp(w => { const n = grnNuc(w)[0]; return (n && w.slice(n[0], n[1]) === 'a' && /[nm]/.test(w[n[1]] || '') ? w.slice(0, n[0]) + 'o' + w.slice(n[1]) : w).replace(/'/g, ''); }),
  };
  Object.assign(VGL, GRN_OPS); VGL_OPS.grn = Object.keys(GRN_OPS);
  const grnSay = (w, how) => w ? lvaCap(w, rvrClean(VGL_OPS.grn.reduce((a, op) => VGL[op](a), rvrMark(w.toLowerCase(), how)))) : '';
  const GRN_THE = { ver: ['ver', 'ven', 'ves', 'vu'], va: ['va', 'van', 'ves', 'vai'], ve: ['ve', 've', 'ves', 'vu'], many: ['vi', 'vaus', 'vaure', 'vewes'] }, GRN_A = { ver: ['pel', 'pelo', 'peles', 'pelo'], va: ['pela', 'pela', 'peles', 'pele'], ve: ['pele', 'pele', 'peles', 'pelo'] };
  function grnParadigm(lang, base, cls, gender) {
    const N = lang.morphology.notes || {}, T = newTable();
    if (base.table) { base.table.forEach(r => T.put(...r)); return T.done(base.tableNote || ''); }
    const p = rivParadigm({ morphology: { dialect: 'eta' } }, base.borrowed ? { ...base, loan: true } : base, cls, gender); if (!p) return null;
    const how = rvrHow(base.form), R = w => grnSay(w, how), F = k => R(p.forms[k]), low = /^\p{Ll}/u.test(base.form), W = ['I', 'you', 'he, she, it', 'we', 'you (plural)', 'they'];
    const CASE = [['Nominative', 'Doing it'], ['Accusative', 'Done to'], ['Genitive', 'Of it, unfinished or denied'], ['Dative', 'In it, to it, with it']];
    if (cls === 'noun') {
      const g = { m: 'ver', f: 'va', n: 've' }[base.gender || gender] || base.gender || gender, f = (c, n) => base.only === (n === 'One' ? 'pl' : 'sg') || !low && n === 'Many' && F('Nominative|One') ? '' : F(c + '|' + n);
      CASE.forEach(([c, r]) => ['One', 'Many'].forEach(n => T.put('', r, low ? n : '', f(c, n))));
      if (!low || !GRN_THE[g]) return T.done(N.name);
      CASE.forEach(([c, r], i) => { const a = f(c, 'One'), b = f(c, 'Many'); if (a) T.put('With \u201cthe\u201d', r, 'One', GRN_THE[g][i] + ' ' + a); if (b) T.put('With \u201cthe\u201d', r, 'Many', GRN_THE.many[i] + ' ' + b); });
      CASE.forEach(([c, r], i) => { const a = f(c, 'One'); if (a) T.put('With \u201ca\u201d', r, 'One', GRN_A[g][i] + ' ' + a); });
      return T.done(N[g]);
    }
    if (base.infl === 'pro') { CASE.forEach(([c, r]) => T.put('', r, '', F(c))); return T.done(N.pro); }
    const G = [['Masculine', 'Beside a ver word'], ['Feminine', 'Beside a va word'], ['Neuter', 'Beside a ve word']];
    if (cls === 'adj') {
      ['One', 'Many'].forEach(n => CASE.forEach(([c, r]) => G.forEach(([g, h]) => T.put(n, r, h, F([n, c, g].join('|'))))));
      [['Greater', 'Greater (-ir-)'], ['Greatest', 'Greatest (-il-)']].forEach(([r, k]) => G.forEach(([g, h]) => T.put('Comparing', r, h, F('Comparing|' + k + '|' + g)))); T.put('Comparing', 'In that way', '', F('Adverb|How'));
      return T.done(N.adj);
    }
    const row = (t, f) => W.forEach((w, i) => T.put('', t, w, f(w, i))), X = 'Other forms', inf = R(base.form), SIL = ['silo', 'siles', 'sile\u00fe', 'silemen', 'silete', 'silo\u00fe'].map(w => grnSay(w)), HAVE = ['garo', 'gares', 'gare\u00fe', 'garemen', 'garete', 'garo\u00fe'].map(w => grnSay(w)), BE = ['h\u0113n', 'h\u0113s', 'h\u0113\u00fe', 'h\u0113men', 'h\u0113te', 'h\u014d\u00fe'].map(w => grnSay(w));
    row('Now', w => F('Present|' + w));
    if (base.infl === 'be') { row('Past', w => F('Past|' + w)); row('To come', (w, i) => SIL[i] + ' ' + inf); return T.done(N.be); }
    const done = F('Forms that decline|Done|Neuter');
    row('Past', w => F('Past, in stories|' + w)); row('To come', (w, i) => SIL[i] + ' ' + inf); row('Just done', (w, i) => done + ' ' + HAVE[i]); row('Being at it', (w, i) => BE[i] + ' vu ' + inf);
    if (!base.plain) row('Having it done to one', (w, i) => BE[i] + ' ' + done);
    T.put(X, 'Infinitive', '', inf); T.put(X, 'Command', '', F(X + '|Command')); T.put(X, 'Command to several', '', F(X + '|Command to several'));
    [['Doing', 'Doing'], ['Done', 'Done'], ['To be done', 'Owed']].forEach(([r, k]) => G.forEach(([g, h]) => T.put('Forms that decline', r, h, F('Forms that decline|' + k + '|' + g))));
    return T.done(N.verb);
  }
  const GRN_KEYS = [...RVR_VERB].map(w => { const r = grnSay(w), p = rvrClean(VGL_OPS.grn.reduce((a, op) => VGL[op](a), rvrMark(w)).split('|')[0]); return [p.length, r.slice(0, p.length) + (r.slice(p.length).match(new RegExp(`^[^${MUD_V}]*[${MUD_V}]`)) || [''])[0]]; });
  function grnIpa(w) {
    const x = w.replace(/-/g, ''), k = GRN_KEYS.find(([, s]) => x.startsWith(s)), at = k ? k[0] : 0, n = grnNuc(x).length;
    const say = s => s.replace(/(ai|au)/g, m => m + '\u032f').replace(/[\u0101\u0113\u012b\u014d\u016b]/g, m => MUD_S[m] + '\u02d0').replace(/([bdfgklmnprstvzjw\u00fe\u00f0x])\1/g, '$1\u02d0').replace(/n(?=[gk])/g, '\u014b').replace(/ch/g, 't\u0283').replace(/sh/g, '\u0283').replace(/\u00fe/g, '\u03b8').replace(/g/g, '\u0261');
    return n < 2 ? say(x) : say(x.slice(0, at)) + '\u02c8' + say(x.slice(at));
  }
  // end of Grennish
  // ---------- Lakish (lak), 2,200 BC to 300 AC, from Early Trident Andalish. Uses the marks and word lists of Riverish and the vowel tables of Muddish ----------
  const lakNuc = w => [...w.matchAll(new RegExp(`ai|au|ie|ue|ui|[${MUD_V}]`, 'g'))].map(m => [m.index, m.index + m[0].length]);
  const lakTail = (w, f) => { const n = lakNuc(w); return n.length ? w.slice(0, n[0][1]) + f(w.slice(n[0][1])) : w; }, lakMany = w => lakNuc(w).length > 1;
  const LAK_END = /^(pt|st|kt|rt|lt|nt|nd|ld|mp|mb|lk|rk|lp|lm|rm|lf|rf|lv|rv|rw|lw|ls|rs|rn|rl|ln|lb|rb|ng|ns|nz|rz|lz)$/;
  const lakOpen = s => s.replace(/ie|ue|[iu]/g, m => ({ i: 'e', u: 'o' })[m] || m), lakE = s => s.replace(/[\u0153\u00e6]/g, 'e').replace(/\u01e3/g, '\u0113');
  const lakHard = w => w.replace(/[bdgvz]+$/, m => [...m].map(c => 'ptkfs'['bdgvz'.indexOf(c)]).join(''));
  const LAK_OPS = {
    k_stress: rvrOp(w => lakTail(w, s => s.replace(/[\u0101\u0113\u012b\u014d\u016b\u01e3]/g, c => MUD_S[c]))),
    k_low: rvrOp(w => w.replace(/[iu](?=r)/g, m => m === 'i' ? 'e' : 'o')),
    k_er: rvrOp(w => lakMany(w) ? w.replace(/or$/, 'er') : w),
    k_e: rvrOp(lakE, lakE),
    k_th: rvrOp(w => w.replace(/\u00fe/g, 't').replace(/\u00f0/g, 'd').replace(/td/g, 'd')),
    k_breath: rvrOp(w => w.replace(/h(?=[lw])/g, '')),
    k_weak: rvrOp(w => lakTail(w, s => s.replace(RVR_RE(`[${MUD_V}](?!')`), 'e'))),
    k_vz: rvrOp(w => mudSwap(w, 'fs', { f: 'v', s: 'z' })),
    k_n: rvrOp(w => lakMany(w) ? w.replace(/([aeiou])n$/, '$1') : w),
    k_ie: rvrOp(w => w.replace(/\u0113/g, 'ie').replace(/\u014d/g, 'ue')),
    k_open: rvrOp(lakOpen, lakOpen),
    k_drop: rvrOp(w => {
      const n = lakNuc(w); if (n.length < 2 || !/e$/.test(w)) return w;
      const g = w.slice(n[n.length - 2][1], n[n.length - 1][0]).replace(/'/g, '');
      return g.length === 1 || g.length === 2 && (g[0] === g[1] || LAK_END.test(g)) ? w.slice(0, -1).replace(/([rl])w$/, '$1v') : w;
    }),
    k_middle: rvrOp(w => {
      for (let k = 0; k < 2; k++) {
        const n = lakNuc(w);
        for (let i = 0; i + 2 < n.length; i++) {
          const [a2, b2] = n[i + 1], c = w.slice(n[i][1], a2), d = w.slice(b2, n[i + 2][0]), D = d.length === 1, two = c.length === 2 && c[0] === c[1];
          if (w.slice(a2, b2) !== 'e' || w[b2] === "'" || c.includes("'")) continue;
          if (c.length === 1 && D && 'lrnmvwzsdfbSkC'.includes(c) && !('mn'.includes(c) && 'lr'.includes(d)) && !'jwh'.includes(d) && !('dbkC'.includes(c) && !'drvnt'.includes(d)) && !(c === 'w' && !'rln'.includes(d)) || two && 'lrns'.includes(c[0]) && D && 'tdm'.includes(d) || two && c[1] === d) {
            w = (w.slice(0, a2) + w.slice(b2)).replace(/(.)\1+/g, '$1$1').replace(/([lrns])\1(?=[tdm])/g, '$1'); break;
          }
        }
      }
      return w.replace(/([ptkfsSC])d/g, '$1t').replace(/dt|td/g, 'tt').replace(/v(?=t)/g, 'f').replace(/z(?=t)/g, 's');
    }),
    k_ai: rvrOp(w => w.replace(/\u012b/g, 'ai').replace(/\u016b/g, 'au'), p => p.replace(/\u012b/g, 'ai')),
    k_ar: rvrOp(w => { const n = lakNuc(w)[0]; return n && w.slice(...n) === 'e' && new RegExp(`^r[^${MUD_V}r']`).test(w.slice(n[1])) ? w.slice(0, n[0]) + 'a' + w.slice(n[1]) : w; }),
    k_ui: rvrOp(w => w.replace(/ie/g, '\u012b').replace(/ue/g, 'ui')),
    k_single: rvrOp(w => w.replace(/([^aeiou])\1/g, '$1')),
    k_slip: rvrOp(w => w.replace(/([aeo])([lr])([pbmkvf])$/, '$1$2e$3')),
    k_wide: rvrOp(w => w.replace(/ai/g, '\u0101').replace(/au/g, '\u014d').replace(/aj$/, '\u0101'), p => p.replace(/ai/g, '\u0101')),
    k_t: rvrOp(w => lakMany(w) ? w.replace(/et$/, 'e') : w),
    k_hard: rvrOp(w => lakHard(w.replace(/'/g, ''))),
  };
  Object.assign(VGL, LAK_OPS); VGL_OPS.lak = Object.keys(LAK_OPS);
  const lakRun = (w, how, ops) => rvrClean(ops.reduce((a, op) => VGL[op](a), rvrMark(w.toLowerCase(), how)));
  const lakSay = (w, how) => w ? lvaCap(w, lakRun(w, how, VGL_OPS.lak)) : '';
  const lakN = (a, w) => a + (new RegExp(`^[${MUD_V}bdht]`).test(w) ? 'n ' : ' ') + w;
  // the fond word in -el: the vowel was short, because the stress stood on the ending
  const lakFond = w => lakSay(w.toLowerCase().replace(/(or|a|e|o)$/, '').replace(/[\u0101\u0113\u012b\u014d\u016b\u01e3]/g, c => MUD_S[c]).replace(/[\u0153\u00e6]/g, 'e') + '\u014dla', { pre: 0, cut: 0 });
  function lakParadigm(lang, base, cls, gender) {
    const N = lang.morphology.notes || {}, T = newTable();
    if (base.table) { base.table.forEach(r => T.put(...r)); return T.done(base.tableNote || ''); }
    const p = rivParadigm({ morphology: { dialect: 'eta' } }, base.borrowed ? { ...base, loan: true } : base, cls, gender); if (!p) return null;
    const how = rvrHow(base.form), R = w => lakSay(w, how), F = k => R(p.forms[k]), low = /^\p{Ll}/u.test(base.form), one = R(base.form), soft = lakRun(base.form, how, VGL_OPS.lak.slice(0, -1));
    if (cls === 'noun') {
      if (!low) { T.put('', 'On its own', '', one); return T.done(N.name); }
      const st = /or$/.test(base.form) ? soft.replace(/er$/, '') : soft, many = base.only === 'sg' || base.only === 'pl' ? '' : /(s|z|sh|ch)$/.test(st) ? st + 'es' : lakHard(st) + 's';
      const put = (g, r, a, b) => { T.put(g, r, 'One', a); if (b) T.put(g, r, 'Many', b); };
      put('', 'Plain', one, many); put('', 'With \u201cthe\u201d', lakN('ve', one), many && lakN('ve', many)); if (!base.only) T.put('', 'With \u201ca\u201d', 'One', lakN('pe', one));
      if (base.only || /(\u014dla|\u014dlor|\u014dka|\u014dkor)$/.test(base.form)) return T.done(N.noun);
      const f = lakFond(base.form); put('', 'Fond', f, f + 's'); put('', 'Fond, with \u201cthe\u201d', lakN('ve', f), lakN('ve', f + 's')); T.put('', 'Fond, with \u201ca\u201d', 'One', lakN('pe', f));
      return T.done(N.noun);
    }
    if (base.infl === 'pro') { T.put('', 'Doing it', '', F('Nominative') || one); T.put('', 'Done to', '', F('Accusative')); return T.done(N.pro); }
    if (cls === 'adj') {
      T.put('', 'Plain', '', one); [['Greater', 'Greater (-ir-)'], ['Greatest', 'Greatest (-il-)']].forEach(([r, k]) => T.put('', r, '', F('Comparing|' + k + '|Masculine')));
      return T.done(N.adj);
    }
    const W = ['I', 'you', 'he, she, it', 'we', 'you (plural)', 'they'], three = (a, b, c) => [a, b, c, c, c, c], row = (t, f) => W.forEach((w, i) => T.put('', t, w, f[i])), COME = three('tuif', 'tuives', 'tuive'), SIT = three('suif', 'suives', 'suive'), GROW = three('aref', 'arwes', 'arwe'), GA = three('ga', 'gas', 'ga');
    if (base.infl === 'be') { row('Now', three(F('Present|I'), F('Present|you'), F('Present|he, she, it'))); row('Past', Array(6).fill('fal')); row('To come', COME.map(x => x + ' ' + one)); return T.done(N.be); }
    const b = base.form.slice(0, -1), done = F('Forms that decline|Done|Neuter'), st = soft.replace(/e$/, ''), X = 'Other forms', hard = one;
    row('Now', three(one, R(b + 's'), R(b + '\u00fe')));
    // the person glued on when the verb comes first
    const glued = (v, c) => [v + 'en', c + 'je', v + 'er, ' + v + 'e', v + 'es', c + 'jes', c + 'ves'];
    row('Now, when it comes first', glued(/[^aeo][aeo][lr]ev$/.test(soft) ? soft.replace(/([lr])ev$/, '$1w') : st, hard));
    row('Past', GA.map(x => x + ' ' + done)); row('To come', COME.map(x => x + ' ' + one)); row('Being busy with it', SIT.map(x => x + ' vo ' + one));
    if (!base.plain) row('Having it done to one', GROW.map(x => x + ' ' + done));
    if (base.old) { row('Helping another verb', GA); row('Helping, when it comes first', ['gan', 'gaje', 'gar, ga', 'gas', 'gajes', 'gaves']); }
    T.put(X, 'Infinitive', '', one); T.put(X, 'Command', '', one); T.put(X, 'Done', '', done);
    return T.done(N.verb);
  }
  const LAK_KEYS = [...RVR_VERB].map(w => { const r = lakSay(w), p = rvrClean(VGL_OPS.lak.reduce((a, op) => VGL[op](a), rvrMark(w)).split('|')[0]); return [p.length, r.slice(0, p.length) + (r.slice(p.length).match(new RegExp(`^[^${MUD_V}]*[${MUD_V}]`)) || [''])[0]]; });
  function lakIpa(w) {
    const x = w.replace(/-/g, ''), k = LAK_KEYS.find(([, s]) => x.startsWith(s)), at = k ? k[0] : 0, n = lakNuc(x).length;
    const say = s => s.replace(/(ai|au|ie|ue|ui)/g, m => m + '\u032f').replace(/[\u0101\u0113\u012b\u014d\u016b]/g, m => MUD_S[m] + '\u02d0').replace(/([bdfgklmnprstvzjw])\1/g, '$1\u02d0').replace(/n(?=[gk])/g, '\u014b').replace(/ch/g, 't\u0283').replace(/sh/g, '\u0283').replace(/\u00fe/g, '\u03b8').replace(/hl/g, 'l\u0325').replace(/hw/g, '\u028d').replace(/g/g, '\u0261');
    return n < 2 ? say(x) : say(x.slice(0, at)) + '\u02c8' + say(x.slice(at));
  }
  // end of Lakish
  // ---------- Poolish (plh), 2,200 BC to 300 AC, from Old Poolish. The stress never moved: inside the changes "|" stands before the stressed vowel, and "'" opens a verb with a first part ----------
  const POO_V = 'aeiou\u0153\u00e6y\u0101\u0113\u012b\u014d\u016b\u01e3\u0233', POO_L = '\u0101\u0113\u012b\u014d\u016b\u01e3\u0233';
  const POO_VERB = Object.fromEntries('al|hinden al|lamen al|umen ol|umen ol|tagen ol|pagen mal|umen mal|b\u012bren mal|strannen tur|hinden tur|ho\u00f0en ron|ho\u00f0en re|v\u014dlen ner|hinden ner|swelen ner|ornen hon|umen hon|ho\u00f0en hin|t\u014dven ush|umen us|jallen us|drakken mol|lamen mol|w\u014dnen'.split(' ').map(x => [x.replace('|', ''), x.indexOf('|')]));
  const pooNuc = w => [...w.matchAll(new RegExp(`uo|ei|ui|oi|[${POO_V}]`, 'g'))].map(m => [m.index, m.index + m[0].length]);
  const pooStress = w => {
    const n = pooNuc(w), i = n.findIndex(([a, b]) => b - a === 2 || POO_L.includes(w[a])); if (i >= 0) return i; if (n.length < 3) return 0;
    const g = w.slice(n[n.length - 2][1], n[n.length - 1][0]); return g.length > 1 && !/^[ptkbdgf\u00fe][lr]$/.test(g) ? n.length - 2 : n.length - 3;
  };
  const pooMark = (w0, pre) => { const all = w0.toLowerCase(), p = pre === undefined ? all in POO_VERB : pre, w = rvrFold(all).replace(/[|']/g, ''), n = pooNuc(w), at = n[p ? 1 : pooStress(w)]; return (p ? "'" : '') + (at ? w.slice(0, at[0]) + '|' + w.slice(at[0]) : w); };
  const pooOp = f => x => {
    if (x[0] === '|' && !POO_V.includes(x[1])) x = pooMark(rvrClean(x));
    const p = x[0] === "'", i = x.replace(/'/g, '').indexOf('|'), w = x.replace(/[|']/g, ''), k = i < 0 ? 0 : pooNuc(w).findIndex(n => n[0] === i), r = f(w, Math.max(k, 0), p), at = pooNuc(r)[Math.max(k, 0)];
    return (p ? "'" : '') + (at ? r.slice(0, at[0]) + '|' + r.slice(at[0]) : r);
  };
  const pooMany = w => pooNuc(w).length > 1, POO_END = /^(pt|st|kt|xt|rt|lt|nt|nd|mp|lk|rk|nk|lp|rp|lm|rm|lf|rf|lv|rv|ls|rs|rn|rl|ln|nz|rz|lz|sk|St|rd|ld|rg|lg|rS)$/;
  const POO_OPS = {
    h_e: x => pooOp(w => w.replace(/[\u0153\u00e6]/g, 'e').replace(/\u01e3/g, '\u0113').replace(/\u0233/g, '\u012b').replace(/y/g, 'i'))(x[0] === '|' ? pooMark(rvrClean(x)) : x),
    h_er: pooOp(w => pooMany(w) ? w.replace(/or$/, 'er') : w),
    h_th: pooOp(w => w.replace(/\u00fe/g, 't').replace(/\u00f0/g, 'd').replace(/td/g, 'd').replace(/tt$/, 't')),
    h_uo: pooOp(w => w.replace(/\u014d/g, 'uo')),
    h_o: pooOp(w => w.replace(/\u0101/g, '\u014d')),
    h_weak: pooOp((w, k) => { const n = pooNuc(w)[k]; return n ? w.slice(0, n[1]) + w.slice(n[1]).replace(/[aiou]/g, 'e') : w; }),
    h_knock: pooOp(w => pooMany(w) ? w.replace(new RegExp(`([${POO_V}])([lmnr])\\2?er$`), (m, v, c) => v + { l: 'lder', m: 'mber', n: 'nder', r: 'rder' }[c]) : w),
    h_kht: pooOp(w => w.replace(/pt/g, 'xt')),
    h_open: pooOp((w, k) => { const n = pooNuc(w)[k]; return n && n[1] - n[0] === 1 && 'aeiou'.includes(w[n[0]]) && new RegExp(`^[^${POO_V}][${POO_V}]`).test(w.slice(n[1])) ? w.slice(0, n[0]) + { a: '\u0101', e: '\u0113', i: '\u0113', o: '\u014d', u: '\u014d' }[w[n[0]]] + w.slice(n[1]) : w; }),
    h_drop: pooOp((w, k) => {
      for (let t = 0; t < 3; t++) {
        const n = pooNuc(w); let hit = false;
        for (let i = k + 1; i < n.length && !hit; i++) {
          const [a, b] = n[i], c = w.slice(n[i - 1][1], a), d = i + 1 < n.length ? w.slice(b, n[i + 1][0]) : null; if (w[a] !== 'e' || b - a > 1) continue;
          if (d === null ? b === w.length && (c.length === 1 || c.length === 2 && (c[0] === c[1] || POO_END.test(c))) : c.length === 1 && d.length === 1 && 'lrnmvzsdgfSCkt'.includes(c) && 'dtnlrm'.includes(d) && !('dtgk'.includes(c) && 'lrmn'.includes(d)) && !('mn'.includes(c) && 'lr'.includes(d)) && !('dt'.includes(c) && 'dt'.includes(d))) { w = w.slice(0, a) + w.slice(b); hit = true; }
        }
        if (!hit) break;
      }
      return w.replace(/([ptkfsSCx])d/g, '$1t').replace(/g(?=t)/g, 'x');
    }),
    h_gh: pooOp(w => w.replace(/(n?)gg?/g, (m, n) => n ? m : '\u0263').replace(/\u0263[dt]/g, 'xt')),
    h_ei: pooOp(w => w.replace(/\u012b/g, 'ei').replace(/\u016b/g, 'ui')),
    h_u: pooOp(w => w.replace(/uo/g, '\u016b')),
    h_ae: pooOp(w => w.replace(/\u0101/g, '\u01e3')),
    h_oi: pooOp(w => w.replace(/ei/g, 'oi')),
    h_single: pooOp(w => w.replace(/([^aeiou])\1/g, '$1')),
    h_first: pooOp(w => w.replace(/^[vz\u0263]/, m => ({ v: 'f', z: 's' })[m] || 'x')),
    h_hard: pooOp(w => w.replace(/[bd\u0263vz]+$/, m => [...m].map(c => 'ptxfs'['bd\u0263vz'.indexOf(c)]).join(''))),
    h_n: pooOp(w => pooMany(w) ? w.replace(/en$/, 'e') : w),
    h_before: pooOp((w, k, p) => { if (!k || p) return w; const at = pooNuc(w)[k]; return w.slice(0, at[0]).replace(new RegExp(`uo|ei|ui|oi|[${POO_V}]`, 'g'), m => 'aiou'.includes(m) ? 'e' : m) + w.slice(at[0]); }),
  };
  Object.assign(VGL, POO_OPS); VGL_OPS.plh = Object.keys(POO_OPS);
  const pooRun = (w, pre, ops) => rvrClean((ops || VGL_OPS.plh).reduce((a, op) => VGL[op](a), pooMark(w, pre))), pooSay = (w, pre) => w ? lvaCap(w, pooRun(w, pre)) : '';
  const pooSteps = (w, pre) => { let a = pooMark(w, pre); const o = [rvrClean(a)]; VGL_OPS.plh.forEach(op => o.push(rvrClean(a = VGL[op](a)))); return o; };
  // the swap: “the” is sher beside -er and she beside everything else
  const pooThe = w => (/er$/.test(w) ? 'sher ' : 'she ') + w;
  function pooParadigm(lang, base, cls, gender) {
    const N = lang.morphology.notes || {}, T = newTable();
    if (base.table) { base.table.forEach(r => T.put(...r)); return T.done(base.tableNote || ''); }
    const g0 = { sher: 'm', she: 'f' }[base.gender || gender] || base.gender || gender, b0 = { ...base, gender: base.old || g0 };
    const p = rivParadigm({ morphology: { dialect: 'opo' } }, base.borrowed ? { ...b0, loan: true } : b0, cls, b0.gender); if (!p) return null;
    const pre = base.form.toLowerCase() in POO_VERB, R = w => pooSay(w, pre || undefined), F = k => p.forms[k] ? R(p.forms[k]) : '', one = R(base.form);
    if (cls === 'noun') {
      if (!/^\p{Ll}/u.test(base.form)) { T.put('', 'On its own', '', one); return T.done(N.name); }
      const many = base.only === 'sg' ? '' : F('Nominative|Many'), put = (r, f) => { if (base.only !== 'pl') T.put('', r, 'One', f(one)); if (many) T.put('', r, 'Many', f(many)); };
      put('Plain', x => x); put('With \u201cthe\u201d', pooThe); if (base.only !== 'pl') T.put('', 'With \u201ca\u201d', 'One', 'pel ' + one);
      return T.done(N.noun);
    }
    if (base.infl === 'pro') { T.put('', 'Doing it', '', F('Nominative') || one); T.put('', 'Done to', '', F('Accusative')); return T.done(N.pro); }
    if (cls === 'adj') {
      const row = (r, k) => [['he-words', 'Masculine'], ['she-words', 'Feminine']].forEach(([c, g]) => T.put('', r, c, F(k + '|' + g)));
      row('One', 'One|Nominative'); row('Many', 'Many|Nominative'); row('Greater', 'Comparing|Greater (-ir-)'); row('Greatest', 'Comparing|Greatest (-il-)'); if (F('Adverb|How')) T.put('', 'How', 'he-words', F('Adverb|How'));
      return T.done(N.adj);
    }
    const W = ['I', 'you', 'he, she, it', 'we', 'you (plural)', 'they'], three = (a, b, c) => [a, b, c, c, c, c], row = (t, f) => W.forEach((w, i) => T.put('', t, w, f[i])), GO = three('\u014dm', '\u014dmes', '\u014dmet'), X = 'Other forms';
    if (base.infl === 'be') { row('Now', three(F('Present|I'), F('Present|you'), F('Present|he, she, it'))); row('Past', [F('Past|I'), F('Past|you'), ...Array(4).fill(F('Past|I'))]); row('To come', GO.map(x => x + ' ' + one)); return T.done(N.be); }
    const st = base.form.slice(0, -2), now = three(R(st + 'e'), R(st + 'es'), R(st + 'e\u00fe')), was = R(st + 'a\u00f0en');
    row('Now', now); row('Past', [was, R(st + 'a\u00f0es'), was, was, was, was]); row('To come', GO.map(x => x + ' ' + one));
    if (!base.plain) { T.put('', 'Having it done to one', 'I', 'ter ' + now[2]); }
    T.put(X, 'Infinitive', '', one); T.put(X, 'Command', '', now[0]); T.put(X, 'Done, of a he-word', '', R(st + 'e\u00f0or')); T.put(X, 'Done, of a she-word', '', R(st + 'e\u00f0a'));
    return T.done(N.verb);
  }
  const POO_KEYS = Object.entries(POO_VERB).map(([w, i]) => { const r = pooSay(w); return [r.slice(0, i), (r.match(new RegExp(`^.{${i}}[^${POO_V}]*(?:oi|ui|[${POO_V}])`)) || [r])[0]]; });
  function pooIpa(w) {
    const x = w.replace(/-/g, ''), k = POO_KEYS.find(([, s]) => x.startsWith(s)), n = pooNuc(x);
    const say = s => s.replace(/(oi|ui)/g, m => m + '\u032f').replace(/[\u0101\u0113\u012b\u014d\u016b\u01e3]/g, m => MUD_S[m] + '\u02d0').replace(/([bdfgklmnprstvzjwx])\1/g, '$1\u02d0').replace(/ch/g, 't\u0283').replace(/sh/g, '\u0283').replace(/\u00fe/g, '\u03b8').replace(/g/g, '\u0261');
    if (n.length < 2) return say(x);
    let i = k ? 1 : n.findIndex(([a, b]) => b - a === 2 || POO_L.includes(x[a])); if (i < 0) i = n.findIndex(([a]) => 'aiou'.includes(x[a])); if (i < 0) i = 0;
    if (!i) return '\u02c8' + say(x);
    // the syllable takes one consonant, or two that can begin a word
    const from = k ? k[0].length : (() => { const a = n[i - 1][1], c = x.slice(a, n[i][0]), m = c.match(/(?:[ptkbdfx\u0263][lr]|s[tp]r?|sh|ch|[^aeiou])$/); return n[i][0] - (m ? m[0].length : 0); })();
    return say(x.slice(0, from)) + '\u02c8' + say(x.slice(from));
  }
  // end of Poolish
  // ---------- Blackwater Oldtongue: its changes from Riverland Oldtongue. Stress is always on the first syllable, so the forms carry no stress mark ----------
  // \u02bc after p, t, k, ch marks a popped consonant (an ejective)
  const BkV = '[iea\u0254ou]', BkS = 'iea\u0254ou', BkC = '(?:(?:t\u0283|d\u0292|ts|t\u026c|k\u02b7|g\u02b7|[ptkbdgf\u03b8szxhmn\u014brlwj\u0283\u0263])\u02bc?)', BkN = BkV + '\u02d0?';
  const bkR = (a, f = 'g') => new RegExp(a, f), bkSyl = w => (w.match(bkR(BkN)) || []).length;
  const bkMeet = w => { for (let i = 0; i < 3; i++) w = w.replace(bkR('(' + BkV + ')\u02d0?\\1\u02d0?'), '$1\u02d0'); return w; };
  const bkTail = (w, f) => { const m = bkR('^' + BkC + '*' + BkN, '').exec(w); return m ? m[0] + f(w.slice(m[0].length)) : w; };
  const BLK = [
    w => w.replace(/^\u014b/, 'g'),
    w => w.replace(/ai/g, 'e'),
    w => w.replace(bkR('^x(?=' + BkV + ')'), 'h'),
    w => w.replace(/s(k\u02b7|[tk])/g, '$1\u02bc').replace(/sb/g, 'p\u02bc').replace(/sg/g, 'k\u02bc'),
    w => w.replace(/k(?=[ie])/g, 't\u0283'),
    w => bkMeet(w.replace(/(?!^)h(?!l)/g, '').replace(/^h(?=m)/, '')),
    w => w.replace(bkR('(' + BkV + ')\u02d0?x+(?![x' + BkS + 'r])'), '$1\u02d0').replace(/x+(?!r)/g, 'h'),
    w => w.replace(/(?:k\u02bc?|x)r/g, 'x').replace(/gr/g, '\u0263'),
    w => w.replace(/hl/g, 't\u026c'),
    w => bkMeet(w.replace(bkR('(' + BkN + ')g(?=' + BkV + ')'), '$1')),
    w => w.replace(/\u03b8/g, 'ts'),
    w => w.replace(/f/g, 'p'),
    w => w.replace(/t(?=[ie])/g, 'ts'),
    w => bkSyl(w) < 3 ? w : w.replace(bkR('(' + BkN + ')([rlnms])' + BkV + '(?!\u02d0)(?=(ts|t\u0283|[ptkbdgszmnlrwj])\u02bc?' + BkV + ')', ''), (m, a, c, d) => c === d || c === 's' && /^(ts|r|s)$/.test(d) || c === 'm' && !/[pbnl]/.test(d) || c === 'n' && /[mlr]/.test(d) ? m : a + c),
    w => w.replace(/k\u02b7/g, 'p').replace(/g\u02b7/g, 'b'),
    w => w.replace(bkR('w(?=' + BkV + ')'), 'gw').replace(/ggw/g, 'gw'),
    w => w.replace(/j/g, 'd\u0292'),
    w => w.replace(/([x\u0263])e/g, '$1a').replace(/([x\u0263])i/g, '$1e'),
    w => w.replace(bkR('^(ts|t\u0283|t(?!\u026c)|[pk])(?!\u02bc)(.*?)([ptk])\u02bc'), '$1\u02bc$2$3'),
    w => w.replace(/\u0254/g, 'o'),
    w => bkSyl(w) > 1 ? w.replace(bkR('(' + BkC + ')o$'), '$1a') : w,
    w => w.replace(/s(?=[ie])/g, (m, i, s) => s[i - 1] === 't' ? 's' : '\u0283'),
    w => w.replace(/e\u02d0/g, 'ie').replace(/o\u02d0/g, 'uo'),
    w => w.replace(/[ei](?=[aou])/g, 'j').replace(/o(?=[ae])/g, 'w').replace(/u(?=[aei])/g, 'w').replace(/([\u0283\u0292])j/g, '$1').replace(/jj/g, 'j'),
    w => bkSyl(w) > 1 ? w.replace(bkR('(' + BkN + BkC + ')[iue]$'), '$1') : w,
    w => bkTail(w, s => s.replace(bkR('(' + BkC + ')e(?!\u02d0)'), '$1a')),
    w => w.replace(/[m\u014b]$/, 'n'),
    w => w.replace(/([mn\u014b])(t(?![s\u0283\u026c\u02bc])|[pk](?!\u02bc))/g, (m, a, c) => a + { p: 'b', t: 'd', k: 'g' }[c]),
    w => w.replace(/(t\u0283|ts|[ptkbdg])$/, (m, a, i, s) => ({ b: 'p', d: 't', g: 'k' }[a] || a) + '\u02bc'),
  ];
  const BLK_Y = [7160, 7000, 6840, 6660, 6490, 6310, 6140, 5970, 5800, 5620, 5440, 5270, 5100, 4930, 4750, 4580, 4400, 4220, 4050, 3880, 3700, 3530, 3360, 3180, 3010, 2840, 2660, 2480, 2300];
  const blkRun = (w, from = 9999, to = 0) => BLK.reduce((a, f, i) => BLK_Y[i] <= from && BLK_Y[i] > to ? f(a) : a, w);
  const bkEndV = w => bkR(BkN + '$', '').test(w);
  // a source: "a", "a+b" (joined 5,000 BC), and then :osa (doing), :rika (doer), :caus (make)
  function blkBase(s) { let [w, k] = s.split(':'); if (k === 'osa') return w.replace(/(ai|[iea\u0254ou])$/, '') + 'osa'; return w + ({ rika: 'rika', caus: 'grail\u0254s' }[k] || ''); }
  function blkBuild(s, f) { const [a, b] = s.split('+'); return b ? blkRun(blkRun(a, 9999, 5000) + f(blkBase(b), 5000), 5000) : f(blkBase(a), 0); }
  const blkForm = s => blkBuild(s, (w, to) => blkRun(w, 9999, to));
  // many and the cases are old; the: "uda" (6,450 BC) takes the place of a short last vowel; in, with: "ka" (6,000)
  const blkNoun = (s, c, o = {}) => blkBuild(s, (w, to) => {
    const V = x => /[iea\u0254ou]$/.test(x);
    if (c && c !== 'in' || !c) { if (o.pl) w += c && c !== 'in' ? 'ra' : V(w) ? 'ra' : 'ira'; } else if (o.pl) w += V(w) ? 'ra' : 'ira';
    if (c === 'live') w += V(w) ? 'ma' : 'ama'; if (c === 'of') w += V(w) && !o.pl ? 'sa' : o.pl ? '' : 'isa'; if (c === 'of' && o.pl) w = w.slice(0, -1) + 'isa'; if (c === 'to') w += V(w) ? 'ra' : 'ara';
    w = blkRun(w, 9999, 6450); if (o.the) w = bkEndV(w) && bkSyl(w) > 1 && !/\u02d0$/.test(w) ? w.slice(0, -1) + 'uda' : w + 'uda';
    w = blkRun(w, 6450, 6000); if (c === 'in') w += 'ka'; return blkRun(w, 6000, to); });
  // past -ta (6,950); long ago "tune" (4,300); kin endings (2,400); a question ending from "or" (2,950)
  const blkVerb = (s, o = {}) => blkBuild(s, (w, to) => { if (o.past) w += 'ta'; w = blkRun(w, 9999, 4300); if (o.old) w += blkRun('tune', 9999, 4300); w = blkRun(w, 4300, 2950); if (o.ask) w = w.replace(/i$/, '') + 'im';
    w = blkRun(w, 2950, 2400); if (o.kin) w += o.kin === 'm' ? 'go' : 'ge'; return blkRun(w, 2400, to); });
  function blkApply(word, rules, opts) {
    const cap = !!word[0] && /[A-Z\u00c7]/.test(word[0]), up = f => cap && f ? f[0].toUpperCase() + f.slice(1) : f, steps = [];
    if (/ /.test(word.trim())) { const rs = word.trim().split(/ +/).map(x => blkApply(x, rules, opts)), f = rs.map(x => x.form).join(' '), seen = {}; rs.forEach(x => x.steps.forEach(z => { seen[z.ri] = seen[z.ri] || z; })); return { form: f, plain: f, steps: Object.values(seen).sort((a, b) => a.ri - b.ri), flags: {}, marked: f }; }
    let w = word.toLowerCase().replace(/[-+=]/g, '');
    rules.forEach((r, ri) => { if (opts.after != null && r.date != null && r.date <= opts.after) return;
      const n = r.engine?.kind === 'blk' ? BLK[r.engine.n - 1](w) : blkOther(r, w); if (n !== w) steps.push({ id: r.id, name: r.name, before: up(w), after: up(n), ri }); w = n; });
    return { form: up(w), plain: up(w), steps, flags: {}, marked: w };
  }
  function blkOther(r, w) { if (!r.engine) return w; try { return show(KINDS[r.engine.kind](tokenize(w), r.engine, {})); } catch (x) { return w; } }
  KINDS.blk = toks => toks;
  function blkIpa(w) { w = w.replace(/-/g, ''); return (bkSyl(w.replace(/ie|uo/g, 'a')) > 1 ? '\u02c8' : '') + w.replace(/g/g, '\u0261').replace(/ie/g, 'ie\u032f').replace(/uo/g, 'uo\u032f'); }
  function blkParadigm(lang, src, cls) {
    if (!src || /\s/.test(src)) return null; src = src.replace(/[-=]|\+(?=(?:osa|rika)$)/g, ''); const slots = [], forms = {}, F = { fold: true };
    const put = (group, r, c, f, x) => { const id = [group, r, c].filter(Boolean).join('|'); slots.push(Object.assign({ id, group, row: r, col: c, label: [r, c, group].filter(Boolean).join(', ').toLowerCase() }, x)); forms[id] = f; };
    let note = '';
    if (cls === 'noun') {
      [['Plain', null], ['Object (living)', 'live'], ['Of', 'of'], ['To, for', 'to'], ['In, on, with', 'in']].forEach(([r, c]) => [['A', {}], ['The', { the: 1 }], ['Many', { pl: 1 }], ['The many', { pl: 1, the: 1 }]].forEach(([k, o]) => put('', r, k, blkNoun(src, c, o))));
      note = 'Only the living, with the sea, fire and storms, take the object form. For anything else the object is the plain form. After a number the noun stays in the form for one.';
    } else if (cls === 'verb') {
      const no = blkForm('fe');
      [['Now', {}], ['Past', { past: 1 }], ['Long ago', { old: 1 }]].forEach(([r, o]) => { const f = blkVerb(src, o); put('', r, 'Plain', f); put('', r, 'Not', no + f); if (!o.old) { put('', r, 'Question', blkVerb(src, { ...o, ask: 1 })); } });
      put('To your own kin', 'To a man', 'Now', blkVerb(src, { kin: 'm' })); put('To your own kin', 'To a woman', 'Now', blkVerb(src, { kin: 'f' }));
      if (!/:/.test(src)) { const X = 'Made from the verb'; put(X, 'The doing of it', 'Now', blkForm(src + ':osa'), F); put(X, 'The one who does it', 'Now', blkForm(src + ':rika'), F); put(X, 'Make someone do it', 'Now', blkForm(src + ':caus'), F); }
      note = 'The same for every person. \u201cWill\u201d is the doing form with \u201ccome\u201d: the forms of \u201chalmik\u2019\u201d follow it.';
    } else return null;
    return { slots, forms, frames: [], note, gendered: false, hv: true };
  }
  // end of Blackwater Oldtongue
  // ---------- Western Oldtongue: its changes from Late Proto-Oldtongue. Stress is carried as an apostrophe-like mark (\u02c8) at the start of its syllable while the changes run ----------
  const WoV = 'iea\u0254ou', WoOpen = '(?=$|[^' + WoV + '\u02c8]?[' + WoV + ']|[ptkdgf\u03b8x][rl][' + WoV + '])';
  const WOT = [
    w => w.replace(new RegExp('h(?=$|\u02c8?[^' + WoV + '\u02c8])', 'g'), 'x'),
    w => w.replace(new RegExp('(\u02c8[^' + WoV + ']*[' + WoV + '])' + WoOpen), '$1\u02d0'),
    w => w.replace(new RegExp('([' + WoV + '])\u02c8([ptkdgf\u03b8sxmn\u014brl])(?=[' + WoV + '])'), '$1$2\u02c8$2'),
    w => w.replace(/e\u02d0/g, 'ei').replace(/o\u02d0/g, 'ou').replace(/\u0254\u02d0/g, 'au'),
  ];
  const WOT_Y = [7640, 7580, 7520, 7410];
  // where the stressed syllable begins in a word of Late Proto-Oldtongue; every word not listed is stressed on the first
  const WOT_ST = {}; Object.entries({ 2: 'kurune pili\u014bgi pirihfaj poromot purumus purunut d\u0254r\u0254hi derepuh deremgorodi derewe derewo foronmik derewo\u03b8 diri diril dirixsotor dirixtu dorodren durujawo durun durunaj d\u0254r\u0254kri \u03b8\u0254r\u0254nmi falaxo folofot x\u0254l\u0254raj faraj farajli farajar farajsexele fararxih ferejago ferelforox feresx\u0254do firistorox fororul foro\u03b8rin furujunatu f\u0254r\u0254xre gara garahe garajkewe garajl\u0254s garajmoho garamu gere giri giriskerel girixnajal gorohajip\u0254 guruska gurusturuxok g\u0254r\u0254ldir xalan\u0254 xalaw\u0254 xeler\u0254msupu xilisu xolopeh xolol xulust\u0254r\u0254 x\u0254l\u0254fru x\u0254l\u0254xlo humus \u03b8urumu karajpex karajxakawa karajxirik karamhoh kara\u014bkaraj kere\u014bgera kirigrajam kirims\u0254t\u0254 kiri\u03b8na koropa korot\u0254 kurupen kuru\u03b8rir kawahek kawaj kawajdus kewertoson kewesa\u03b8 kiwih\u0254 kiwimkam kuwujulaj k\u0254w\u0254froh k\u0254w\u0254xda \u03b8urusi sapa sapajj\u0254h sapajsotoron sepeke seperajak sepeti sepexes sopoxe s\u0254p\u0254no sakag\u0254 sakaj sakajsotorol seken sukukwur sukurse sukuxa s\u0254k\u0254 s\u0254k\u0254ru seretil satajruhul sete\u014bano sotokuk sutuxla sutukwo sutur sutu\u03b8ro s\u0254t\u0254l tarajat terejek tirila tirisik tiris\u0254xi t\u0254r\u0254h\u0254 xarajl\u0254m\u0254n xirida xoroxsipi xoro\u014ba xurud\u0254 xurusaj xuruxgiri x\u0254r\u0254 x\u0254r\u0254h \u03b8arah \u03b8arahnaj \u03b8arajku \u03b8aralo \u03b8irikwu\u014b \u03b8orokwo\u03b8ro \u03b8orostar \u03b8orostarax \u03b8\u0254r\u0254me \u03b8\u0254r\u0254wixel \u03b8\u0254r\u0254\u014bi', 4: 'sotorofa keweles k\u0254w\u0254l\u0254s\u0254t sitirim sukurulku sukuwurhe sataraj satarajah satarajha satarajk\u0254n satarajmudux satarajwik sataraja\u014b sataraj\u03b8osfere satarakwek satarakwonapu sataralgirim sataralsutu sataramx\u0254h sataranru sataranust\u0254 seterehgaj seteremd\u0254r\u0254k seteremkurul seterer seterero seteresterer sitiriki sitirilo sitirir sitirispes sitirist\u0254r\u0254r sitirixo sitirixraj sotoro sotorohdorofos sotorohefu sotorokwux sotoroldiri sotorost\u0254r\u0254 suturu suturupe suturup\u0254l suturuhfaraj suturuk\u0254r suturukwo suturur\u03b8ere suturus suturu\u03b8ajxeres s\u0254t\u0254r\u0254kro s\u0254t\u0254r\u0254lak', 6: 'sakawarawtum sokoworohmix sokoworomkuwu' }).forEach(([n, w]) => w.split(' ').forEach(x => { WOT_ST[x] = +n; }));
  const WOT_LITTLE = /^(xa|ka|ta|fe|ira|ama|isa|ara)$/;
  const wotMark = w => WOT_LITTLE.test(w) ? w : w.slice(0, WOT_ST[w] || 0) + '\u02c8' + w.slice(WOT_ST[w] || 0), wotPlain = w => w.replace(/\u02c8/g, '');
  // osa, rika and garajl\u0254s grow onto the word before them c. 7,620 BC, after the first change
  const wotJoin = (a, b) => b ? (b === 'osa' ? a.replace(new RegExp('[' + WoV + ']$'), '') : a) + b : a;
  const wotSplit = s => s.toLowerCase().replace(/[-=]/g, '').trim().replace(/ (osa|rika|garajl\u0254s)(?= |$)/g, '+$1').split(/ +/).map(x => x.split('+'));
  const wotForm = s => wotSplit(s).map(([a, b]) => { let w = wotJoin(WOT[0](wotMark(a)), b); for (let i = 1; i < WOT.length; i++) w = WOT[i](w); return wotPlain(w); }).join(' ');
  function wotApply(word, rules, opts) {
    const cap = !!word[0] && word[0] !== word[0].toLowerCase(), up = f => cap && f ? f[0].toUpperCase() + f.slice(1) : f, steps = [];
    let ws = wotSplit(word).map(([a, b]) => ({ w: wotMark(a), b })), joined = false; const sh = () => up(ws.map(x => wotPlain(x.w) + (x.b ? ' ' + x.b : '')).join(' '));
    const join = () => { ws = ws.map(x => ({ w: wotJoin(x.w, x.b) })); joined = true; };
    rules.forEach((r, ri) => { if (opts.after != null && r.date != null && r.date <= opts.after) return;
      if (!joined && !(r.engine?.kind === 'wot' && r.engine.n === 1)) join();
      const was = sh(); ws.forEach(x => { x.w = r.engine?.kind === 'wot' ? WOT[r.engine.n - 1](x.w) : wotOther(r, x.w); }); if (sh() !== was) steps.push({ id: r.id, name: r.name, before: was, after: sh(), ri }); });
    if (!joined && opts.after == null) join();
    return { form: sh(), plain: sh(), steps, flags: {}, marked: ws.map(x => x.w).join(' ') };
  }
  function wotOther(r, w) { if (!r.engine) return w; try { return show(KINDS[r.engine.kind](tokenize(wotPlain(w)), r.engine, {})); } catch (x) { return w; } }
  KINDS.wot = toks => toks;
  // stress: inside a doubled consonant, otherwise on the first syllable; the few words that break this are listed with the language
  function wotIpa(w, stress) {
    w = w.replace(/-/g, ''); if (WOT_LITTLE.test(w)) return w;
    const n = (w.match(new RegExp('(ei|ou|au|[' + WoV + '])', 'g')) || []).length, m = new RegExp('^(.*?[' + WoV + ']([^' + WoV + '\u02d0]))\\2').exec(w), i = stress && stress[w] != null ? stress[w] : m ? m[1].length : 0;
    return ((n > 1 ? w.slice(0, i) + '\u02c8' + w.slice(i) : w)).replace(/g/g, '\u0261').replace(/ei/g, 'ei\u032f').replace(/([ao])u/g, '$1u\u032f');
  }
  function wotParadigm(lang, src, cls) {
    if (!src) return null; const slots = [], forms = {}, F = { fold: true }, base = wotForm(src);
    const put = (group, r, c, f, x) => { const id = [group, r, c].filter(Boolean).join('|'); slots.push(Object.assign({ id, group, row: r, col: c, label: [r, c, group].filter(Boolean).join(', ').toLowerCase() }, x)); forms[id] = f; };
    let note = '';
    if (cls === 'noun') {
      [['Plain', ''], ['Object', ' ama'], ['Of', ' isa'], ['To, for', ' ara'], ['In, on, with', ' ka']].forEach(([r, c]) => { put('', r, 'One', base + c); put('', r, 'Many', base + ' ira' + c); });
      note = 'The endings are still little words of their own. The form for many is also said of one great person, to honour them.';
    } else if (cls === 'verb') {
      const s = base.split(' '), last = s.pop(), pre = s.length ? s.join(' ') + ' ' : '';
      [['Now', '', ''], ['Past', '', ' ta'], ['Will', 'xa ', '']].forEach(([r, a, z]) => { put('', r, 'Plain', pre + a + last + z); put('', r, 'Not', pre + 'fe ' + a + last + z); });
      if (!/[ +](osa|rika|garajl\u0254s)$/.test(src)) { const X = 'Made from the verb'; [['The doing of it', 'osa'], ['The one who does it', 'rika'], ['Make someone do it', 'garajl\u0254s']].forEach(([r, k]) => { if (src !== k) put(X, r, 'Now', wotForm(src + ' ' + k), F); }); }
      note = 'The same for every person.';
    } else return null;
    return { slots, forms, frames: [], note, gendered: false, hv: true };
  }
  // end of Western Oldtongue
  // ---------- Honeywinian Oldtongue: its changes from Western Oldtongue as it stood c. 7,500 BC (after Western's first three sound changes). \u02c8 = start of the stressed syllable ----------
  const HnS = 'iea\u0254ouy', HnV = '[' + HnS + ']', HnN = HnV + '\u02d0?', HnK = '[^' + HnS + '\u02d0\u02c8]';
  const hnR = (a, f = 'g') => new RegExp(a, f), hnSyl = w => (w.match(hnR(HnN)) || []).length;
  // consonants may stand between vowels with the stress mark in between: P = vowel + optional mark before, N = vowel after
  const hnMid = (w, map) => w.replace(hnR('(' + HnN + '\u02c8?)([' + Object.keys(map).join('') + '])(?=' + HnV + ')'), (m, a, c) => a + map[c]);
  const hnMeet = w => { for (let i = 0; i < 3; i++) w = w.replace(hnR('(' + HnV + ')\u02d0?(\u02c8?)\\1\u02d0?'), '$2$1\u02d0'); return w; };
  // the part of a word after its stressed vowel
  const hnTail = (w, f) => { const m = hnR('^(.*\u02c8' + HnK + '*' + HnN + ')(.*)$', '').exec(w); return m ? m[1] + f(m[2]) : w; };
  const HON = [];
  const HON_Y = [], hon = (y, f) => { HON.push(f); HON_Y.push(y); };
  hon(7350, w => hnMeet(w.replace(/h/g, '')));
  hon(7170, w => w.replace(/^(\u02c8?)\u014b/, '$1'));
  hon(6990, w => hnMid(w, { b: 'v', d: '\u00f0', g: '\u0263' }));
  hon(6810, w => w.replace(/^s[iea\u0254ou](?=[tk][iea\u0254ou]w?\u02c8?[rlw])/, 's').replace(/^s[iea\u0254ou](?=k[iea\u0254ou]w)/, 's'));
  hon(6630, w => w.replace(/kw/g, 'k'));
  hon(6450, w => w.replace(/w(?=[iea\u0254ou\u02c8j])/g, 'v').replace(/([yu])w$/, '$1'));
  hon(6270, w => w.replace(/^s(?=[tk])/, 'es'));
  hon(6090, w => hnMeet(w.replace(hnR('(' + HnN + '\u02c8?)\u0263(?=' + HnV + ')'), '$1')));
  hon(5900, w => w.replace(/l\u02c8l/g, '\u02c8\u028e').replace(/n\u02c8n/g, '\u02c8\u0272'));
  hon(5720, w => w.replace(/u/g, 'y'));
  hon(5540, w => w.replace(/o/g, 'u'));
  hon(5360, w => w.replace(/\u0254/g, 'o'));
  hon(5180, w => w.replace(/\u014b(?![kg])/g, '\u0272'));
  hon(5000, w => hnMid(w, { p: 'b', t: 'd', k: 'g' }));
  hon(4820, w => w.replace(/([ptksxfm\u03b8])\u02c8\1/g, '\u02c8$1'));
  hon(4640, w => hnMid(w, { f: 'v', s: 'z', '\u03b8': '\u00f0' }));
  hon(4460, w => w.replace(/aj/g, 'ej'));
  hon(4280, w => hnTail(w, t => hnR('^(' + HnK + '*' + HnN + HnK + '*)' + HnV, '').test(t) ? t.replace(hnR('^([bdgv\u00f0zmnlrj\u0272])[ieyu](?=[ptkbdgv\u00f0zsmnlrj\u0272]' + HnV + ')', ''), (m, a, i, s) => { const n = s[m.length]; return n === a || (/[jr\u0272]/.test(a) && /[jr\u0272l]/.test(n)) || /[bdg]/.test(a) && /[bdgv\u00f0zmnptk]/.test(n) || /[vz\u00f0]/.test(a) && !/[rl]/.test(n) ? m : a; }).replace(/^lj/, '\u028e') : t));
  hon(4100, w => w.replace(/n(\u02c8?)r/g, 'n$1dr').replace(/m(\u02c8?)([rl])/g, 'm$1b$2').replace(/l(\u02c8?)r(?!r)/g, 'l$1dr'));
  hon(3920, w => hnSyl(w) > 1 ? w.replace(hnR('(' + HnN + '(?:' + HnK + '|' + HnK + HnK + '))[iey]$'), (m, a) => /\u02c8[^ieaouy]*[iey]$/.test(m) ? m : a) : w);
  hon(3740, w => w.replace(/i?e\u02d0i?/g, 'i\u02d0'));
  hon(3560, w => w.replace(/(^|[^rj\u02c8])(\u02c8?)a\u02d0/g, '$1$2e\u02d0'));
  hon(3370, w => w.replace(/l(?=\u02c8?[ptkbdgvf\u00f0\u03b8szxmn])/g, 'r'));
  hon(3190, w => w.replace(/x(?=\u02c8?[iej])/g, '\u00e7'));
  hon(3010, w => /r\u02c8?r/.test(w) ? w.replace(/r(\u02c8?)r/g, 'R$1R').replace(/([iea\u0254ouy\u02d0]\u02c8?)r/g, '$1l').replace(/R/g, 'r') : w);
  hon(2830, w => w.replace(/([bdg])$/, (m, a) => ({ b: 'p', d: 't', g: 'k' }[a])).replace(/v$/, 'f').replace(/z$/, 's').replace(/\u00f0$/, '\u03b8'));
  hon(2650, w => w.replace(/xx/g, 'x').replace(hnR('(' + HnN + ')x(?=\u02c8?[ptkbdgfvszmnlr\u03b8\u00f0\u0272])'), '$1j').replace(/ij/g, 'i\u02d0'));
  hon(2470, w => w.replace(/o\u02d0/g, 'ue'));
  hon(2290, w => { const p = w.indexOf('\u02c8'); return p < 0 ? w.replace(/y/g, 'i') : w.slice(0, p).replace(/y(?!\u02d0)/g, 'i') + hnTail(w.slice(p), t => t.replace(/y(?!\u02d0)/g, 'i')); });
  hon(2110, w => w.replace(/([ptkbdgfv\u03b8\u00f0szx\u00e7mn])([rlmn])$/, '$1$2e'));
  // from a word of Western Oldtongue as described at 7,350 BC back to 7,500 BC: its wide vowels are long e, o, \u0254 again, and the stress is marked
  const HON_ST = {"doxxilil":0,"hɔxxolo":0,"kawaːhek":2,"kawaj":2,"kawajdus":2,"kawajrika":2,"kewertoson":2,"keweisaθ":2,"kiwiːhɔ":2,"kiwimkam":2,"kuwuːjulaj":2,"kɔwaufrox":2,"kɔwɔxda":2,"rikkewel":0,"rikkowoŋ":0,"sukuwurhe":4,"ɔrrika":0,"helxolorrika":0,"kawaːjosa":2,"kawajgarajlɔs":2,"kawajdusosa":2,"kawajdusrika":2,"kawajdusgarajlɔs":2,"kɔwaufroxosa":2,"kɔwaufroxrika":2,"kɔwaufroxgarajlɔs":2,"siːjegerrika":0,"wiːlɔrrika":0}; // words of Western whose stress breaks its rule: where the stressed syllable begins
  const honBack1 = w => { if (WOT_LITTLE.test(w)) return w; const m = hnR('^(.*?' + HnV + '([^' + HnS + '\u02d0]))\\2', '').exec(w), i = HON_ST[w] != null ? HON_ST[w] : m ? m[1].length : 0;
    return (w.slice(0, i) + '\u02c8' + w.slice(i)).replace(/ei/g, 'e\u02d0').replace(/ou/g, 'o\u02d0').replace(/au/g, '\u0254\u02d0'); };
  const honFrom = w => honBack1(w.toLowerCase().replace(/[-=]/g, ''));
  const honRun = (w, from = 9999, to = 0) => HON.reduce((a, f, i) => HON_Y[i] <= from && HON_Y[i] > to ? f(a) : a, w);
  const honForm = s => { const [a, b] = s.split('+'); return b ? honRun(honRun(honFrom(a), 9999, 4000) + honRun(honFrom(b), 9999, 4000).replace(/\u02c8/g, ''), 4000) : honRun(honFrom(a)); };
  const hnEnd = w => /[iea\u0254ouy]\u02d0?$/.test(w);
  // case and number endings join 6,950 BC; without "the" only many, of and in are left after 3,250
  const honNoun = (s, c, pl) => { const parts = s.split('+'); let w = honRun(honFrom(parts[0]), 9999, 6950);
    const add = e => { w += hnEnd(w) ? e.slice(1) : e; };
    if (parts[1]) { w = honRun(w, 6950, 4000) + honRun(honFrom(parts[1]), 9999, 4000).replace(/\u02c8/g, ''); if (pl) add('ira'); if (c === 'of') add('iza'); if (c === 'in') w += 'ga'; return honRun(w, 4000); }
    if (pl) add('ira'); if (c === 'of') add('isa'); if (c === 'in') w += 'ka'; return honRun(w, 6950); };
  const honPast = s => honRun(honRun(honFrom(s), 9999, 6700) + 'ta', 6700);
  // "the": from "that", worn down to da, with the case endings of its noun
  const HON_THE = { '': 'da', ob: 'dam', of: 'das', in: 'dak', pl: 'dar', plob: 'dram', plof: 'dras', plin: 'drak' };
  function honApply(word, rules, opts) {
    const cap = !!word[0] && word[0] !== word[0].toLowerCase(), up = f => { f = f.replace(/\u02c8/g, ''); return cap && f ? f[0].toUpperCase() + f.slice(1) : f; }, steps = [];
    let ws = word.trim().split(/ +/).map(honFrom); const sh = () => up(ws.join(' '));
    rules.forEach((r, ri) => { if (opts.after != null && r.date != null && r.date <= opts.after) return;
      const was = sh(); ws = ws.map(w => r.engine?.kind === 'hon' ? HON[r.engine.n - 1](w) : honOther(r, w)); if (sh() !== was) steps.push({ id: r.id, name: r.name, before: was, after: sh(), ri }); });
    return { form: sh(), plain: sh(), steps, flags: {}, marked: ws.join(' ') };
  }
  function honOther(r, w) { if (!r.engine) return w; try { return show(KINDS[r.engine.kind](tokenize(w.replace(/\u02c8/g, '')), r.engine, {})); } catch (x) { return w; } }
  KINDS.hon = toks => toks;
  // stress: on the vowel after rr, otherwise on the long vowel, otherwise on the first; words that break this are listed with the language (as the place of the stressed vowel)
  const HON_LITTLE = /^(d|da|dam|das|dak|dar|dram|dras|drak|kha|xa|fe|fin)$/;
  const honStress = w => { let m = /rr(?=[ieaouy])/.exec(w); if (m) return m.index + 2; m = /[ieaouy]\u02d0/.exec(w); if (m) return m.index; m = /ue/.exec(w); if (m) return m.index; return w.search(/[ieaouy]/); };
  function honIpa(w, stress) {
    w = w.replace(/[-\u2019]/g, ''); const n = (w.replace(/ue/g, 'e').match(/[ieaouy]/g) || []).length;
    if (n > 1 && !HON_LITTLE.test(w)) { const v = stress && stress[w] != null ? stress[w] : honStress(w), on = /(rr|[ptkbdgfv\u03b8\u00f0sxz\u00e7][rl]|[^ieaouy\u02d0])?$/.exec(w.slice(0, v)), i = /[ieaouy]/.test(w.slice(0, v)) ? on.index : 0; w = w.slice(0, i) + '\u02c8' + w.slice(i); }
    return w.replace(/rr|r/g, m => m === 'rr' ? 'r' : '\u027e').replace(/ue/g, 'we').replace(/g/g, '\u0261');
  }
  const hnDerive = (w, b) => { const l = w.split(' '); let x = l.pop(); if (b === 'osa' && hnR('\u02c8[^\u02c8' + HnS + ']*' + HnV + HnK + '$', '').test(honBack1(x))) x = x.replace(hnR('(' + HnV + ')(' + HnK + ')$', ''), (m, a, c) => ({ e: 'ei', o: 'ou', '\u0254': 'au' }[a] || a + '\u02d0') + c);
    l.push(b === 'osa' ? x.replace(hnR(HnV + '$', ''), '') + 'osa' : x + { rika: 'rika', caus: 'garajl\u0254s' }[b]); return l.join(' '); };
  const honMany = (f, s) => { const l = s.split(' '), x = l.pop(); return [...l.map(honForm), f(x)].join(' '); };
  const honThe = (k, f) => { const t = HON_THE[k]; return t === 'da' && /^\u02c8?[ieaouy]/.test(f) ? 'd\u2019' + f : t + ' ' + f; };
  function honParadigm(lang, src, cls) {
    if (!src) return null; src = src.replace(/[-=]/g, ''); const slots = [], forms = {}, F = { fold: true };
    const put = (group, r, c, f, x) => { f = f.replace(/\u02c8/g, ''); const id = [group, r, c].filter(Boolean).join('|'); slots.push(Object.assign({ id, group, row: r, col: c, label: [r, c, group].filter(Boolean).join(', ').toLowerCase() }, x)); forms[id] = f; };
    let note = ''; const N = (c, pl) => honMany(x => honNoun(x, c, pl), src);
    if (cls === 'noun') {
      [['Plain', ''], ['Of, to', 'of'], ['In, on, with', 'in']].forEach(([r, c]) => { put('', r, 'One', N(c)); put('', r, 'Many', N(c, 1)); });
      [['Plain', ''], ['Object', 'ob'], ['Of, to', 'of'], ['In, on, with', 'in']].forEach(([r, c]) => { put('With \u201cthe\u201d', r, 'One', honThe(c, N(''))); put('With \u201cthe\u201d', r, 'Many', honThe('pl' + c, N('', 1))); });
      note = '\u201cThe\u201d carries the endings. Without it the noun does so itself, and has no form for the object. \u201cA\u201d is f\u012bn, and does not change.';
    } else if (cls === 'verb') {
      const now = honMany(honForm, src), past = honMany(honPast, src), have = 'ge\u02d0\u00f0u', not = 'fe ';
      [['Now', now], ['Past', past], ['Has done', have + ' \u2026 ' + past], ['Will', 'xa ' + now]].forEach(([r, f]) => { put('', r, 'Plain', f); put('', r, 'Not', not + f); });
      put('', 'Is done (passive)', 'Plain', 'kurru\u02d0do ' + past);
      if (!/(osa|rika|garajl\u0254s)$/.test(src)) { const X = 'Made from the verb'; [['The doing of it', 'osa'], ['The one who does it', 'rika'], ['Make someone do it', 'caus']].forEach(([r, k]) => put(X, r, 'Now', honMany(honForm, hnDerive(src, k)), F)); }
      note = 'The same for every person. The verb stands second in the sentence, and the past form goes to the end after \u201chave\u201d.';
    } else return null;
    return { slots, forms, frames: [], note, gendered: false, hv: true };
  }
  // end of Honeywinian Oldtongue
  // ---------- Mandric Oldtongue: its changes from Western Oldtongue, 7,350 BC. ˈ = start of the stressed syllable ----------
  const MnS = 'ieaɔouyøɛə', MnV = '[' + MnS + ']', MnN = MnV + 'ː?', MnK = '[^' + MnS + 'ːˈ]';
  const mnR = (a, f = 'g') => new RegExp(a, f), mnSyl = w => (w.replace(/oi|ei|au|ou/g, 'a').match(mnR(MnN)) || []).length;
  const mnMid = (w, map, after) => w.replace(mnR('(' + MnN + 'ˈ?)([' + Object.keys(map).join('') + '])(?=' + (after || MnV) + ')'), (m, a, c) => a + map[c]);
  const mnMeet = w => { for (let i = 0; i < 3; i++) w = w.replace(mnR('(' + MnV + ')ː?(ˈ?)\\1ː?'), '$2$1ː'); return w.replace(/əː/g, 'ə'); };
  // the part of a word after its stressed vowel (or stressed glide)
  const mnTail = (w, f) => { const m = mnR('^(.*ˈ' + MnK + '*(?:oi|ei|au|ou|' + MnN + '))(.*)$', '').exec(w); return m ? m[1] + f(m[2]) : w; };
  const MAN = [], MAN_Y = [], man = (y, f) => { MAN.push(f); MAN_Y.push(y); };
  man(7170, w => w.replace(/ei/g, 'oi'));
  man(6990, w => mnMeet(w.replace(/(.)h/g, (m, a) => a === 'ˈ' ? m : a).replace(/(.)ˈh/g, '$1ˈ')));
  man(6800, w => w.replace(/^(ˈ?)ŋ/, '$1n'));
  man(6620, w => w.replace(/(k?)(ˈ?)k(?=[iea])/g, (m, a, s) => (a ? 't' : '') + s + 'tʃ').replace(/(g?)(ˈ?)g(?=[iea])/g, (m, a, s) => (a ? 'd' : '') + s + 'dʒ'));
  man(6440, w => mnMeet(mnMid(w, { b: 'v', d: 'ð', g: 'ɣ' }).replace(/dʒ/g, 'J').replace(/ðʒ/g, 'dʒ').replace(/J/g, 'dʒ').replace(mnR('(' + MnN + 'ˈ?)ɣ(?=' + MnV + ')'), '$1')));
  man(6250, w => w.replace(/([ptkdgfθx])[ieaɔou]rˈr/g, 'ˈ$1r'));
  man(6060, w => w.replace(/w(?=[ieaɔouˈjr])/g, 'v').replace(/([ou])w$/, '$1'));
  man(5870, w => mnMid(w, { p: 'b', t: 'd', k: 'g' }, '[rl]?' + MnV).replace(/dʃ/g, 'tʃ'));
  man(5690, w => w.replace(/([ptkdgfθsxmnŋrl])(ˈ?)\1/g, '$2$1'));
  man(5500, w => w.replace(/auː?/g, 'oː'));
  man(5310, w => w.replace(/aː/g, 'ɔː'));
  man(5120, w => w.replace(/u(?!$)/g, (m, i, s) => /[o]/.test(s[i - 1] || '') ? m : 'y').replace(/([^o])u$/, '$1y'));
  man(4930, w => mnTail(w, t => t.replace(/(^|[^ieaɔouyː])[ieaɔoy]$/, '$1ə')));
  man(4750, w => w.replace(/ou/g, 'øː'));
  man(4560, w => mnMid(w, { f: 'v', s: 'z', 'θ': 'ð' }));
  man(4370, w => mnTail(w, t => t.replace(/[ieɔoy](?!ː|$)/g, 'ə').replace(/a(?![ːj]|$)/g, 'ə').replace(/əə+/g, 'ə')));
  man(4180, w => mnTail(w, t => t.replace(mnR('^(' + MnK + '{1,2})ə(?=' + MnK + '(?:ʒ|ʃ)?(?:' + MnV + '))', ''), (m, a, i, s) => { const n = s[m.length]; return n === a || !(/^[rlmnv]$/.test(a) || (/^[bdgkpszxfðθ]$/.test(a) && /[rlmn]/.test(n))) ? m : a; })));
  man(3990, w => w.replace(/n(ˈ?)r/g, 'n$1dr').replace(/m(ˈ?)([rl])/g, 'm$1b$2').replace(/l(ˈ?)r/g, 'l$1dr').replace(/s(ˈ?)r/g, 's$1tr').replace(/z(ˈ?)r/g, 'z$1dr'));
  man(3810, w => { w = w.replace(/aj/g, 'ɛ'); return w.replace(mnR('ˈ(' + MnK + '*)ɛ', ''), 'ˈ$1ɛː'); });
  man(3620, w => mnSyl(w) > 1 ? w.replace(mnR('((?:oi|ei|' + MnN + ')(?:t?ʃ|d?ʒ|' + MnK + '))ə$'), '$1') : w);
  man(3430, w => w.replace(/iː/g, 'ei'));
  man(3240, w => w.replace(/a(?=(?:n|m|ŋ)ˈ?[ptkbdgfvsztʃθðx])/g, 'au'));
  man(3060, w => mnMeet(w.replace(mnR('(' + MnV + 'ː?ˈ?)ð(?=' + MnV + ')'), '$1')));
  man(2870, w => w.replace(/ɔː?l(?=ˈ?[ptkbdgfvszxθðmn])/g, 'oː').replace(/al(?=ˈ?[ptkbdgfvszxθðmn])/g, 'au').replace(/ol(?=ˈ?[ptkbdgfvszxθðmn])/g, 'oː').replace(/yl(?=ˈ?[ptkbdgfvszxθðmn])/g, 'yː').replace(/([eɛ])l(?=ˈ?[ptkbdgfvszxθðmn])/g, 'øː'));
  man(2680, w => w.replace(/b$/, 'p').replace(/d$/, 't').replace(/g$/, 'k').replace(/v$/, 'f').replace(/z$/, 's').replace(/ð$/, 'θ').replace(/dʒ$/, 'tʃ'));
  man(2490, w => w.replace(/([ieaɔoyøɛ])ː?s(?=ˈ?[ptkfxθm])/g, '$1ː'));
  man(2300, w => w.replace(/kv/g, 'k').replace(/x(ˈ?)v/g, '$1x'));
  man(2110, w => w.replace(/(oi|ei|ɛː?|yː|øː|oː|ɔː)(?=ə)/g, (m, a) => a + (/[ieɛ]/.test(a[a.length - 1]) || a[0] === 'ɛ' ? 'j' : 'v')));
  man(1930, w => w.replace(/əŋ(?=$|[tdsfθ])/g, 'ən'));
  const MAN_ST = Object.assign({}, HON_ST, { iːkerrika: 0 });
  const manMark = w => { if (WOT_LITTLE.test(w)) return w; const m = mnR('^(.*?[ieaɔou]([^ieaɔouː]))\\2', '').exec(w), i = MAN_ST[w] != null ? MAN_ST[w] : m ? m[1].length : 0; return w.slice(0, i) + 'ˈ' + w.slice(i); };
  const manFrom = w => manMark(w.toLowerCase().replace(/[-=]/g, ''));
  const manRun = (w, from = 9999, to = 0) => MAN.reduce((a, f, i) => MAN_Y[i] <= from && MAN_Y[i] > to ? f(a) : a, w);
  const manForm = s => { const [a, b] = s.split('+'); return b ? manRun(manRun(manFrom(a), 9999, 4000) + manRun(manFrom(b), 9999, 4000).replace(/ˈ/g, ''), 4000) : manRun(manFrom(a)); };
  const mnV0 = w => /[ieaɔouyøɛə]ː?$/.test(w);
  const manAdd = (w, e) => w + (mnV0(w) && /^[iea]/.test(e) ? e.slice(1) : e);
  // many (-ira) and the place ending (-ka) join 7,000 BC; the past (-ta) 6,780
  const manNoun = (s, c, pl) => { const [a, b] = s.split('+'); let w = manRun(manFrom(a), 9999, 7000);
    if (b) { w = manRun(w, 7000, 4000) + manRun(manFrom(b), 9999, 4000).replace(/ˈ/g, ''); if (pl) w = manAdd(w, 'ər'); if (c === 'in') w += 'tʃə'; return manRun(w, 4000); }
    if (pl) w = manAdd(w, 'ira'); if (c === 'in') w += 'ka'; return manRun(w, 7000); };
  const manPast = s => manRun(manRun(manFrom(s), 9999, 6780) + 'ta', 6780);
  // rank: "the" is der before a High noun and before many, de before one Low noun
  const manThe = (f, high, pl) => high || pl ? 'der ' + f : /^ˈ?[ieaɔouyøɛə]/.test(f) ? 'd’' + f : 'de ' + f;
  function manApply(word, rules, opts) {
    const cap = !!word[0] && word[0] !== word[0].toLowerCase(), up = f => { f = f.replace(/ˈ/g, ''); return cap && f ? f[0].toUpperCase() + f.slice(1) : f; }, steps = [];
    let ws = word.trim().split(/ +/).map(manFrom); const sh = () => up(ws.join(' '));
    rules.forEach((r, ri) => { if (opts.after != null && r.date != null && r.date <= opts.after) return;
      const was = sh(); ws = ws.map(w => r.engine?.kind === 'man' ? MAN[r.engine.n - 1](w) : honOther(r, w)); if (sh() !== was) steps.push({ id: r.id, name: r.name, before: was, after: sh(), ri }); });
    return { form: sh(), plain: sh(), steps, flags: {}, marked: ws.join(' ') };
  }
  KINDS.man = toks => toks;
  // stress: on the long vowel or glide, otherwise on the first vowel; words that break this are listed with the language (as the place of the stressed vowel)
  const MAN_LITTLE = /^(d|de|der|jəs|dʒəs|xem|fe|poil)$/;
  const manStress = w => { const i = w.search(/[ieaɔouyøɛə]ː|oi|ei|au/); return i < 0 ? w.search(/[ieaɔouyøɛə]/) : i; };
  function manIpa(w, stress) {
    if (/[^-]-[^-]/.test(w)) return w.split('-').map(x => manIpa(x, stress)).join('');
    w = w.replace(/[-’]/g, ''); const n = (w.replace(/oi|ei|au/g, 'a').match(/[ieaɔouyøɛə]/g) || []).length;
    if (n > 1 && !MAN_LITTLE.test(w)) { const v = stress && stress[w] != null ? stress[w] : manStress(w), b = w.slice(0, v), on = /(tʃ|dʒ|[ptkbdgfvθðsxz][rl]|[^ieaɔouyøɛəː])?$/.exec(b), i = /[ieaɔouyøɛə]/.test(b) ? on.index : 0; w = w.slice(0, i) + 'ˈ' + w.slice(i); }
    return w.replace(/(oi|ei|au)/g, '$1\u032f').replace(/g/g, '\u0261');
  }
  const manMany = (f, s) => { const l = s.split(' '), x = l.pop(); return [...l.map(manForm), f(x)].join(' '); };
  function manParadigm(lang, src, cls, gender) {
    if (!src) return null; src = src.replace(/[-=]/g, ''); const slots = [], forms = {}, F = { fold: true }, high = gender === 'hi';
    const put = (group, r, c, f, x) => { f = f.replace(/ˈ/g, ''); const id = [group, r, c].filter(Boolean).join('|'); slots.push(Object.assign({ id, group, row: r, col: c, label: [r, c, group].filter(Boolean).join(', ').toLowerCase() }, x)); forms[id] = f; };
    let note = ''; const N = (c, pl) => manMany(x => manNoun(x, c, pl), src);
    if (cls === 'noun') {
      [['Plain', ''], ['In, on, with', 'in']].forEach(([r, c]) => { put('', r, 'One', N(c)); put('', r, 'Many', N(c, 1)); });
      [['Plain', ''], ['In, on, with', 'in']].forEach(([r, c]) => { put('With “the”', r, 'One', manThe(N(c), high)); put('With “the”', r, 'Many', manThe(N(c, 1), high, 1)); });
      note = high ? 'A High noun: “the” is der, and a describing word before it takes the ending of many.' : 'A Low noun: “the” is de for one and der for many.';
    } else if (cls === 'adj') {
      const lo = manMany(manForm, src), hi = N('', 1);
      [['Plain', ''], ['More', 'dʒirei-'], ['Most', 'hɔːgən-']].forEach(([r, k]) => { put('', r, 'Before a Low noun', k + lo); put('', r, 'Before a High noun, or many', k + hi); });
      note = '“High” before it makes “more”, and “king” makes “most”.';
    } else if (cls === 'verb') {
      const now = manMany(manForm, src), past = manMany(manPast, src), have = 'dʒɔːθ ', will = 'yxə ', not = 'fe ';
      [['Now', now, not + now], ['Past', past, not + past], ['Has done', have + past, not + have + past], ['Will', will + now, will + not + now], ['Please do', now + ' poil', not + now + ' poil']].forEach(([r, a, b]) => { put('', r, 'Plain', a); put('', r, 'Not', b); });
      if (!/(osa|rika|garajlɔs)$/.test(src)) { const X = 'Made from the verb'; [['The doing of it', 'osa'], ['The one who does it', 'rika'], ['Make someone do it', 'caus']].forEach(([r, k]) => put(X, r, 'Now', manMany(manForm, hnDerive(src, k)), F)); }
      note = 'The same for every person.';
    } else return null;
    return { slots, forms, frames: [], note, gendered: false, hv: true };
  }
  // end of Mandric Oldtongue
  // ---------- Westerlandic Oldtongue: its changes from Western Oldtongue, 7,350 BC. ˈ = start of the stressed syllable ----------
  const WsS = 'ieaɔouyøɛ', WsV = '[' + WsS + ']', WsK = '[^' + WsS + 'ːˈ]';
  const wsR = (a, f = 'g') => new RegExp(a, f), WsNuc = '(?:ai|aj(?!' + WsV + ')|ei|au|ou|uo|' + WsV + 'ː?)';
  const wsSyl = w => (w.match(wsR(WsNuc)) || []).length;
  // [before the stressed vowel, the stressed vowel or glide, after it]
  const wsCut = w => { const m = wsR('^(.*ˈ' + WsK + '*)(' + WsNuc + ')(.*)$', '').exec(w); return m ? m.slice(1) : [w, '', '']; };
  const wsWeak = t => t.replace(/ei|ou|au|[eoɔ]ː?/g, m => ({ e: 'i', o: 'u', ɔ: 'u' })[m] || m);
  const WES = [], WES_Y = [], wes = (y, f) => { WES.push(f); WES_Y.push(y); };
  wes(7170, w => { const [a, b, c] = wsCut(w); return wsWeak(a) + b + wsWeak(c); });
  wes(6990, w => w.replace(wsR('^s' + WsV + '([tpk])(?=' + WsV + WsK + '*ˈ)', ''), 's$1'));
  wes(6800, w => { const [a, b, c] = wsCut(w), g = t => t.replace(wsR('aj(?!' + WsV + ')'), 'eː'); return g(a) + b + g(c); });
  wes(6620, w => w.replace(/t(ˈ?)t/g, 's$1t'));
  wes(6430, w => w.replace(/^(ˈ?)ŋ/, '$1n'));
  wes(6250, w => w.replace(wsR('([' + WsS + 'ːj]ˈ?)([pt])(?=[' + WsS + 'jw]|$)'), (m, a, c) => a + { p: 'f', t: 's' }[c]));
  wes(6060, w => w.replace(wsR('^(ˈ?)x(?=' + WsV + ')', ''), '$1h'));
  wes(5870, w => w.replace(wsR('^(ˈ?)([ptk])(?=' + WsV + ')', ''), '$1$2ʰ'));
  wes(5680, w => w.replace(/^(ˈ?)g/, '$1k').replace(/d/g, 't'));
  wes(5500, w => w.replace(/θ/g, 'd'));
  wes(5310, w => w.replace(/pʰ/, 'f').replace(/tʰ/, 'θ').replace(/kʰ/, 'x'));
  wes(5120, w => w.replace(wsR('(ei|au|ou|aj|' + WsV + ')ː?[nmŋ](?=ˈ?[sf])'), (m, a) => a.length > 1 ? a : a + 'ː'));
  wes(4930, w => w.replace(/ei/g, 'ai').replace(wsR('aj(?!' + WsV + ')'), 'ai'));
  wes(4740, w => w.replace(/ou/g, 'uo'));
  wes(4560, w => w.replace(wsR('([' + WsS + 'ːj])h(?=' + WsV + ')'), '$1').replace(/uː?u/g, 'uː').replace(/aaː?/g, 'aː').replace(/auː/g, 'au').replace(/iːi/g, 'iː').replace(wsR('(' + WsV + ')ː\\1'), '$1ː').replace(wsR('(au|ai|uo)[iu](?=' + WsK + '|$)'), '$1'));
  wes(4370, w => w.replace(/w/g, 'v'));
  wes(4180, w => { const [a, b, c] = wsCut(w); return a + b + c.replace(wsR('(' + WsV + ')x(?=$|[^vs' + WsS + '])'), '$1ː'); });
  wes(3990, w => { const [a, b, c] = wsCut(w); return a + b + c.replace(wsR('^(ŋ|[rlmnsfxvgk])[iu](?=([rlmnsfxtkgvd])' + WsV + ')', ''), (m, x, y) => y === x || (/[gk]/.test(x) && !/[rlvn]/.test(y)) || (/[sfxv]/.test(x) && !/[rlmnt]/.test(y)) || (x === 'ŋ' && !/[kgx]/.test(y)) ? m : x); });
  wes(3800, w => wsSyl(w) > 1 ? w.replace(wsR('(' + WsNuc + WsK + ')[iua]$', ''), (m, a) => /j$/.test(a) ? m : a) : w);
  wes(3620, w => w.replace(/ɔ/g, 'o'));
  wes(3430, w => w.replace(/uː/g, 'ou'));
  wes(3240, w => w.replace(/iː/g, 'ei'));
  wes(3050, w => w.replace(wsR('([ai]ː?|ei|ou|ai|uo|' + WsV + 'ː?)j(' + WsV + ')ː?'), (m, a, b) => /^(ei|ou|ai|uo)$/.test(a) ? a + (b === 'a' ? 'a' : '') : a[0] + 'ː'));
  wes(2870, w => /r.*[iua]r$/.test(w) && !/(ai|au|[^ʰ]ei|ou)r$/.test(w) ? w.replace(/r$/, 'l') : w);
  wes(2680, w => w.replace(wsR('ŋ(ˈ?)g(?=' + WsV + ')'), '$1ŋ'));
  wes(2490, w => w.replace(/g$/, 'k').replace(/v$/, 'f').replace(/d$/, 't'));
  wes(2300, w => w.replace(/x(ˈ?)s/g, 'k$1s'));
  wes(2100, w => wsSyl(w) > 1 ? w.replace(wsR('([^' + WsS + 'ː])u$', ''), '$1o').replace(wsR('([^' + WsS + 'ː])i$', ''), '$1e') : w);
  const WES_ST = Object.assign({}, HON_ST, { iːkerrika: 0 });
  const wesMark = w => { if (WOT_LITTLE.test(w)) return w; const m = wsR('^(.*?[ieaɔou]([^ieaɔouː]))\\2', '').exec(w), i = WES_ST[w] != null ? WES_ST[w] : m ? m[1].length : 0; return w.slice(0, i) + 'ˈ' + w.slice(i); };
  const wesFrom = w => wesMark(w.toLowerCase().replace(/[-=]/g, ''));
  const wesRun = (w, from = 9999, to = 0) => WES.reduce((a, f, i) => WES_Y[i] <= from && WES_Y[i] > to ? f(a) : a, w);
  const wesForm = s => { const [a, b] = s.split('+'); return b ? wesRun(wesRun(wesFrom(a), 9999, 4000) + wesRun(wesFrom(b), 9999, 4000).replace(/ˈ/g, ''), 4000) : wesRun(wesFrom(a)); };
  const wsAdd = (w, e) => /^[iea]/.test(e) ? (/[^ː][iu]$/.test(w) && !/(ei|au|ou)$/.test(w) ? w.slice(0, -1) + e : /([ieaɔou]ː?)$/.test(w) && !/(ei|au|ou)$/.test(w) ? w + e.slice(1) : w + e) : w + e;
  // object, of, with and many join 6,700 BC (after the third change), the past 6,150 (after the sixth); to, at and inside grow onto the finished noun later
  const WES_END = { obj: 'ama', of: 'isa', by: 'ka' };
  const wesNoun = (s, c, pl) => { const [a, b] = s.split('+');
    if (c === 'at') return wesNoun(s, '', pl) + 'tur'; if (c === 'ins') return wesNoun(s, '', pl) + 'toŋ';
    if (c === 'to') { const o = wesNoun(s, 'obj', pl).replace(/m$/, ''); return /ː$/.test(o) ? o + 'rail' : o.replace(/a$/, '') + 'ail'; }
    const end = w => { if (pl) w = /ː$/.test(w) ? w.slice(0, -1) + 'ira' : wsAdd(w, 'ira'); return c ? wsAdd(w, WES_END[c]) : w; };
    if (b) return wesRun(wesRun(wesFrom(a), 9999, 4000) + wesRun(end(wesRun(wesFrom(b), 9999, 6700)), 6700, 4000).replace(/ˈ/g, ''), 4000);
    return wesRun(end(wesRun(wesFrom(a), 9999, 6700)), 6700); };
  const wesPast = s => wesRun(wesRun(wesFrom(s), 9999, 6150) + 'ta', 6150);
  function wesApply(word, rules, opts) {
    const cap = !!word[0] && word[0] !== word[0].toLowerCase(), up = f => { f = f.replace(/ˈ/g, ''); return cap && f ? f[0].toUpperCase() + f.slice(1) : f; }, steps = [];
    let ws = word.trim().split(/ +/).map(wesFrom); const sh = () => up(ws.join(' '));
    rules.forEach((r, ri) => { if (opts.after != null && r.date != null && r.date <= opts.after) return;
      const was = sh(); ws = ws.map(w => r.engine?.kind === 'wes' ? WES[r.engine.n - 1](w) : honOther(r, w)); if (sh() !== was) steps.push({ id: r.id, name: r.name, before: was, after: sh(), ri }); });
    return { form: sh(), plain: sh(), steps, flags: {}, marked: ws.join(' ') };
  }
  KINDS.wes = toks => toks;
  // stress: on the first long vowel or glide, otherwise on the first vowel; words that break this are listed with the language (as the place of the stressed vowel)
  const wesStress = w => { const i = w.search(/[ieaɔou]ː|[aeo]i|[ao]u|uo/); return i < 0 ? w.search(/[ieaɔou]/) : i; };
  function wesIpa(w, stress) {
    if (/[^-]-[^-]/.test(w)) return w.split('-').map(x => wesIpa(x, stress)).join('');
    w = w.replace(/[-’]/g, ''); const n = (w.replace(/[aeo]i|[ao]u|uo/g, 'a').match(/[ieaɔou]/g) || []).length;
    if (n > 1) { const v = stress && stress[w] != null ? stress[w] : wesStress(w), b = w.slice(0, v), on = /([ptkbdgfvθsx][rl]|[^ieaɔouː])?$/.exec(b), i = /[ieaɔou]/.test(b) ? on.index : 0; w = w.slice(0, i) + 'ˈ' + w.slice(i); }
    return w.replace(/([aeo]i|[ao]u)(?!ː)/g, '$1\u032f').replace(/uo(?!ː)/g, 'u\u032fo').replace(/g/g, '\u0261');
  }
  const wesMany = (f, s) => { const l = s.split(' '), x = l.pop(); return [...l.map(wesForm), f(x)].join(' '); };
  const wesSwear = f => f + (/([ieaɔou]ː?)$/.test(f) ? 'va' : 'uva');
  const WES_CASE = [['Doer', ''], ['Object', 'obj'], ['Of', 'of'], ['To', 'to'], ['With, by', 'by'], ['In, on, at', 'at'], ['Inside', 'ins']];
  function wesParadigm(lang, src, cls) {
    if (!src) return null; src = src.replace(/[-=]/g, ''); const slots = [], forms = {}, F = { fold: true };
    const put = (group, r, c, f, x) => { f = f.replace(/ˈ/g, ''); const id = [group, r, c].filter(Boolean).join('|'); slots.push(Object.assign({ id, group, row: r, col: c, label: [r, c, group].filter(Boolean).join(', ').toLowerCase() }, x)); forms[id] = f; };
    let note = ''; const N = (c, pl) => wesMany(x => wesNoun(x, c, pl), src);
    if (cls === 'noun' || cls === 'adj') {
      WES_CASE.forEach(([r, c]) => { put('', r, 'One', N(c)); put('', r, 'Many', N(c, 1)); });
      if (cls === 'adj') { [['More', 'hauŋ-'], ['Most', 'turrun-']].forEach(([g, k]) => WES_CASE.forEach(([r, c]) => { put(g, r, 'One', k + N(c), F); put(g, r, 'Many', k + N(c, 1), F); })); note = 'It wears the same ending as its noun. “Heavy” before it makes “more”, and “gold” makes “most”.'; }
      else note = 'The form for many is also said of one great person, to honour them.';
    } else if (cls === 'verb') {
      const now = wesMany(wesForm, src), past = wesMany(wesPast, src);
      [['Now', now], ['Past', past], ['Has done (“paid”)', now + ' staŋ'], ['Will (“owes”)', now + ' starm'], ['May, let it', now + 'rai'], ['Having done', now + 'seit'], ['Swears to', wesSwear(now)], ['Is done to (“earns”)', now + ' reil']].forEach(([r, a]) => { put('', r, 'Plain', a); put('', r, 'Not', 'fi ' + a); });
      if (!/(osa|rika|garajlɔs)$/.test(src)) { const X = 'Made from the verb'; [['The doing of it', 'osa'], ['The one who does it', 'rika'], ['Make someone do it', 'caus']].forEach(([r, k]) => put(X, r, 'Now', wesMany(wesForm, hnDerive(src, k)), F)); }
      note = 'The same for every person.';
    } else return null;
    return { slots, forms, frames: [], note, gendered: false, hv: true };
  }
  // end of Westerlandic Oldtongue
  // cluster guard: a vowel loss is cancelled if it leaves a consonant cluster the language cannot say
  const SONR = c => /[jw]/.test(c) ? 4 : /[rl]/.test(c) ? 3 : /[mn\u014b]/.test(c) ? 2 : /[v\u00f0z\u0263]/.test(c) ? 1 : 0;
  const STOPS = new Set(['p','t','k','b','d','g']);
  const ONSETS = new Set(['sk','sp','st','sb','sl','sm','sn','sv','sj','hr','hl','hn','fr','fl','fj','fn','kr','kl','gr','gl','pr','pl','br','bl','tr','dr','\u03b8r','\u03b8l','xr','\u0283l','sr','gn','kn','vr','\u00f0r','str','skr','spr','skj','sbr']);
  function finalOk(run) {
    if (run.length <= 1) return true;
    if (run.length === 2) { const [a, b] = run; return SONR(a) >= SONR(b) || (a === 's' && 'ptk'.includes(b)) || (STOPS.has(a) && b === 's') || a === b; }
    if (run.length === 3) return SONR(run[0]) >= 2 && finalOk(run.slice(1));
    return false;
  }
  function medialOk(run) {
    if (run.length <= 2) return true;
    for (let k = 0; k <= Math.min(2, run.length - 1); k++) {
      const coda = run.slice(0, k), onset = run.slice(k).join('');
      if ((onset.length === 1 || ONSETS.has(onset)) && finalOk(coda) && !(coda.length === 2 && coda[0] === coda[1]) && run.length <= 3) return true;
    }
    return false;
  }
  function badRuns(toks) {
    const out = []; let run = [];
    const flush = (final) => { if (run.length && !(final ? finalOk(run) : medialOk(run))) out.push(run.join('') + (final ? '#' : '')); run = []; };
    let seenV = false;
    toks.forEach((t, i) => {
      if (isB(t)) { if (t.b === '-') { if (seenV) flush(true); run = []; seenV = false; } return; }
      if (isV(t)) { if (seenV) flush(false); else run = []; seenV = true; } else run.push(t.c);
    });
    if (seenV) flush(true);
    return out;
  }
  function guardLoss(prev, next, allow) {
    const okRun = x => allow.includes(x.replace('#', '')) && x.endsWith('#');
    const badR = t => badRuns(t).filter(x => !okRun(x));
    const before = badR(prev);
    const isNew = t => badR(t).some(x => !before.includes(x));
    if (!isNew(next)) return next;
    // which tokens of prev were deleted (the rule only deletes)
    const keep = []; let j = 0;
    for (let i = 0; i < prev.length; i++) { if (j < next.length && show([prev[i]]) === show([next[j]])) { keep.push(i); j++; } }
    if (j !== next.length) return prev;
    const removed = prev.map((_, i) => i).filter(i => !keep.includes(i));
    let kept = new Set(keep);
    const build = () => prev.filter((_, i) => kept.has(i));
    for (const i of removed) {
      const cur = build(); if (!isNew(cur)) break;
      const bad = badR(cur).filter(x => !before.includes(x)).length;
      kept.add(i); const tryT = build();
      if (badR(tryT).filter(x => !before.includes(x)).length >= bad) kept.delete(i);
    }
    return build();
  }
  // ---------- running ----------
  function apply(word, rules, opts = {}) {
    if (rules.some(r => r.engine && r.engine.kind === 'dot')) return dotApply(word, rules, opts);
    if (rules.some(r => r.engine && r.engine.kind === 'lhz')) return lhzApply(word, rules, opts);
    if (rules.some(r => r.engine && r.engine.kind === 'rho')) return rhoApply(word, rules, opts);
    if (rules.some(r => r.engine && r.engine.kind === 'mee')) return meeApply(word, rules, opts);
    if (rules.some(r => r.engine && r.engine.kind === 'yun')) return yunApply(word, rules, opts);
    if (rules.some(r => r.engine && r.engine.kind === 'lva')) return lvaApply(word, rules, opts);
    if (rules.some(r => r.engine && r.engine.kind === 'esa')) return esaApply(word, rules, opts);
    if (rules.some(r => r.engine && r.engine.kind === 'pnt')) return pntApply(word, rules, opts);
    if (rules.some(r => r.engine && r.engine.kind === 'vgl')) return vglApply(word, rules, opts);
    if (rules.some(r => r.engine && r.engine.kind === 'oan')) return oanApply(word, rules, opts);
    if (rules.some(r => r.engine && r.engine.kind === 'wot')) return wotApply(word, rules, opts);
    if (rules.some(r => r.engine && r.engine.kind === 'hon')) return honApply(word, rules, opts);
    if (rules.some(r => r.engine && r.engine.kind === 'man')) return manApply(word, rules, opts);
    if (rules.some(r => r.engine && r.engine.kind === 'wes')) return wesApply(word, rules, opts);
    // an open compound (words written apart): each word goes through the changes on its own
    if (/ /.test(word.trim())) {
      const ws = word.trim().split(/ +/), rs = ws.map(w => apply(w, rules, opts));
      const cur = ws.map(w => show(tokenize(w, opts))), steps = [];
      rules.forEach((r, ri) => { const before = cur.join(' '); let ch = false;
        rs.forEach((x, i) => { const st = x.steps.find(s => s.ri === ri); if (st) { cur[i] = st.after; ch = true; } });
        if (ch) steps.push({ id: r.id, name: r.name, before, after: cur.join(' '), ri }); });
      return { form: rs.map(x => x.form).join(' '), plain: rs.map(x => x.plain).join(' '), steps, flags: {} };
    }
    if (rules.some(r => r.engine && r.engine.kind === 'dor')) return dorApply(word, rules, opts);
    if (rules.some(r => r.engine && r.engine.kind === 'val')) return valApply(word, rules, opts);
    if (rules.some(r => r.engine && r.engine.kind === 'mtn')) return mtnApply(word, rules, opts);
    if (rules.some(r => r.engine && r.engine.kind === 'ltr')) return ltrApply(word, rules, opts);
    if (rules.some(r => r.engine && r.engine.kind === 'blk')) return blkApply(word, rules, opts);
    if (rules.some(r => r.engine && r.engine.kind === 'lpo')) return lpoApply(word, rules, opts);
    if (rules.some(r => r.engine && r.engine.kind === 'sto')) return stoApply(word, rules, opts);
    let toks = tokenize(word, opts);
    const flags = opts.pos ? { pos: opts.pos } : {};
    const steps = [];
    let started = !opts.startAt;
    for (let ri = 0; ri < rules.length; ri++) { const r = rules[ri];
      if (!started) { if (r.id === opts.startAt) started = true; else continue; }
      // a word that enters at a given year only goes through the changes completed after it
      if (opts.after != null && r.date != null && r.date <= opts.after) continue;
      if (!r.engine || opts.stopAfterAll) continue;
      const before = show(toks);
      const prevToks = toks;
      toks = KINDS[r.engine.kind](toks, r.engine, flags);
      if (r.engine.guard) toks = guardLoss(prevToks, toks, r.engine.allowFinal || []);
      const after = show(toks);
      if (after !== before) steps.push({ id: r.id, name: r.name, before, after, ri });
    }
    return { form: show(toks), plain: show(toks, false), steps, flags };
  }
  // orthography: x at the end of a word is written kh (Proto-Eldwykish, Proto-Wykish)
  function spell(form, lang) {
    // a few words keep a traditional spelling (Old Pykish rukh, tukh)
    if (lang && lang.fixedSpellings && lang.fixedSpellings[form]) return lang.fixedSpellings[form];
    if (lang && lang.spelling === 'kh-final') return form.replace(/x(?=$|[-+=])/g, 'kh');
    return form;
  }

  // ---------- writing: IPA and romanisation of a sentence ----------
  const PUNCT = /^([^\p{L}]*)(.*?)([^\p{L}\u0304\u0325\u030a]*)$/u;
  function ipaWord(w, sys, suffix, stress) {
    w = w.normalize('NFC').toLowerCase();
    if (/^(pe|pw|pyk|oe|ow|ods|fs|sal|ork|okk|har|tyd)$/.test(sys)) w = w.replace(/\u01d6/g, '\u0233').replace(/\u00fc/g, 'y').replace(/\u022b/g, '\u00f8\u0304').replace(/\u00f6/g, '\u00f8').replace(/\u01e3/g, '\u00e6\u0304');
    if (sys === 'gm') return gmIpa(w);
    if (sys === 'hv') return hvIpa(w, stress && stress[w] === 'f');
    if (sys === 'ast' || sys === 'yun') return astIpa(w, stress && stress[w] === 'f');
    if (sys === 'ogh') return oghIpa(w);
    if (sys === 'dor') return dorIpa(w, stress);
    if (sys === 'val') return valIpa(w);
    if (sys === 'mtn') return mtnIpa(w);
    if (sys === 'ltr') return ltrIpa(w);
    if (sys === 'wot') return wotIpa(w, stress);
    if (sys === 'hon') return honIpa(w, stress);
    if (sys === 'man') return manIpa(w, stress);
    if (sys === 'wes') return wesIpa(w, stress);
    if (sys === 'blk') return blkIpa(w);
    if (sys === 'lpo') return lpoIpa(w);
    if (sys === 'sto') return stoIpa(w);
    if (sys === 'rvr') return rvrIpa(w);
    if (sys === 'mdd') return mudIpa(w);
    if (sys === 'aql') return aqIpa(w);
    if (sys === 'grn') return grnIpa(w);
    if (sys === 'lak') return lakIpa(w);
    if (sys === 'plh') return pooIpa(w);
    if (/^(oan|hil|coa|vel|eva|egu|rgu|eta|opo)$/.test(sys)) return oanIpa(w, sys);
    if (sys === 'dot') return dotIpa(w, stress);
    if (sys === 'lva') return lvaIpa(w);
    if (sys === 'esa' || sys === 'pnt') return pntIpa(w, sys === 'esa');
    if (sys === 'mee') return meeIpa(w, stress && stress[w] === 'f');
    if (sys === 'ppl') return pplIpa(w);
    if (sys === 'lhz') return lhzIpa(w, stress);
    if (sys === 'rho') return rhoIpa(w);
    if (sys === 'pot' || sys === 'epot') {
      // stress on the first full vowel, never on \u0259; the little words are never stressed (in Early Proto-Oldtongue only ka)
      if (sys === 'pot' ? /^(xa|ka|ta|ira|ama|isa|ara)$/.test(w) : w === 'ka') return w;
      w = w.replace(/kh/g, 'x').replace(/-/g, '');
      // Late Proto-Oldtongue: after the vowel echo, stress stays where it was, which the language's word list records
      if (stress && stress[w] != null) return w.slice(0, stress[w]) + '\u02c8' + w.slice(stress[w]);
      let i = w.search(/[aeiou\u0254]/); if (i < 0) return w;
      if (i > 0 && !/[aeiou\u0254\u0259]/.test(w[i - 1])) i--;
      return w.slice(0, i) + '\u02c8' + w.slice(i);
    }
    if (sys === 'riv') {
      // the little words xa (future), ka (with, in, at), and in Eastern Oldtongue ta (past) and ira (plural, with its case endings) are never stressed
      const little = /^(xa|ka|ta|ira(-(ma|sa|ra))?)$/.test(w);
      w = w.replace(/kh/g, 'x').replace(/-/g, '').replace(/ai/g, 'ai\u032f');
      return little ? w : '\u02c8' + w;
    }
    if (sys === 'po') {
      let stressAfterPrefix = /^ha-/.test(w);
      w = w.replace(/kh/g, 'x').replace(/-/g, '');
      return stressAfterPrefix ? 'ha\u02c8' + w.slice(2) : '\u02c8' + w;
    }
    w = w.replace(/-/g, '');
    if (sys !== 'pn' && sys !== 'oe') w = w.replace(/kh/g, 'x');
    w = w.replace(/\u0101/g, 'a\u02d0').replace(/\u0113/g, 'e\u02d0').replace(/\u012b/g, 'i\u02d0').replace(/\u014d/g, 'o\u02d0').replace(/\u016b/g, 'u\u02d0').replace(/\u0233/g, 'y\u02d0').replace(/\u0304/g, '\u02d0');
    w = w.replace(/au/g, 'au\u032f').replace(/ei/g, 'ei\u032f').replace(/\u00f8y/g, '\u00f8y\u032f');
    w = w.replace(/([bcdfghjklmnprstvwxz\u00f0\u03b8])\1/g, '$1\u02d0');
    if (sys === 'pe' || sys === 'pw' || sys === 'sal') w = w.normalize('NFD').replace(/([aeiouy\u00f8\u02d0\u032f\u0303])g(?=[aeiouy\u00f8])/g, '$1\u0263').normalize('NFC');
    if (sys === 'ork' || sys === 'okk') {
      w = w.normalize('NFD').replace(/([aeiouy\u00f8\u00e6\u02d0\u032f])g(?=[aeiouy\u00f8\u00e6])/g, '$1\u0263').normalize('NFC');
      // short e is [\u0259]; in Proto-Orkish a short e in the stressed first syllable is still [e]
      const fv = sys === 'ork' && !suffix ? w.search(/[aeiouy\u00f8\u00e6]/) : -1;
      w = w.replace(/e(?!\u02d0|i\u032f)/g, (m, i) => i === fv ? 'e' : '\u0259');
      // uvular r after a, o, u, before a consonant and at the end of a word (rr after e, i, y, \u00f8 stays [r\u02d0])
      const V = 'aeiouy\u00f8\u00e6\u0259';
      w = [...w].map((ch, i, a) => {
        if (ch !== 'r') return ch;
        let p = a[i - 1]; if (p === '\u02d0' || p === 'r') p = a[i - 2] === 'r' ? a[i - 3] : a[i - 2];
        if (p === '\u032f') p = 'u';
        let n = a[i + 1];
        if ('aou'.includes(p || '-') || (a[i - 1] === '\u032f')) return '\u0281';
        if (n === '\u02d0') n = a[i + 2];
        if (n === undefined || !V.includes(n)) return '\u0281';
        return 'r';
      }).join('');
    }
    if (sys === 'tyd') {
      w = w.normalize('NFD').replace(/([aeiouy\u00f8\u00e6\u0251\u025b\u02d0\u032f])g(?=[aeiouy\u00f8\u00e6\u0251\u025b])/g, '$1\u0263').normalize('NFC');
      const fv = !suffix ? w.search(/[aeiouy\u00f8\u00e6\u0251\u025b]/) : -1;
      w = w.replace(/e(?!\u02d0|i\u032f)/g, (m, i) => i === fv ? 'e' : '\u0259').replace(/\u025b/g, 'e').replace(/\u026b/g, '\u026b');
      const V = 'aeiouy\u00f8\u00e6\u0259\u0251';
      w = [...w].map((ch, i, a) => {
        if (ch !== 'r') return ch;
        let p = a[i - 1]; if (p === '\u02d0' || p === 'r') p = a[i - 2] === 'r' ? a[i - 3] : a[i - 2];
        if (p === '\u032f') p = 'u';
        let n = a[i + 1];
        if ('aou\u0251'.includes(p || '-') || (a[i - 1] === '\u032f')) return '\u0281';
        if (n === '\u02d0') n = a[i + 2];
        if (n === undefined || !V.includes(n)) return '\u0281';
        return 'r';
      }).join('');
    }
    if (sys === 'har') {
      // short e is [\u0259] except in the stressed first syllable; ou is a diphthong
      const fv = !suffix ? w.search(/[aeiouy\u00f8\u00e6]/) : -1;
      w = w.replace(/e(?!\u02d0|i\u032f)/g, (m, i) => i === fv ? 'e' : '\u0259').replace(/ou/g, 'ou\u032f');
    }
    if (sys === 'sal') { w = w.replace(/ie/g, 'i\u032fe').replace(/uo/g, 'u\u032fo').replace(/y\u00f8/g, 'y\u032f\u00f8'); }
    if (sys === 'pn') { w = w.replace(/a(?!\u02d0?r)/g, '\u00e6').replace(/e(?!\u02d0)/g, '\u025b').replace(/o/g, '\u0254'); }
    // Old Shorian: h before p, t, k, c is pre-aspiration [ʰ]; au, ou, eu, ai and ie, uo are diphthongs; e, o are open [ɛ], [ɔ]; stress on the first syllable
    if (sys === 'sho') w = w.replace(/h(?=[ptkc])/g, '\u02b0').replace(/([aoe])u/g, '$1u\u032f').replace(/ai/g, 'ai\u032f').replace(/ie/g, 'i\u032fe').replace(/uo/g, 'u\u032fo').replace(/e/g, '\u025b').replace(/o/g, '\u0254');
    // Early Old Rillish: as Proto-Norteric, with the diphthongs ei, ai, ou, au
    if (sys === 'eor') { w = w.replace(/ai/g, 'ai\u032f').replace(/ou/g, 'ou\u032f').replace(/a(?!\u02d0?r|[iu]\u032f)/g, '\u00e6').replace(/e(?!\u02d0|i\u032f)/g, '\u025b').replace(/o(?!u\u032f)/g, '\u0254'); }
    // Old Barrowish: ə is [ə]; ia, ua are falling diphthongs [iə̯ uə̯]; h before p, t, k is preaspiration
    if (sys === 'obw') { w = w.replace(/ia/g, 'iə̯').replace(/ua/g, 'uə̯').replace(/h(?=[ptk])/g, 'ʰ').replace(/a(?!ː?r)/g, 'æ').replace(/e(?!ː)/g, 'ɛ').replace(/o/g, 'ɔ'); if (/^də[^aeiouæɛɔə]/.test(w)) return 'dəˈ' + w.slice(2); }
    // Old Rillish: stress on the second-to-last syllable, not counting \u0259 (which is always unstressed); ai, ou are diphthongs
    if (sys === 'ril') {
      w = w.replace(/([^aeiou\u025b\u0254\u0259\u02d0\u032f])\u02d0/g, '$1$1');
      w = w.replace(/ai(?!\u032f)/g, 'ai\u032f').replace(/ou(?!\u032f)/g, 'ou\u032f').replace(/e(?!\u02d0|i\u032f)/g, '\u025b').replace(/o(?!\u02d0|u\u032f)/g, '\u0254');
      const nuc = /[a\u025b\u0254eiou](?:\u02d0|[iu]\u032f)?|\u0259/g; const ns = []; let m;
      while ((m = nuc.exec(w))) ns.push(m.index);
      const full = ns.filter(i => w[i] !== '\u0259');
      if (!full.length) return w;
      const at = full.length >= 2 ? full[full.length - 2] : full[0];
      let b = at; while (b > 0 && !/[a\u025b\u0254eiou\u0259\u02d0\u032f]/.test(w[b - 1])) b--;
      // keep one consonant before the stressed vowel in the same syllable (two for s + stop, stop + r/l), unless the word starts there
      if (b > 0) { const cl = w.slice(b, at); let keep = 1; if (/^(s[ptkbdgm]|[ptkbdgfvθðx][rl])$/.test(cl.slice(-2))) keep = 2; b = Math.max(b, at - keep); if (/[\u0325\u02d0]/.test(w[b])) b--; }
      return w.slice(0, b) + '\u02c8' + w.slice(b);
    }
    // Central Norteric: as Proto-Norteric; slender consonants keep their \u02b2; a word can only start with h\u0259 when it is the unstressed future prefix (h\u0259tun [h\u0259\u02c8tun])
    // East Coastal Norteric: as Central Norteric; \u0159 is the raised trill [r\u031d]
    // Old Winterish: as Central Norteric (ei, oi are [\u025bi], [\u0254i]; y, \u0233 are [y], [y\u02d0])
    if (sys === 'owi') sys = 'cn';
    // East Inland Norteric: as Central Norteric; ia, ua are [iə], [uə]
    if (sys === 'eil') { w = w.replace(/ia/g, 'iə').replace(/ua/g, 'uə'); sys = 'cn'; }
    if (sys === 'wil') sys = 'cn';
    if (sys === 'ewo') sys = 'cn';
    // Crannogish: ei, ou are diphthongs; e, o are open [ɛ], [ɔ] elsewhere; stress on the first syllable
    if (sys === 'crn') w = w.replace(/ei/g, 'e\u026a').replace(/ou/g, 'o\u028a').replace(/e(?!\u026a)/g, '\u025b').replace(/o(?!\u028a)/g, '\u0254');
    if (sys === 'gia') { w = w.replace(/ia/g, 'iə').replace(/ua/g, 'uə'); sys = 'cn'; }
    if (sys === 'inl') sys = 'cn';
    // North-East Coastal Norteric: as East Coastal; \u0137, \u0123 are the palatal stops [c], [\u025f]
    // Old Dreadish: as North-East Coastal Norteric (ç, ɲ, ʎ, ʒ and the nasal vowels are already IPA)
    if (sys === 'drd') sys = 'nec';
    // Old Bitish: plain a e o (no long vowels); au, eu, ou (from l) are diphthongs; the future hə- is unstressed
    if (sys === 'bit') { w = w.replace(/([aeo])u(?![aeiou\u0259])/g, '$1u\u032f'); if (/^h\u0259./.test(w)) return 'h\u0259\u02c8' + w.slice(2); return '\u02c8' + w; }
    if (sys === 'nec') { w = w.replace(/\u0137/g, 'c').replace(/\u0123/g, '\u025f'); sys = 'ecn'; }
    if (sys === 'ecn') { w = w.replace(/\u0159/g, 'r\u031d'); sys = 'cn'; }
    if (sys === 'cn') { w = w.replace(/a(?!\u02d0?r)/g, '\u00e6').replace(/e(?!\u02d0)/g, '\u025b').replace(/o/g, '\u0254'); if (/^h\u0259./.test(w)) return 'h\u0259\u02c8' + w.slice(2); }
    if (sys === 'ow') { w = w.replace(/ch/g, 't\u0283').replace(/sh/g, '\u0283').replace(/\u00f2/g, '\u0254').replace(/([aeiouy\u00f8\u00e6\u0254])([iu])(?![aeiouy\u00f8\u00e6\u0254\u032f])/g, '$1$2\u032f'); }
    return '\u02c8' + w;
  }

  // Gerna Mohr: romanisation to IPA. Stress on the first syllable (or the accented vowel), secondary stress on every other syllable after it;
  // unstressed a, i, u are [\u0259 \u026a \u028a]; a proclitic before a hyphen (ni-Bur\u00e1n) is unstressed
  function gmIpa(w) {
    // a prefix is marked off with = (sha=gukwamanji): the stress falls on the root after it
    let pfx = ''; const eq = w.lastIndexOf('='); if (eq >= 0) { pfx = w.slice(0, eq).replace(/=/g, ''); w = w.slice(eq + 1); }
    const parts = w.split('-'); const head = parts.pop(); const pro = parts;
    const C = [['hhl','l\u0325\u02d0'],['hhr','\u027e\u0325\u02d0'],['hhw','w\u0325\u02d0'],['hhy','j\u030a\u02d0'],['ssh','\u0283\u02d0'],['cch','t\u0283\u02d0'],['nng','\u014b\u02d0'],['nny','\u0272\u02d0'],['hl','l\u0325'],['hr','\u027e\u0325'],['hw','w\u0325'],['hy','j\u030a'],['ng','\u014b'],['ny','\u0272'],['nw','\u014bw'],['sh','\u0283'],['ch','t\u0283'],['j','d\u0292'],['r','\u027e'],['y','j'],["'",'\u0294'],['g','\u0261']];
    const VV = { a: ['\u0251','\u0259'], e: ['\u025b','\u025b'], i: ['i','\u026a'], o: ['\u0254','\u0254'], u: ['u','\u028a'], ei: ['e','e'], ou: ['o','o'] };
    const toks = []; const s = head.normalize('NFD');
    for (let i = 0; i < s.length;) {
      if (s[i] === '\u0301') { const t = toks[toks.length - 1]; if (t && t.v) t.acc = true; i++; continue; }
      const two = s.slice(i, i + 2);
      if (two === 'ei' || two === 'ou') { toks.push({ v: two }); i += 2; continue; }
      if ('aeiou'.includes(s[i])) { toks.push({ v: s[i] }); i++; continue; }
      const m = C.find(([a]) => s.startsWith(a, i));
      if (m) { toks.push({ c: m[1] }); i += m[0].length; continue; }
      const nx = s[i + 1];
      if (nx === s[i] && !'aeiou'.includes(s[i])) { toks.push({ c: s[i] + '\u02d0' }); i += 2; continue; }
      toks.push({ c: s[i] }); i++;
    }
    const vi = toks.map((t, i) => t.v ? i : -1).filter(i => i >= 0);
    let main = vi.findIndex(i => toks[i].acc); if (main < 0) main = 0;
    const out = toks.map(t => t.c || '');
    vi.forEach((ti, n) => { const d = Math.abs(n - main); const str = d % 2 === 0; out[ti] = VV[toks[ti].v][str ? 0 : 1]; });
    if (vi.length) {
      let at = vi[main];
      if (at > 0 && toks[at - 1].c) { at--; if (at > 0 && toks[at - 1].c && /^[wj]$/.test(toks[at].c) && !/^[wj]/.test(toks[at - 1].c)) at--; }
      if (vi.length > 1 || pro.length) out[at] = '\u02c8' + out[at];
    }
    const pre = (pfx ? gmIpa(pfx).replace('\u02c8', '').replace(/\u0251/g, '\u0259').replace(/(\u028a?)u/g, (m, a) => a ? m : '\u028a').replace(/(\u026a?)i/g, (m, a) => a ? m : '\u026a') : '') + pro.map(p => gmIpa(p).replace('\u02c8', '')).join('');
    if (pre && !/\u02c8/.test(out.join(''))) return pre + '\u02c8' + out.join('');
    return pre + out.join('');
  }
  // ---------- High Valyrian: pronunciation and paradigms ----------
  // The learned pronunciation of 300 AC: j is [d\u0292] ([\u0292] beside another consonant), v is [v]. Stress falls on the last syllable but one,
  // or on the one before it when that is heavy and the last but one is light; commands (listed in the language's stress table, or fin) take it on the last.
  const HV_V = 'a\u0101e\u0113i\u012bo\u014du\u016by\u0233', HV_LONG = { '\u0101': 'a', '\u0113': 'e', '\u012b': 'i', '\u014d': 'o', '\u016b': 'u', '\u0233': 'y' };
  function hvIpa(w, fin) {
    if (w.includes('-')) return w.split('-').filter(Boolean).map(p => hvIpa(p, fin)).join('');
    const C = [['gh','\u0263'],['kh','x'],['rh','r\u0325'],['sh','\u0283'],['th','\u03b8'],['vh','v'],['\u00f1','\u0272'],['j','d\u0292'],['g','\u0261']];
    const t = []; let i = 0; w = w.replace(/'/g, '');
    const isV = c => c !== undefined && c !== '' && HV_V.includes(c), ipaV = c => HV_LONG[c] ? HV_LONG[c] + '\u02d0' : c;
    while (i < w.length) {
      if (isV(w[i])) {
        let g = '';
        if ((w[i] === 'i' || w[i] === 'u') && isV(w[i + 1]) && /[a\u0101e\u0113o\u014d]/.test(w[i + 1])) { g = w[i] + '\u032f'; i++; }
        const long = !!HV_LONG[w[i]];
        if (/[a\u0101]/.test(w[i]) && /[eo]/.test(w[i + 1] || '')) { t.push({ v: g + ipaV(w[i]) + w[i + 1] + '\u032f', heavy: true }); i += 2; continue; }
        t.push({ v: g + ipaV(w[i]), heavy: long }); i++; continue;
      }
      if (w.startsWith('lj', i)) { t.push({ c: '\u028e', o: 'lj' }); i += 2; continue; }
      const m = C.find(([a]) => w.startsWith(a, i)), o = m ? m[0] : w[i];
      t.push({ c: m ? m[1] : w[i], o }); i += o.length;
    }
    t.forEach((x, k) => {
      if (!x.c) return; const n = t[k + 1], p = t[k - 1];
      if (x.o === 'n' && n && n.c) { if (n.o === 'j') x.c = '\u0272'; else if (/^(k|g|kh|gh)$/.test(n.o)) x.c = '\u014b'; else if (n.o === 'q') x.c = '\u0274'; }
      if (x.o === 'j' && ((p && p.c) || (n && n.c))) x.c = '\u0292';
    });
    const vi = t.map((x, k) => x.v ? k : -1).filter(k => k >= 0), n = vi.length;
    if (n < 2) return t.map(x => x.v || x.c).join('');
    const starts = vi.map((k, s) => {
      if (!s) return 0; const prev = vi[s - 1], cl = k - prev - 1; if (!cl) return k;
      const a = t[k - 2], b = t[k - 1];
      return cl > 1 && /^[ptkqbdg]$/.test(a.o) && (/^(l|r)$/.test(b.o) || /^(s|z)$/.test(b.o)) ? k - 2 : k - 1;
    });
    const heavy = s => t[vi[s]].heavy || (s + 1 < n ? starts[s + 1] > vi[s] + 1 : t.length > vi[s] + 1);
    const at = fin ? n - 1 : n > 2 && heavy(n - 3) && !heavy(n - 2) ? n - 3 : n - 2;
    return t.map((x, k) => (k === starts[at] ? '\u02c8' : '') + (x.v || x.c)).join('');
  }
  // the longest entry of a list that ends the word; an entry with ^ in front must be the whole word
  const hvLast = (w, list) => Object.keys(list).filter(k => k[0] === '^' ? w === k.slice(1) : w.endsWith(k)).sort((a, b) => b.length - a.length)[0];
  // the stem of the perfect: from the list of irregular verbs, or by the ending of the stem
  function hvPerfect(inf, M) {
    const irr = hvLast(inf, M.perfect || {}); if (irr) return (irr[0] === '^' ? '' : inf.slice(0, inf.length - irr.length)) + M.perfect[irr];
    const kind = hvStem(inf, M); if (kind.v) return kind.st + kind.v + 't';
    const s = kind.st, lg = x => x.replace(/([aeiouy])$/, (m, a) => (/[a\u0101][eo]$/.test(x) ? a : { a: '\u0101', e: '\u0113', i: '\u012b', o: '\u014d', u: '\u016b', y: '\u0233' }[a]));
    if (/lj$/.test(s)) return s.slice(0, -2) + 'lt';
    if (/\u00f1$/.test(s)) return s.slice(0, -1) + 'nt';
    if (/gh$/.test(s)) return lg(s.slice(0, -2)) + 'd';
    if (/[^a\u0101e\u0113i\u012bo\u014du\u016by\u0233][^a\u0101e\u0113i\u012bo\u014du\u016by\u0233]$/.test(s)) return s + 'et';
    if (/[lr]$/.test(s)) return s + 't';
    if (/[pb]$/.test(s)) return s.slice(0, -1) + 'pt';
    if (/[tkqd]$/.test(s)) return s.slice(0, -1) + 'tt';
    if (/g$/.test(s)) return s + 'd';
    if (/[mn]$/.test(s)) return s.slice(0, -1) + 'nt';
    if (/[sz]$/.test(s)) return s.slice(0, -1) + 'st';
    if (/[jv]$/.test(s)) return lg(s.slice(0, -1)) + 'd';
    return null;
  }
  function hvStem(inf, M) {
    const m = /^(.+)([aeiou])gon$/.exec(inf); if (!m) return null;
    if (m[2] !== 'a') return { st: m[1], v: m[2] };
    return hvLast(inf, Object.fromEntries((M.aStems || []).map(x => [x, 1]))) ? { st: m[1], v: 'a' } : { st: m[1], v: '' };
  }
  const HV_P = ['I', 'you', 'he, she, it', 'we', 'you (pl.)', 'they'];
  const HV_T = ['Present', 'Aorist', 'Future', 'Imperfect', 'Perfect', 'Pluperfect', 'Past habitual'];
  function hvVerb(inf, M) {
    const K = hvStem(inf, M); if (!K || (M.noTable || []).includes(inf)) return null;
    const { st, v } = K, LV = { a: '\u0101', e: '\u0113', i: '\u012b', o: '\u014d', u: '\u016b' };
    const pal = /(\u00f1|lj)$/.test(st), dp = pal ? st.replace(/\u00f1$/, 'n').replace(/lj$/, 'l') : st;
    const j = e => (pal && /^[^a\u0101e\u0113o\u014du\u016by\u0233]/.test(e) ? dp : st) + e; // \u00f1 and lj are plain n and l before i or a consonant
    const P = hvPerfect(inf, M), perf = P ? e => P + e : null;
    const row = (f, es) => es.map(f);
    const ind = {}, sub = {}, pas = {}, psub = {}, other = [];
    const EN = hvLast(inf, { emagon: 1 });
    if (!v) {
      const V = EN ? null : /[lr]$/.test(st) ? ['za', 'zi'] : /[ptkq]$/.test(st) && !/[^a\u0101e\u0113i\u012bo\u014du\u016by\u0233]{2}$/.test(st) ? ['sa', 'si'] : ['as', 'is'];
      ind.Present = row(j, ['an', '\u0101', V ? V[0] : '', 'i', '\u0101t', V ? V[1] : '']);
      if (EN) { ind.Present[2] = st.slice(0, -2) + '\u0113za'; ind.Present[5] = st.slice(0, -2) + '\u0113zi'; }
      sub.Present = row(j, ['on', '\u014d', 'os', 'oty', '\u014dt', 'osy']);
    } else {
      const L = LV[v], c = { a: 'a', e: 'i', i: 'i', o: 'v', u: 'v' }[v], sb = v === 'a' ? st + 'a' : st + c;
      ind.Present = [v + 'n', L, v + 's', '\u012b', L + 't', v + 'si'].map(e => st + e);
      sub.Present = ['on', '\u014d', 'os', 'oty', '\u014dt', 'osy'].map(e => sb + e);
    }
    const ao = v ? e => st + v + 'ss' + e : j;
    ind.Aorist = row(ao, ['in', 'ia', 'is', 'iti', 'iat', v ? 'i' : 'isi']); sub.Aorist = row(ao, ['un', 'ua', 'us', 'uty', 'uat', 'usy']);
    const F = v ? st + ({ a: '\u0113', o: '\u0113' }[v] || '\u012b') : dp + 'i';
    ind.Future = ['nna', 'l\u0101', 'lza', 'li', 'l\u0101t', 'lzi'].map(e => F + e); sub.Future = ['lun', 'l\u016b', 'lus', 'luty', 'l\u016bt', 'lusy'].map(e => F + e);
    ind.Imperfect = ['len', 'l\u0113', 'les', 'lin', 'l\u0113t', 'lis'].map(e => F + e); sub.Imperfect = ['lon', 'l\u014d', 'los', 'loty', 'l\u014dt', 'losy'].map(e => F + e);
    if (perf) {
      ind.Perfect = row(perf, ['an', '\u0101', 'as', 'i', '\u0101t', 'is']); sub.Perfect = row(perf, ['on', '\u014d', 'os', 'oty', '\u014dt', 'osy']);
      ind.Pluperfect = row(perf, ['en', '\u0113', 'es', 'in', '\u0113t', 'is']); sub.Pluperfect = sub.Perfect.slice();
      ind['Past habitual'] = row(perf, ['in', 'ia', 'is', 'iti', 'iat', 'isi']); sub['Past habitual'] = row(perf, ['un', 'ua', 'us', 'uty', 'uat', 'usy']);
    }
    // passive: one form for I and he, she, it; one for we and they; one for you, singular and plural
    const pv = v || 'a', pL = LV[pv], ps = v ? (v === 'a' ? st + 'a' : st + { e: 'i', i: 'i', o: 'v', u: 'v' }[v]) : st, x = v ? s => st + s : j;
    pas.Present = [x(pv + 'ks'), x(pv + 'ksi'), x(pL + 'ks')]; psub.Present = [ps + 'oks', ps + 'oksy', ps + '\u014dks'];
    pas.Aorist = ['iks', 'iksi', 'iaks'].map(ao); psub.Aorist = ['uks', 'uksy', 'uaks'].map(ao);
    pas.Future = ['laks', 'liks', 'l\u0101ks'].map(e => F + e); psub.Future = ['luks', 'luksy', 'l\u016bks'].map(e => F + e);
    pas.Imperfect = ['leks', 'liks', 'l\u0113ks'].map(e => F + e); psub.Imperfect = ['loks', 'loksy', 'l\u014dks'].map(e => F + e);
    if (perf) {
      pas.Perfect = ['aks', 'aksi', '\u0101ks'].map(perf); psub.Perfect = ['oks', 'oksy', '\u014dks'].map(perf);
      pas.Pluperfect = ['eks', 'iks', '\u0113ks'].map(perf); psub.Pluperfect = psub.Perfect.slice();
      pas['Past habitual'] = ['iks', 'iksi', 'iaks'].map(perf); psub['Past habitual'] = ['uks', 'uksy', 'uaks'].map(perf);
    }
    const cm = v ? [st + LV[v] + 's', st + LV[v] + 't' + LV[v] + 's'] : [st + '\u0101s', st + '\u0101t\u0101s'];
    other.push(['Command, to one', cm[0], 1], ['Command, to several', cm[1], 1], ['Doing (participle)', v ? st + v + 're' : st + 'are'], ['Doing as a rule (aorist participle)', v ? st + v + 'je' : j('ire')], ['About to do (future participle)', F + 'lare']);
    if (perf) other.push(['Done (perfect participle)', P + 'a'], ['To have done (perfect infinitive)', P + 'agon']);
    other.push(['To be done (passive infinitive)', x(pv + 'kson')], ['Command, passive', x(pL + 'ks'), 1]);
    return { ind, sub, pas, psub, other };
  }
  const HV_C = ['Nominative', 'Accusative', 'Genitive', 'Dative', 'Locative', 'Instrumental', 'Comitative', 'Vocative'];
  // paucal and collective endings: linking vowel + n or r, then the case endings, whose last vowel (h) follows the declension
  const hvPau = (v, h) => ['n', 'ni', 'no', 'nt' + h, 'nn' + h, 'ss' + h, 'mm' + h, 'ss' + h].map(e => v + e);
  const hvCol = (v, h) => ['r', 'ri', 'ro', 'rt' + h, 'rr' + h, 'rz' + h, 'rm' + h, 'rz' + h].map(e => v + e);
  const hvNd = (v, w, h) => [v + 'r', w + 'ndi', w + 'ndo', w + 'nd' + h].concat(hvCol(w, h).slice(4)); // terrestrial collectives have nd in these cases
  const hvR = es => es.map(e => 'r' + e);
  // the declensions, after the wiki's noun tables; each model is named for its example noun
  const HV_N = {
    // first
    vala: { sg: ['a','e','o','ot','ā','osa','oma','us'], pl: ['i','ī','oti','oti','oti','ossi','ommi','is'], pau: hvPau('u', 'a'), col: hvCol('a', 'a') },
    'dāria': { sg: ['ia','ie','io','iot','iā','ȳsa','ȳma','ȳs'], pl: ['ī','ī','ȳti','ȳti','ȳti','ȳssi','ȳmmi','īs'], pau: hvPau('ȳ', 'a'), col: hvCol('ia', 'a') },
    embar: { sg: ['ar','ri','ro','rot','ār','rosa','roma','us'], pl: ['ri','rī','roti','roti','roti','rossi','rommi','is'], pau: hvR(hvPau('u', 'a')), col: hvR(hvCol('a', 'a')) },
    // second
    'trēsy': { sg: ['y','i','o','ot','ȳ','omy','omy','ys'], pl: ['i','ī','oti','oti','ī','ommi','ommi','ys'], pau: hvPau('y', 'y'), col: hvCol('y', 'y') },
    loktys: { sg: ['ys','i','o','ot','ȳ','omy','omy','ys'], pl: ['yssy','ī','oti','oti','ī','ommi','ommi','yssys'], pau: hvPau('y', 'y'), col: hvCol('y', 'y') },
    // third
    'pēko': { sg: ['o','o','ō','ot','ot','oso','oso','os'], pl: ['a','a','oti','oti','oti','ossi','ossi','as'], pau: hvPau('u', 'o'), col: hvCol('o', 'o') },
    'āeksio': { sg: ['io','io','iō','iot','iot','ȳso','ȳso','ios'], pl: ['ia','ia','ȳti','ȳti','ȳti','ȳssi','ȳssi','īs'], pau: hvPau('ȳ', 'o'), col: ['ior'].concat(hvCol('ȳ', 'o').slice(1)) },
    'ēngos': { sg: ['os','os','o','ot','ot','oso','oso','os'], pl: ['ossa','ossa','oti','oti','oti','ossi','ossi','ossas'], pau: hvPau('u', 'o'), col: hvCol('o', 'o') },
    // contracting nouns: s0 is the short form, used in the cases marked with =
    contr: { sg: ['=','=','o','ot','ot','=o','=o','='], pl: ['ossa','ossa','oti','oti','oti','ossi','ossi','ossas'], pau: hvPau('u', 'o'), col: hvCol('o', 'o') },
    belmon: { sg: ['on','on','o','ot','ot','oso','oso','os'], pl: ['a','a','oti','oti','oti','ossi','ossi','as'], pau: hvPau('u', 'o'), col: hvNd('o', 'o', 'o') },
    'dārion': { sg: ['ion','ion','io','iot','iot','ȳso','ȳso','ios'], pl: ['ia','ia','ȳti','ȳti','ȳti','ȳssi','ȳssi','īs'], pau: hvPau('ȳ', 'o'), col: hvNd('io', 'ȳ', 'o') },
    lentor: { sg: ['or','or','ro','rot','rot','roso','roso','os'], pl: ['ra','ra','roti','roti','roti','rossi','rossi','as'], pau: hvR(hvPau('u', 'o')), col: hvR(hvCol('o', 'o')) },
'mȳr': { sg: ['','','o','ot','ot','oso','oso','=s'], pl: ['a','a','oti','oti','oti','ossi','ossi','as'], pau: hvPau('y', 'o'), col: hvCol('o', 'o') },
    // fourth
    gelte: { sg: ['e','ī','o','ot','ē','ose','ome','ys'], pl: ['i','ī','oti','oti','oti','ossi','ommi','īs'], pau: hvPau('i', 'e'), col: hvCol('e', 'e') },
    'zaldrīzes': { sg: ['es','ī','o','ot','ē','ose','ome','ys'], pl: ['esse','ī','oti','oti','oti','ossi','ommi','esses'], pau: hvPau('i', 'e'), col: hvCol('e', 'e') },
    'targārien': { sg: ['ien','ī','io','iot','iēn','ȳse','ȳme','ies'], pl: ['ī','ī','ȳti','ȳti','ȳti','ȳssi','ȳmmi','īs'], pau: hvPau('ȳ', 'e'), col: hvNd('io', 'ȳ', 'e') },
    // fifth
    'brōzi': { sg: ['i','i','io','iot','ī','ȳsi','ȳmi','ys'], pl: ['a','a','ȳti','ȳti','ȳti','ȳssi','ȳmmi','as'], pau: hvPau('i', 'i'), col: hvCol('i', 'i') },
    tubis: { sg: ['is','is','io','iot','ī','ȳsi','ȳmi','ys'], pl: ['issa','issa','ȳti','ȳti','ȳti','ȳssi','ȳmmi','issas'], pau: hvPau('i', 'i'), col: hvCol('i', 'i') },
    'rōbir': { sg: ['ir','ir','rio','riot','īr','rȳsi','rȳmi','ys'], pl: ['ra','ra','rȳti','rȳti','rȳti','rȳssi','rȳmmi','as'], pau: hvR(hvPau('i', 'i')), col: hvR(hvCol('i', 'i')) },
    // sixth: borrowed words. * is the word as it stands
    buzdari: { sg: ['*','i','o','ot','ī','isi','imi','is'], pl: ['i','ī','oti','oti','oti','issi','immi','issis'], pau: hvPau('i', 'i'), col: hvCol('i', 'i') },
  };
  // stem + ending, with the sound changes where the two meet; null when the outcome is not recorded
  function hvJoin(st, e) {
    if (/(ñ|lj)$/.test(st) && /^[^aāeēoōuūyȳ]/.test(e)) st = st.replace(/ñ$/, 'n').replace(/lj$/, 'l');
    if (e[0] !== 'r') return st + e;
    if (/z$/.test(st)) return st.slice(0, -1) + 'j' + e.slice(1);
    if (/h$/.test(st) && !/gh$/.test(st)) return st.slice(0, -1) + 'rh' + e.slice(1);
    const nm = /^(.*?)([aeiouyāēīōūȳ])([mn])$/.exec(st);
    if (nm) return nm[1] + (/[aā][eo]$/.test(nm[1] + nm[2]) ? nm[2] : { a: 'ā', e: 'ē', i: 'ī', o: 'ō', u: 'ū', y: 'ȳ' }[nm[2]] || nm[2]) + (nm[3] === 'n' ? 'd' : 'b') + e;
    return /([ptkqbdgv]|gh)$/.test(st) || /[aeiouyāēīōūȳ]l$/.test(st) ? st + e : null;
  }
  // how a noun declines: {m: model, st: stem, s0: short stem, set: 'pau' or 'col' for a paucal or collective used as a word of its own}; null when it is not recorded
  function hvModel(f, M) {
    if ((M.noTable || []).includes(f)) return null;
    if ((M.loans || []).includes(f)) return { m: 'buzdari', st: f.replace(/[aeiouyāēīōūȳ]$/, '') };
    const own = M.ownNumber && M.ownNumber[f];
    if (own) { const x = hvModel(own[0], M); return x && Object.assign(x, { set: own[1], of: own[0] }); }
    if (M.contracted && M.contracted[f]) return { m: 'contr', st: M.contracted[f], s0: f };
    const C = '[^aāeēiīoōuūyȳ]', end = (re, m, n) => new RegExp(re + '$').test(f) ? { m, st: f.slice(0, -n) } : null;
    return (f === 'mȳr' ? { m: 'mȳr', st: 'mȳr', s0: 'mȳ' } : null) || end('ia', 'dāria', 2) || end('a', 'vala', 1) || end(C + 'ar', 'embar', 2)
      || end(C + 'y', 'trēsy', 1) || end(C + 'ys', 'loktys', 2)
      || end('ion', 'dārion', 3) || end('io', 'āeksio', 2) || end(C + 'o', 'pēko', 1) || end(C + 'os', 'ēngos', 2) || end(C + 'on', 'belmon', 2) || end(C + 'or', 'lentor', 2)
      || (/[aeiouyāēīōūȳ]ks$/.test(f) ? { m: 'contr', st: f.slice(0, -1), s0: f } : null)
      || end('ien', 'targārien', 3) || end(C + 'es', 'zaldrīzes', 2) || end(C + 'e', 'gelte', 1)
      || end(C + 'is', 'tubis', 2) || end(C + 'ir', 'rōbir', 2) || end(C + 'i', 'brōzi', 1);
  }
  const HV_A = { // lunar, solar, terrestrial, aquatic
    I: { sg: [['a','e','o','ot','\u0101','osa','oma','us'],['ys','i','o','ot','\u0233','osy','omy','ys'],['on','on','o','ot','ot','oso','omo','os'],['or','or','ro','rot','rot','roso','romo','os']],
      pl: [['i','\u012b','oti','oti','oti','ossi','ommi','is'],['yzy','\u012b','oti','oti','\u012b','ossi','ommi','yzys'],['a','a','oti','oti','oti','ossi','ommi','as'],['ra','ra','roti','roti','roti','rossi','rommi','as']] },
    II: { sg: [['e','e','o','ot','\u0113','ose','ome','es'],['ior','ior','\u0233ro','\u0233ro','\u0233ro','\u0233so','\u0233mo','ios']],
      pl: [['i','i','oti','oti','oti','ossi','ommi','is'],['iar','iar','\u0233ti','\u0233ti','\u0233ti','\u0233ssi','\u0233mmi','\u012bs']] },
    III: { sg: [['ie','ie','io','iot','i\u0113','\u0233se','\u0233me','ies'],['ior','ior','\u0233ro','\u0233rot','\u0233rot','\u0233so','\u0233mo','ios']],
      pl: [['\u012b','\u012b','\u0233ti','\u0233ti','\u0233ti','\u0233ssi','\u0233mmi','\u012bs'],['iar','iar','\u0233ti','\u0233ti','\u0233ti','\u0233ssi','\u0233mmi','\u012bs']] },
  };
  function hvParadigm(lang, base, cls, sgOnly) {
    const M = lang.morphology, slots = [], forms = {}; if (/\s/.test(base)) return null;
    const cap = base[0] !== base[0].toLowerCase(), up = f => cap ? f[0].toUpperCase() + f.slice(1) : f; base = base.toLowerCase();
    const put = (group, r, c, f, o) => { const id = [group, r, c].filter(Boolean).join('|'); slots.push(Object.assign({ id, group, row: r, col: c, label: [r, c, group].filter(Boolean).join(', ').toLowerCase() }, o)); forms[id] = up(f); };
    let note = '';
    if (cls === 'verb') {
      const V = hvVerb(base, M); if (!V) return null; const only = M.only && M.only[base];
      const tab = (g, T, cols, o) => HV_T.forEach(t => { if (T[t] && (!only || only.includes(t))) T[t].forEach((f, i) => put(g, t, cols[i], f, o)); });
      const fx = M.fixed && M.fixed[base]; if (fx) { for (const k of ['ind', 'sub']) if (fx[k]) Object.assign(V[k], fx[k]); if (fx.other) V.other = fx.other; }
      tab('Indicative', V.ind, HV_P); if (!only) tab('Subjunctive', V.sub, HV_P, { fold: true });
      const PP = ['I; he, she, it', 'we; they', 'you'];
      if (!fx && !only) { tab('Passive', V.pas, PP, { fold: true }); tab('Passive subjunctive', V.psub, PP, { fold: true }); }
      V.other.forEach(([l, f, imp]) => put('Commands, participles and infinitives', l, '', f, imp ? { imp: true } : null));
      const K = hvStem(base, M); note = fx || only ? '' : /agon$/.test(base) && !K.v && !hvLast(base, M.perfect || {}) ? 'c' : '';
      note = only ? M.notes.only : fx ? M.notes.fixed : note ? M.notes.cons : '';
    } else if (cls === 'adj') {
      const c = /ie$/.test(base) ? 'III' : /e$/.test(base) ? 'II' : /a$/.test(base) ? 'I' : null; if (!c) return null;
      const st = base.slice(0, c === 'III' ? -2 : -1), A = HV_A[c], cols = c === 'I' ? ['Lunar', 'Solar', 'Terrestrial', 'Aquatic'] : ['Lunar, solar', 'Terrestrial, aquatic'];
      // after some consonants the r of the aquatic endings would change the stem in ways that are not recorded
      const shy = c === 'I' && !/[ptkqbdg]$/.test(st);
      for (const [n, g] of [['sg', 'Singular'], ['pl', 'Plural']]) HV_C.forEach((cs, i) => cols.forEach((co, k) => { const e = A[n][k][i]; if (shy && k === 3 && /^r/.test(e)) return; put(g, cs, co, st + e, n === 'pl' ? { fold: true } : null); }));
      note = M.notes['adj' + c] + (shy ? ' ' + M.notes.shy : '');
    } else if (cls === 'noun') {
      const m = hvModel(base, M); if (!m) return null; const N = HV_N[m.m]; let gap = false;
      const word = e => e === '*' ? base : e[0] === '=' ? m.s0 + e.slice(1) : hvJoin(m.st, e);
      const cols = m.set ? [[N[m.set], 'Singular']].concat(m.set === 'pau' ? [[N.pau.slice(0, 1).concat(N.pau[0]).map((e, i) => e + 'iī'[i]), 'Plural']] : [])
        : [[N.sg, 'Singular']].concat(sgOnly ? [] : [[N.pl, 'Plural'], [N.pau, 'Paucal (a few)'], [N.col, 'Collective (all)']]);
      const got = cols.map(([es, l]) => [l, es.map(word)]); gap = got.some(([, w]) => w.includes(null));
      HV_C.forEach((cs, i) => got.forEach(([l, w]) => { if (w[i]) put('', cs, l, w[i]); }));
      const like = m.m === 'contr' ? (/ks$/.test(m.s0) ? 'deks' : /h$/.test(m.st) ? 'rūs' : /v$/.test(m.st) ? 'ȳs' : m.s0) : m.m;
      note = m.set ? M.notes[m.set].replace('{m}', up(m.of)) : m.m === 'buzdari' ? M.notes.loan : like === base ? '' : M.notes.noun.replace('{m}', /^(mȳr|targārien)$/.test(like) ? like[0].toUpperCase() + like.slice(1) : like);
      if (gap) note += (note ? ' ' : '') + M.notes.gap;
    } else return null;
    return { slots, forms, frames: [], note, gendered: false, hv: true };
  }
  // ---------- the shared romanisation (user's decisions, 2026-12-28): one spelling for each sound, the same in every language ----------
  // The spelling is worked out from the IPA of the word, so a sound can only ever have one spelling.
  const RO_C = { 'c': 'k\u0327', '\u025f': 'g\u0327', '\u0294': '\u02bb', '\u014b': 'ng', '\u0272': 'n\u0303', '\u0274': 'n\u0323', '\u03b8': 'th', '\u00f0': 'dh', '\u0283': 'sh', '\u0292': 'zh', '\u00e7': 'c\u0327',
    'x': 'kh', '\u0263': 'gh', '\u03c7': 'qh', '\u0127': 'h\u0323', '\u0295': '\u02bf', 't\u0283': 'ch', 'd\u0292': 'j', 't\u026c': 't\u0142', '\u028e': 'ly', '\u026c': '\u0142', '\u026b': '\u026b', '\u026e': 'zlh',
    '\u027e': 'r', '\u0281': 'r\u0323', 'r\u031d': 'r\u030c', 'j': 'y', 'r\u0325': 'rh', '\u027e\u0325': 'hr', 'l\u0325': 'hl', 'm\u0325': 'mh', 'n\u0325': 'nh', '\u028d': 'hw', 'w\u0325': 'hw', 'j\u030a': 'hy', 'r\u0329': 'r\u0329', 'l\u0329': 'l\u0329', 'n\u0329': 'n\u0329', 'm\u0329': 'm\u0329' };
  const RO_V = { 'y': 'u\u0308', '\u00f8': 'o\u0308', '\u025b': 'e\u0300', '\u0254': 'o\u0300', '\u0251': 'a\u0302', '\u026a': 'i\u0306', '\u028a': 'u\u0306' };
  const RO_VOW = 'aeiouy\u00f8\u0153\u00e6\u0251\u0254\u025b\u0259\u0268\u026a\u028a';
  // long consonants double the first letter (kkh, ggh, ddh, ssh); ch is tch
  const RO_LONG = g => g === 'ch' ? 'tch' : g === 'ch\u02bc' ? 'tch\u02bc' : g[0] + g;
  const RO_DI = ['nng','ng','tth','th','ddh','dh','ssh','sh','zzh','zh','kkh','kh','ggh','gh','tch','ch','qqh','qh','lly','ly','rrh','rh','nnh','nh','mmh','mh'];
  const RO_HD = { rho: ['hl'], gm: ['hl','hr','hw','hy'], crn: ['hw','hy'], oan: ['hl','hw'], hil: ['hl','hw'] };
  const roCut = (s, di) => { const o = []; for (let i = 0; i < s.length;) { const d = di.find(x => s.startsWith(x, i)); o.push(d || s[i]); i += (d || s[i]).length; } return o; };
  function romanIpa(ipa, sys, hv, acute, seen) {
    // languages with both a rolled and a tapped r write the rolled one rr
    const trill = /^(dor|dot|ppl|hon|rho)$/.test(sys), s = ipa.normalize('NFD').replace(/c\u0327/g, '\u00e7').replace(/\u0261/g, 'g').replace(/[\u0301\u0302]/g, ''), T = [];
    let st = false;
    for (let i = 0; i < s.length;) {
      let c = s[i++];
      if (c === '\u02c8' || c === '\u02cc') { if (c === '\u02c8') st = true; continue; }
      if (RO_VOW.includes(c)) {
        let long = false, tilde = '', off = false;
        while (i < s.length && /[\u02d0\u0303\u032f\u0304]/.test(s[i])) { if (s[i] === '\u0303') tilde = '\u0303'; else if (s[i] === '\u032f') off = true; else long = true; i++; }
        const p = T[T.length - 1];
        // the weak half of a glide is plain i or u
        if (/[\u026a\u028a]/.test(c) && p && p.v && sys !== 'gm' && (off || (c === '\u026a' ? 'e' : 'o') === p.b)) { T.push({ v: c === '\u026a' ? 'i' : 'u', b: c, off: true, long }); continue; }
        // [i\u0259 u\u0259] are written i\u0259, u\u0259; a slender consonant before \u0259 is marked with y
        const g = hv && c === 'y' ? 'y' : RO_V[c] || c;
        T.push({ v: g, b: c, long, tilde, st: st && !off, off }); if (!off) st = false; continue;
      }
      if (!/[\p{L}]/u.test(c)) { T.push({ x: c }); continue; }
      let pre = '', po = '', long = false, sl = false;
      if (c === '\u02b0' && /[ptkc]/.test(s[i] || '')) { pre = 'h'; c = s[i++]; }
      if (sys !== 'po' && ((c === 't' && /[\u0283\u026c]/.test(s[i] || '')) || (c === 'd' && s[i] === '\u0292'))) c += s[i++];
      while (i < s.length && /[\u0325\u030a\u031d\u0329]/.test(s[i])) c += s[i++];
      while (i < s.length && /[\u02d0\u02b0\u02b7\u02b2\u02bc]/.test(s[i])) {
        if (s[i] === '\u02b0' && /^(sho|obw)$/.test(sys)) break;
        const m = s[i++]; if (m === '\u02d0') long = true; else if (m === '\u02b2') sl = true; else po += m === '\u02b0' ? "'h" : m === '\u02b7' ? 'w' : '\u02bc';
      }
      const key = pre + c + po, p = T[T.length - 1];
      if (p && p.c && p.key === key) { p.long = true; p.sl = p.sl || sl; continue; }
      if (p && p.c && p.long && p.key === c[0] && c.length === 2 && /[\u0283\u0292]/.test(c[1])) { p.key = key; p.g = RO_C[c] + po; p.sl = sl; continue; }
      if (p && p.c && p.key === c[0] && /^(t\u0283|d\u0292)$/.test(c)) { p.key = key; p.g = RO_C[c] + po; p.long = true; p.sl = sl; continue; }
      if (p && p.c && p.long && /^[td]$/.test(p.key) && c === (p.key === 't' ? '\u0283' : '\u0292')) { p.key += c; p.g = RO_C[p.key]; p.sl = sl; continue; }
      let g = RO_C[c] || c;
      if (c === 'c' && !/^(sho|nec|drd|ltr|wot)$/.test(sys)) g = 'c'; // an English word left in a sentence
      if (hv && c === '\u028e') g = 'lj'; // High Valyrian keeps y for its vowel, so ly would be two sounds there
      if (c === 'r' && trill) g = 'rr';
      T.push({ c: pre + g + po, key, g: pre + g + po, long: long, sl });
    }
    const di = RO_DI.concat(RO_HD[sys] || []).sort((a, b) => b.length - a.length);
    if (seen) T.forEach(t => { if (t.x) return; const s = t.v ? t.b : t.key.replace("'h", '\u02b0').replace(/^h(?=[ptkc])/, '\u02b0').replace(/(.)w$/, '$1\u02b7'); if (s && !(t.off && /[iu\u026a\u028a]/.test(t.b))) seen.push([s, t.v || t.g, t.long]); });
    let out = '', last = null;
    T.forEach((t, k) => {
      let g;
      if (t.v) {
        g = t.v + (t.long ? '\u0304' : '') + (t.tilde || '') + (acute && t.st ? '\u0301' : ''); last = null;
      } else if (t.c) {
        g = t.long && t.g !== 'rr' ? RO_LONG(t.g) : t.g;
        // an apostrophe keeps apart two sounds that would read as one: t'h, s'h, k'h, n'g
        if (last && roCut(last + g, di).join('|') !== roCut(last, di).concat(roCut(g, di)).join('|')) out += "'";
        last = g;
        const n = T[k + 1]; if (t.sl && n && n.b === '\u0259') { g += 'y'; last = null; }
      } else { g = t.x; last = null; }
      out += g;
    });
    return out.normalize('NFC');
  }
  function romanWord(w, lang, suffix) {
    const sys = lang.writing.ipaRules; w = w.normalize('NFC');
    const one = (x, sf) => {
      if (!x) return x;
      const cap = x[0] !== x[0].toLowerCase(), nf = x.normalize('NFD'), acute = /\u0301/.test(nf) || (sys === 'lhz' && /\u0302/.test(nf));
      let r = romanIpa(ipaWord(x, sys, sf, lang.writing.stress), sys, lang.id === 'hv', acute);
      if (acute && !/\u0301/.test(r.normalize('NFD'))) { const m = /[aeiou\u00e6\u0259\u0268\u0153]/.exec(r.normalize('NFD')); if (m) { const q = r.normalize('NFD').replace(/^([^aeiou\u00e6\u0259\u0268\u0153]*[aeiou\u00e6\u0259\u0268\u0153][\u0300-\u036f]*)/, '$1\u0301'); r = q.normalize('NFC'); } }
      if (cap) r = r.replace(/\p{L}/u, m => /[\u02bb\u02bf]/.test(m) ? m : m.toUpperCase()).replace(/^([\u02bb\u02bf])(\p{L})/u, (m, a, b) => a + b.toUpperCase());
      return r;
    };
    // Valyrian and Dothraki words run together with \u2019: the mark stays after the same sound
    const el = /^(ast|yun|mee|dot|hon|man)$/.test(sys) && /^([^aeiou\u2019']+)(\u2019|')(?=.)/i.exec(w);
    if (el && !/-/.test(w)) {
      const n = el[1].match(/sh|zh|th|dh|kh|gh|ch|dj|./gi).length, r = one(w, suffix), cs = roCut(r.toLowerCase(), RO_DI); let len = 0;
      for (let k = 0; k < n && k < cs.length; k++) len += cs[k].length;
      return r.slice(0, len) + '\u2019' + r.slice(len);
    }
    // names and compounds written with a hyphen keep it where the stored form is already a spelling
    if (/-/.test(w) && /^(gm|hv|ast|yun|mee|ogh|oan|hil|coa|vel|eva|egu|rgu|eta|opo|rvr|mdd|aql|lak|grn|plh|dot|ppl|lhz|rho|lva|esa|pnt|man|wes)$/.test(sys)) return w.split('-').map((x, i) => one(x, suffix || i > 0)).join('-');
    // Aquilish: v'ent keeps its apostrophe, and a last -n or -m that makes a syllable is written plain
    if (sys === 'aql') return w.split("'").map((x, i) => one(x, suffix || i > 0).replace(/\u0329/g, '')).join("'");
    return one(w, suffix);
  }
  function mapWords(text, fn) {
    // English in brackets, e.g. "(dative + possessive)" in a grammar table, is shown as written
    if (/\([^)]*\)/.test(text)) return text.split(/(\([^)]*\))/).map(part => /^\(.*\)$/.test(part) ? part : mapWords(part, fn)).join('');
    return text.split(/(\s+)/).map(tok => {
      if (/^\s+$/.test(tok) || !tok) return tok;
      const m = tok.match(PUNCT);
      return m[1] + (m[2] ? fn(m[2], /-$/.test(m[1])) : '') + m[3];
    }).join('');
  }
  const writing = {
    ipa: (text, lang) => '[' + mapWords(text, (w, sf) => ipaWord(w, lang.writing.ipaRules, sf, lang.writing.stress)).replace(/[.!?,]/g, '').trim() + ']',
    spelled: (text, lang) => { const o = []; mapWords(text, (w, sf) => { romanIpa(ipaWord(w.normalize('NFC'), lang.writing.ipaRules, sf, lang.writing.stress), lang.writing.ipaRules, lang.id === 'hv', false, o); return w; }); return o; },
    roman: (text, lang) => mapWords(text, (w, sf) => romanWord(w, lang, sf)),
  };

  // ---------- grammar: build a paradigm ----------
  const VOICELESS = new Set(['p','t','k','f','\u03b8','s','x','h','\u0283']);
  const NASALV = new Set(['m','n','\u014b','b','d','g']);
  function finalClass(base) {
    const t = tokenize(base.replace(/[-+=]/g, ''));
    const last = t[t.length - 1];
    if (!last || isV(last)) return 'V';
    if (VOICELESS.has(last.c)) return 'voiceless';
    if (NASALV.has(last.c)) return 'nasal';
    return 'rlv\u00f0';
  }
  function dropFinal(base) { if ((base.replace(/[-+=]/g, '').match(/\u00f8\u0304|[aeiouy\u00f8\u025b\u0254\u0101\u0113\u012b\u014d\u016b\u0233]/gu) || []).length < 2) return base; return base.replace(/(\u00f8\u0304|[aeiouy\u00f8\u025b\u0254\u0101\u0113\u012b\u014d\u016b\u0233])$/u, ''); }
  function build(base, rec) {
    let s = base;
    // Gerna Mohr: a vowel-initial ending replaces a final vowel (a diphthong takes a glide instead: ei+y, ou+w); a vowel-final prefix meets a vowel-initial root with a glottal stop
    if (rec.gm) {
      const V = /[aeiou\u00e1\u00e9\u00ed\u00f3\u00fa]/;
      let b = base.replace(/[-+=]/g, '');
      const suf = rec.gm.suf || '', pre = rec.gm.pre || '';
      // a root of one syllable keeps its vowel: a glide (y after i, e; w after o, u) or a glottal stop (after a) parts the two vowels
      const nV = (b.match(/ei|ou|[aeiou\u00e1\u00e9\u00ed\u00f3\u00fa]/g) || []).length;
      if (suf && V.test(suf[0]) && V.test(b.slice(-1))) {
        if (/ei$/.test(b) || (nV === 1 && /[ie]$/.test(b))) b += 'y';
        else if (/ou$/.test(b) || (nV === 1 && /[ou]$/.test(b))) b += 'w';
        else if (nV === 1) b += "'";
        else b = b.slice(0, -1);
      }
      b = b + suf;
      if (pre) b = pre + '=' + (V.test(pre.slice(-1)) && V.test(b[0]) ? "'" : '') + b;
      return b.normalize('NFC').replace(/[\u00e1\u00e9\u00ed\u00f3\u00fa](?=.*[aeiou\u00e1\u00e9\u00ed\u00f3\u00fa])/g, c => ({'\u00e1':'a','\u00e9':'e','\u00ed':'i','\u00f3':'o','\u00fa':'u'})[c]);
    }
    const fc = finalClass(base);
    // dropEnd: what counts as the final vowel (e.g. 'ai|[aeiou\u0254]' so a diphthong goes whole); kept when no other vowel is left
    if (rec.drop) s = rec.dropEnd ? (() => { const m = s.match(new RegExp('(' + rec.dropEnd + ')$', 'u')); return m && /[aeiou\u0254\u00e6\u025b]/u.test(s.slice(0, -m[1].length).replace(/k\u02b7/g, '')) ? s.slice(0, -m[1].length) : s; })() : dropFinal(s);
    if (rec.prefix) s = rec.prefix + s;
    // vFinal: endings that decline like a vowel (Eastern Oldtongue aj, the later diphthong ai)
    if (rec.byFinal) s += rec.byFinal[(fc === 'V' || (rec.vFinal && new RegExp('(' + rec.vFinal + ')$', 'u').test(base.replace(/[-+=]/g, '')))) ? 'V' : 'C'];
    if (rec.pastBy) s += rec.pastBy[fc];
    if (rec.linkIfC && fc !== 'V') s += rec.linkIfC;
    if (rec.add) s += rec.add;
    return s;
  }
  function addArticle(form, sys) {
    if (sys === 'pyk') { if (/i$/.test(form)) return form + 'ju\u03b8'; if (/u$/.test(form)) return form + '\u03b8'; return form + 'u\u03b8'; }
    if (/a$/.test(form)) return form + 'u\u00f0a';
    if (/[eo]$/.test(form) && sys === 'pe') return form.slice(0, -1) + 'u\u00f0a';
    if (/i$/.test(form)) return form + 'ju\u00f0a';
    if (/u$/.test(form)) return form + '\u00f0a';
    return form + 'u\u00f0a';
  }
  // langs: map of id -> language; base: the stem this language builds on
  function paradigm(langs, langId, base, cls, gender) {
    const lang = langs[langId];
    const M = lang.morphology; if (!M) return null;
    if (M.engine === 'ast') return astParadigm(lang, base, cls, gender);
    if (M.engine === 'mee') return meeParadigm(lang, base, cls, gender);
    if (M.engine === 'yun') return yunParadigm(lang, base, cls, gender);
    if (M.engine === 'lva') return lvaParadigm(langs, lang, base, cls, gender);
    if (M.engine === 'esa') return esaParadigm(langs, lang, base, cls, gender);
    if (M.engine === 'pnt') return pntParadigm(langs, lang, base, cls, gender);
    if (M.engine === 'vgl' && M.dialect === 'plh') return typeof base === 'object' ? pooParadigm(lang, base, cls, gender) : null;
    if (M.engine === 'vgl' && M.dialect === 'lak') return typeof base === 'object' ? lakParadigm(lang, base, cls, gender) : null;
    if (M.engine === 'vgl' && M.dialect === 'grn') return typeof base === 'object' ? grnParadigm(lang, base, cls, gender) : null;
    if (M.engine === 'vgl' && M.dialect === 'aql') return typeof base === 'object' ? aqParadigm(lang, base, cls, gender) : null;
    if (M.engine === 'vgl' && M.dialect === 'mdd') return typeof base === 'object' ? mudParadigm(lang, base, cls, gender) : null;
    if (M.engine === 'vgl' && M.dialect === 'rvr') return typeof base === 'object' ? rvrParadigm(lang, base, cls, gender) : null;
    if (M.engine === 'vgl' && /^(eta|opo)$/.test(M.dialect)) return typeof base === 'object' ? rivParadigm(lang, base, cls, gender) : null;
    if (M.engine === 'vgl') return vglParadigm(langs, lang, base, cls, gender);
    if (M.engine === 'ogh') return oghParadigm(lang, base, cls, gender);
    if (M.engine === 'dor') return dorParadigm(lang, base, cls, gender);
    if (M.engine === 'val') return valParadigm(lang, base, cls);
    if (M.engine === 'mtn') return mtnParadigm(lang, base, cls);
    if (M.engine === 'ltr') return ltrParadigm(lang, base, cls);
    if (M.engine === 'wot') return wotParadigm(lang, base, cls);
    if (M.engine === 'hon') return honParadigm(lang, base, cls);
    if (M.engine === 'man') return manParadigm(lang, base, cls, gender);
    if (M.engine === 'wes') return wesParadigm(lang, base, cls);
    if (M.engine === 'blk') return blkParadigm(lang, base, cls);
    if (M.engine === 'lpo') return lpoParadigm(lang, base, cls);
    if (M.engine === 'sto') return stoParadigm(lang, base, cls);
    if (M.engine === 'oan') return oanParadigm(lang, base, cls, gender);
    if (M.engine === 'dot') return dotParadigm(lang, base, cls, gender);
    if (M.engine === 'ppl') return pplParadigm(lang, base, cls, gender);
    if (M.engine === 'lhz') return lhzParadigm(lang, base, cls, gender);
    if (M.engine === 'rho') return rhoParadigm(lang, base, cls);
    if (M.engine === 'hv') return cls === 'name' ? hvParadigm(lang, base, 'noun', true) : hvParadigm(lang, base, cls);
    const C = M.classes[cls] || M.classes.other;
    let rules = [];
    const starts = {}; // where each language's own sound changes begin in rules (for late slots)
    if (M.base === 'grandparent') {
      // built on the grandparent's stem: its morphology rules, then the parent's and this language's sound changes (keeps old irregular pasts)
      const par = langs[lang.parent], gp = langs[par.parent];
      const mr = (gp.morphology && gp.morphology.morphRules) || [];
      rules = gp.soundChanges.filter(r => mr.includes(r.id)).concat(par.soundChanges.filter(r => (lang.changeSplit ?? lang.splitYear) == null || r.date == null || r.date <= (lang.changeSplit ?? lang.splitYear)), lang.soundChanges);
    } else if (M.base === 'ancestor') {
      // built on an older ancestor's stem (M.from): its morphology rules, then each later language's sound changes up to the next split, then this language's
      const chain = []; let k = lang; while (k && k.id !== M.from) { chain.unshift(k); k = langs[k.parent]; }
      const anc = langs[M.from], mr = (anc.morphology && anc.morphology.morphRules) || [];
      rules = anc.soundChanges.filter(r => mr.includes(r.id));
      chain.forEach((c, i) => { if (c === lang) return; const nx = chain[i + 1], cut = nx.changeSplit ?? nx.splitYear;
        starts[c.id] = rules.length; rules = rules.concat(c.soundChanges.filter(r => cut == null || r.date == null || r.date <= cut)); });
      rules = rules.concat(lang.soundChanges);
    } else if (M.base === 'parent') {
      const par = langs[lang.parent];
      const mr = (par.morphology && par.morphology.morphRules) || [];
      rules = par.soundChanges.filter(r => mr.includes(r.id)).concat(lang.soundChanges);
    } else {
      const mr = M.morphRules || [];
      rules = lang.soundChanges.filter(r => mr.includes(r.id));
    }
    const out = {};
    if (M.plainBase) base = base.replace(/\+/g, '');
    const run = s => apply(s, rules).form;
    const disp = s => M.display === 'keep' ? s : M.display === 'hyphens' ? s.replace(/[=+]/g, '-').replace(/-+/g, '-') : spell(s.replace(/[-+=]/g, ''), lang);
    for (const slot of C.slots) {
      if (slot.phrase || slot.phraseByGender || slot.article || slot.articleRaw || slot.append || slot.post || slot.late) continue;
      let rec = slot.recipe;
      if (slot.byGender) rec = slot.byGender[gender || 'c'] || {};
      out[slot.id] = disp(run(build(base, rec)));
    }
    // the article joins the form as it was before M.articleBefore (e.g. final devoicing), and M.articleJoin applies at the join
    const preRules = M.articleBefore ? rules.slice(0, rules.findIndex(r => r === lang.soundChanges.find(c => c.id === M.articleBefore))) : null;
    const joinRule = M.articleJoin ? lang.soundChanges.find(c => c.id === M.articleJoin) : null;
    for (const slot of C.slots) {
      if (slot.article && M.articleFromParent) {
        // the article came down already joined: take the parent's definite form and run this language's sound changes on it
        const pp = paradigm(langs, lang.parent, base, cls, gender);
        if (pp && pp.forms[slot.id]) { out[slot.id] = disp(apply(pp.forms[slot.id], lang.soundChanges).form); continue; }
      }
      if (slot.article) {
        let f = out[slot.article];
        if (preRules) { const src = C.slots.find(x => x.id === slot.article); f = disp(apply(build(base, src.byGender ? (src.byGender[gender || 'c'] || {}) : src.recipe), preRules).form); }
        f = addArticle(f, M.article);
        if (joinRule) f = apply(f, [joinRule]).plain;
        out[slot.id] = f;
      }
      if (slot.articleRaw) {
        // the article joins the old stem as an ending and then goes through every sound change (Old Saltish -ure: hagonure beside hag\u00f5)
        const A = slot.articleRaw.byGender ? (slot.articleRaw.byGender[gender || 'c'] || slot.articleRaw.byGender.c) : slot.articleRaw, src = C.slots.find(x => x.id === (A.of || slot.articleRaw.of));
        let raw = build(base, src.byGender ? (src.byGender[gender || 'c'] || {}) : src.recipe);
        for (const [re, add, drop] of A.ends) if (new RegExp(re, 'u').test(raw.replace(/[-+=]/g, ''))) { if (drop) raw = raw.replace(/.$/u, ''); raw += add; break; }
        out[slot.id] = disp(run(raw));
      }
      if (slot.append) out[slot.id] = out[slot.of] + slot.append;
    }
    // post: a suffix added to an already finished form (e.g. Old Pykish past = infinitive + -\u03b8/-t), optionally followed by some of this language's own changes
    for (const slot of C.slots) if (slot.post) {
      const P = slot.post; const src = out[P.of]; if (src == null) continue;
      const fc = finalClass(src);
      let f = src + (P.byFinal ? (P.byFinal[fc] ?? P.byFinal.C ?? '') : '') + (P.byEnd ? (Object.entries(P.byEnd).find(([re]) => new RegExp(re).test(src)) || [, P.add || ''])[1] : (P.add || ''));
      if (P.rules) f = spell(apply(f, lang.soundChanges.filter(r => P.rules.includes(r.id))).plain, lang);
      out[slot.id] = f;
    }
    // late: an ending or prefix that joined after a split (West Norteric -kol from k\u016bl, Early Old Rillish fe-): it is added to another slot's form as it stood
    // before the sound changes of P.from (default: this language), or just after this language's change P.after, then the remaining changes apply; P.pre: changes run on the join itself first
    for (const slot of C.slots) if (slot.late) {
      const P = slot.late, src = C.slots.find(x => x.id === P.of); if (!src || !src.recipe) continue;
      let at = P.from && P.from !== lang.id && starts[P.from] != null ? starts[P.from] : rules.length - lang.soundChanges.length;
      // P.after: the ending joined just after one of this language's own changes (Old Barrowish locative -dros after the hard endings)
      if (P.after) { const ci = lang.soundChanges.findIndex(c => c.id === P.after); if (ci >= 0) at = rules.length - lang.soundChanges.length + ci + 1; }
      let f = (P.prefix || '') + apply(build(base, src.recipe), rules.slice(0, at)).form + (P.add || '');
      if (P.pre) f = apply(f, P.pre).form;
      out[slot.id] = disp(apply(f, rules.slice(at)).form);
    }
    for (const slot of C.slots) if (slot.phrase || slot.phraseByGender) out[slot.id] = (slot.phraseByGender ? (slot.phraseByGender[gender || 'c'] || slot.phraseByGender.c) : slot.phrase).replace(/\{(\w+)\}/g, (_, k) => out[k] || '');
    const fill = t => t.replace(/\{(\w+)\}/g, (_, k) => out[k] || '');
    const frames = (C.frames || []).map(([en, t]) => {
      let s = fill(t);
      if (M.display !== 'hyphens' && /^[A-Z]/.test(en)) s = s.charAt(0).toUpperCase() + s.slice(1);
      return { en, text: s };
    });
    return { slots: C.slots, forms: out, frames, note: C.note, gendered: !!C.gendered };
  }

  // kinds added 2026-12-20 for the Ironmen island changes
  (()=>{const K=KINDS;
const isV=t=>t&&t.v!==undefined, isC=t=>t&&t.c!==undefined, isB=t=>t&&t.b!==undefined;
const cl=t=>JSON.parse(JSON.stringify(t));
const partsOf=(toks,split)=>{const ps=[[]]; toks.forEach((t,i)=>{ if(isB(t)&&split.includes(t.b)) ps.push([]); else ps[ps.length-1].push(i);}); return ps.filter(p=>p.length);};
// V h C -> V: C (oe)
K.hLengthen=(toks)=>{const o=toks.map(cl); for(let i=1;i<o.length-1;i++){ if(isC(o[i])&&o[i].c==='h'&&isV(o[i-1])&&!o[i-1].diph&&!o[i-1].long&&isC(o[i+1])){o[i-1].long=true;o[i]=null;} } return o.filter(Boolean);};
// short vowel in a monosyllabic word closed by one consonant -> long (pyk)
K.monoLengthen=(toks)=>{const segs=toks.filter(t=>!isB(t)); const vs=segs.filter(isV); if(vs.length!==1) return toks; const vi=segs.findIndex(isV); const after=segs.slice(vi+1); if(after.length!==1) return toks; const v=segs[vi]; if(v.long||v.diph||v.nasal) return toks; const o=toks.map(cl); const j=toks.indexOf(v); o[j].long=true; return o;};
// long vowel followed by two or more syllables in its part -> short (har)
K.trisylShorten=(toks)=>{const o=toks.map(cl); for(const p of partsOf(toks,['-','+','='])){ const n=p.filter(i=>isV(toks[i])); n.forEach((i,k)=>{ if(n.length-k>=3&&o[i].long) o[i].long=false; }); } return o;};
// long vowels in 2nd and 4th syllables of a part -> short (tyd)
K.weakShorten=(toks)=>{const o=toks.map(cl); for(const p of partsOf(toks,['-','+','='])){ const n=p.filter(i=>isV(toks[i])); n.forEach((i,k)=>{ if(k%2===1&&o[i].long) o[i].long=false; }); } return o;};
// short vowel before nd, ld, mb -> long (okk)
K.homorganic=(toks)=>{const o=toks.map(cl); for(let i=0;i<o.length-2;i++){ const a=o[i],b=o[i+1],c=o[i+2]; if(isV(a)&&!a.long&&!a.diph&&isC(b)&&isC(c)&&((b.c==='n'&&c.c==='d')||(b.c==='l'&&c.c==='d')||(b.c==='m'&&c.c==='b'))) a.long=true; } return o;};
// short i,u in an open first syllable (one consonant then a vowel) -> e,o (har)
K.openLower=(toks)=>{const o=toks.map(cl); const i=o.findIndex(isV); if(i<0) return o; const t=o[i]; if(t.long||t.diph||!['i','u'].includes(t.v)) return o; let j=i+1; while(j<o.length&&isB(o[j])) j++; if(!isC(o[j])) return o; let k=j+1; while(k<o.length&&isB(o[k])) k++; if(!isV(o[k])) return o; o[i]={v:t.v==='i'?'e':'o',long:false}; return o;};
// short i in an unstressed closed final syllable (single r n s) -> e (okk)
K.finalClosedI=(toks)=>{const o=toks.map(cl); for(const p of partsOf(toks,['-','+','='])){ const n=p.filter(i=>isV(toks[i])); if(n.length<2) continue; const last=n[n.length-1]; const rest=p.filter(i=>i>last); if(rest.length===1&&['r','n','s'].includes(toks[rest[0]].c)&&o[last].v==='i'&&!o[last].long&&!o[last].diph) o[last]={v:'e',long:false}; } return o;};
// final short e,o -> i,u at the end of a word of 2+ syllables (sal)
K.finalRaise=(toks)=>{const o=toks.map(cl); const last=o.length-1; const t=o[last]; if(!isV(t)||t.long||t.diph||t.nasal) return o; if(o.filter(isV).length<2) return o; if(t.v==='e') o[last]={v:'i',long:false}; else if(t.v==='o') o[last]={v:'u',long:false}; return o;};
// e -> ja before r + consonant (ow breaking)
K.breakR=(toks)=>{const o=[]; toks.forEach((t,i)=>{ const n1=toks[i+1],n2=toks[i+2]; if(isV(t)&&t.v==='e'&&!t.long&&!t.diph&&isC(n1)&&n1.c==='r'&&isC(n2)){ o.push({c:'j'},{v:'a',long:false}); } else o.push(cl(t)); }); return o;};
})();
  const api = { vglSay, pooSteps, lakFond, rvrHow, rvrSteps: (w, h, id) => { let a = rvrMark(w.toLowerCase(), h); const o = [rvrClean(a)]; VGL_OPS[id || 'rvr'].forEach(op => o.push(rvrClean(a = VGL[op](a)))); return o; }, finalClusterOk: w => { const m = w.replace(/[-+=]/g, '').match(/[^aeiouy\u00f8\u025b\u0254\u00e6\u0101\u0113\u012b\u014d\u016b\u0233\u0304\u0303]+$/u); return !m || finalOk([...m[0]]); }, tokenize, show, apply, spell, KINDS, syllables, writing, paradigm, hvIpa, astPlural, finalClass, oan };
  if (typeof module !== 'undefined') module.exports = api; else root.SoundEngine = api;
})(this);
