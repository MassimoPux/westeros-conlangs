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
    // an open compound (words written apart): each word goes through the changes on its own
    if (/ /.test(word.trim())) {
      const ws = word.trim().split(/ +/), rs = ws.map(w => apply(w, rules, opts));
      const cur = ws.map(w => show(tokenize(w, opts))), steps = [];
      rules.forEach((r, ri) => { const before = cur.join(' '); let ch = false;
        rs.forEach((x, i) => { const st = x.steps.find(s => s.ri === ri); if (st) { cur[i] = st.after; ch = true; } });
        if (ch) steps.push({ id: r.id, name: r.name, before, after: cur.join(' '), ri }); });
      return { form: rs.map(x => x.form).join(' '), plain: rs.map(x => x.plain).join(' '), steps, flags: {} };
    }
    let toks = tokenize(word, opts);
    const flags = {};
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
  const PUNCT = /^([^\p{L}]*)(.*?)([^\p{L}\u0304]*)$/u;
  function ipaWord(w, sys, suffix, stress) {
    w = w.normalize('NFC').toLowerCase();
    if (sys === 'gm') return gmIpa(w);
    if (sys === 'hv') return hvIpa(w, stress && stress[w] === 'f');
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
    if (sys !== 'pn') w = w.replace(/kh/g, 'x');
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
    if (sys === 'gia') { w = w.replace(/ia/g, 'iə').replace(/ua/g, 'uə'); sys = 'cn'; }
    if (sys === 'inl') sys = 'cn';
    // North-East Coastal Norteric: as East Coastal; \u0137, \u0123 are the palatal stops [c], [\u025f]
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
  const ROMAN = {
    po: [['j','y'],['\u03b8','th'],['\u0283','sh'],['\u014b','ng'],['\u025b','\u00e8'],['\u0254','\u00f2'],['x','kh'],['-','']],
    pot: [['\u03b8','th'],['\u014b','ng'],['\u0254','\u00f2'],['x','kh'],['j','y'],['-','']],
    epot: [['\u03b8','th'],['\u014b','ng'],['\u0254','\u00f2'],['x','kh'],['j','y'],['-','']],
    riv: [['k\u02b7','kw'],['\u03b8','th'],['\u014b','ng'],['\u0254','\u00f2'],['x','kh'],['j','y'],['-','']],
    tri: [['j','y'],['k\u02b7','kw'],['\u03b8','th'],['\u0263','gh'],['\u014b','ng'],['\u0254','\u00f2'],['x','kh'],['-','']],
    pe: [['-',''],['kh','x'],['\u00f8\u0304','\u022b'],['\u0233','\u01d6'],['y','\u00fc'],['\u00f8','\u00f6'],['j','y'],['\u03b8','th'],['\u00f0','dh'],['x','kh']],
    sub: [['\u00f8\u0304','\u022b'],['\u0233','\u01d6'],['y','\u00fc'],['\u00f8','\u00f6'],['j','y'],['\u03b8','th'],['\u00f0','dh'],['x','kh']],
    pn: [['-',''],['\u03b8','th'],['x','kh'],['j','y']],
    wn: [['-',''],['\u00f0','dh'],['\u0263','gh'],['\u03b8\u03b8','tth'],['xx','kkh'],['\u03b8','th'],['x','kh'],['j','y']],
    // West Woodish: as West Norteric, with the voiceless l and m (WW2) written lh, mh
    // Old Rillish: ɬ is written ł, r̥ is written rh; long vowels keep their macron
    ril: [['-',''],['\u026c','\u0142'],['r\u0325','rh'],['\u00f0','dh'],['\u0263','gh'],['\u03b8\u03b8','tth'],['xx','kkh'],['\u03b8','th'],['x','kh'],['j','y']],
    // Central Norteric: a slender consonant before \u0259 is written with i after it (hak\u0259n\u02b2\u0259s \u2192 hak\u0259ni\u0259s); before i and e it is not marked
    cn: [['-',''],['\u02b2\u0259','i\u0259'],['\u02b2',''],['\u03b8','th'],['x','kh'],['j','y']],
    inl: [['-',''],['\u02b2\u0259','i\u0259'],['\u02b2',''],['\u03b8','th'],['\u00f0','dh'],['\u0263','gh'],['x','kh'],['j','y']],
    gia: [['-',''],['t\u0283','tch'],['d\u0292','dj'],['\u02b2\u0259','i\u0259'],['\u02b2',''],['\u03b8','th'],['\u00f0','dh'],['\u0263','gh'],['x','kh'],['j','y'],['\u0283','sh'],['\u00e7','ch']],
    ewo: [['-',''],['\u02b2\u0259','i\u0259'],['\u02b2',''],['\u026c','lh'],['r\u0325','rh'],['m\u0325','mh'],['n\u0325','nh'],['\u00e7','ch'],['\u03b8','th'],['\u00f0','dh'],['\u0263','gh'],['x','kh'],['j','y']],
    eil: [['-',''],['\u02b2\u0259','i\u0259'],['\u02b2',''],['\u03b8','th'],['\u00f0','dh'],['\u0263','gh'],['x','kh'],['j','y'],['\u0283','sh'],['\u00e7','ch']],
    wil: [['-',''],['\u02b2\u0259','i\u0259'],['\u02b2',''],['\u03b8','th'],['\u00f0','dh'],['\u0263','gh'],['x','kh'],['j','y']],
    // East Coastal Norteric: as Central Norteric, with \u0283 sh, t\u0283 ch and d\u0292 j (written j only after the old j has become y); \u0159 stays \u0159
    // North-East Coastal Norteric: as East Coastal; the palatal stops \u0137, \u0123 stay as written
    nec: [['-',''],['\u02b2\u0259','i\u0259'],['\u02b2',''],['\u03b8','th'],['x','kh'],['j','y'],['t\u0283','ch'],['d\u0292','j'],['\u0283','sh']],
    // Old Winterish: the front rounded vowels y, \u0233 are written \u00fc, \u01d6 (before the old j becomes y); \u00f0 dh, \u0263 gh
    owi: [['-',''],['\u02b2\u0259','i\u0259'],['\u02b2',''],['\u0233','\u01d6'],['y','\u00fc'],['\u03b8','th'],['\u00f0','dh'],['\u0263','gh'],['x','kh'],['j','y']],
    ecn: [['-',''],['\u02b2\u0259','i\u0259'],['\u02b2',''],['\u03b8','th'],['x','kh'],['j','y'],['t\u0283','ch'],['d\u0292','j'],['\u0283','sh']],
    wwo: [['-',''],['\u026c','lh'],['m\u0325','mh'],['\u00f0','dh'],['\u0263','gh'],['\u03b8\u03b8','tth'],['xx','kkh'],['\u03b8','th'],['x','kh'],['j','y']],
    ow: [['-',''],['\u00f8\u0304','\u022b'],['\u0233','\u01d6'],['y','\u00fc'],['\u00f8','\u00f6'],['j','y'],['\u00f0','dh']],
    sal: [['-',''],['kh','x'],['\u00f8\u0304','\u022b'],['\u0233','\u01d6'],['y','\u00fc'],['\u00f8','\u00f6'],['j','y'],['\u03b8','th'],['\u00f0','dh'],['x','kh']],
    ork: [['-',''],['kh','x'],['xx','kkh'],['\u0283\u0283','ssh'],['\u00f0\u00f0','ddh'],['\u03b8\u03b8','tth'],['\u00f8\u0304','\u022b'],['\u0233','\u01d6'],['y','\u00fc'],['\u00f8','\u00f6'],['j','y'],['\u0283','sh'],['\u03b8','th'],['\u00f0','dh'],['x','kh']],
    ods: [['-',''],['kh','x'],['\u00f8\u0304','\u022b'],['\u0233','\u01d6'],['y','\u00fc'],['\u00f8','\u00f6'],['j','y'],['\u03b8','th'],['\u00f0','dh'],['x','kh']],
    har: [['-',''],['kh','x'],['\u00f8\u0304','\u022b'],['\u0233','\u01d6'],['y','\u00fc'],['\u00f8','\u00f6'],['j','y'],['\u0283','sh'],['\u03b8','th'],['\u00f0','dh'],['x','kh']],
    tyd: [['-',''],['kh','x'],['\u0251','\u00e2'],['\u026b','\u0142'],['\u03c7\u03c7','qqh'],['\u03c7','qh'],['\u025b','e'],['j','y'],['\u0283','sh'],['\u03b8','th'],['\u00f0','dh'],['xx','kkh'],['x','kh']],
    oe: [['-',''],['kh','h'],['\u00f8\u0304','\u022b'],['\u0233','\u01d6'],['y','\u00fc'],['\u00f8','\u00f6'],['j','y'],['\u03b8','th'],['\u00f0','dh']],
  };
  function romanWord(w, sys, suffix) {
    w = w.normalize('NFC');
    if (sys === 'gm') return w.replace(/=/g, '');
    if (sys === 'hv') return w;
    const cap = w[0] && w[0] !== w[0].toLowerCase();
    w = w.toLowerCase();
    // [\u0263]: g between vowels in Proto-Eldwykish and Proto-Wykish is romanised gh
    if (sys === 'pe' || sys === 'sal') w = w.replace(/-/g, '').normalize('NFD').replace(/([aeiouy\u00f8\u0304\u0303])g(?=[aeiouy\u00f8])/gu, '$1gh').normalize('NFC');
    if (sys === 'ork' || sys === 'okk') w = w.replace(/-/g, '').normalize('NFD').replace(/([aeiouy\u00f8\u00e6\u0304])g(?=[aeiouy\u00f8\u00e6])/gu, '$1gh').normalize('NFC');
    if (sys === 'tyd') w = w.replace(/-/g, '').normalize('NFD').replace(/([aeiouy\u00f8\u00e6\u0251\u025b\u0304])g(?=[aeiouy\u00f8\u00e6\u0251\u025b])/gu, '$1gh').normalize('NFC');
    // the reduced vowel [\u0259] is romanised \u0259, as in the IPA: in Proto-Orkish every short e but one in the stressed first syllable, in Old Orkish every short e
    if (sys === 'ork' || sys === 'okk' || sys === 'har' || sys === 'tyd') {
      w = w.normalize('NFD');
      const fv = (sys === 'ork' || sys === 'har' || sys === 'tyd') && !suffix ? w.search(/[aeiouy\u00f8\u00e6\u0251\u025b]/) : -1;
      w = w.replace(/e(?![\u0304i])/g, (m, i) => i === fv ? 'e' : '\u0259');
    }
    // Riverland Oldtongue: h after t, s, k, \u03b8 or x is written 'h, to keep it apart from th, sh and kh
    if (sys === 'riv' || sys === 'pot' || sys === 'epot') w = w.replace(/-/g, '').replace(/([tsk\u03b8x])h/g, "$1'h");
    for (const [a, b] of ROMAN[sys] || []) w = w.split(a).join(b);
    w = w.normalize('NFC');
    return cap ? w[0].toUpperCase() + w.slice(1) : w;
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
    roman: (text, lang) => mapWords(text, (w, sf) => romanWord(w, lang.writing.romanRules, sf)),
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
  const api = { finalClusterOk: w => { const m = w.replace(/[-+=]/g, '').match(/[^aeiouy\u00f8\u025b\u0254\u00e6\u0101\u0113\u012b\u014d\u016b\u0233\u0304\u0303]+$/u); return !m || finalOk([...m[0]]); }, tokenize, show, apply, spell, KINDS, syllables, writing, paradigm, hvIpa, finalClass };
  if (typeof module !== 'undefined') module.exports = api; else root.SoundEngine = api;
})(this);
