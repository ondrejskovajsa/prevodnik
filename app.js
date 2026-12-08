// Převodník souborů – vše běží v prohlížeči, nic se neodesílá.
const $ = (s) => document.querySelector(s);

const EXT_KIND = {
  heic: "heic", heif: "heic", svg: "svg",
  jpg: "image", jpeg: "image", jfif: "image", png: "image", webp: "image", gif: "image", bmp: "image", avif: "image", ico: "image",
  pdf: "pdf",
  mp3: "media", wav: "media", ogg: "media", oga: "media", opus: "media", m4a: "media", aac: "media", flac: "media", weba: "media",
  mp4: "media", m4v: "media", mov: "media", webm: "media", mkv: "media", "3gp": "media",
  csv: "csv", tsv: "csv", json: "json",
};
const TARGETS = {
  image: ["jpg", "png", "webp", "ico", "pdf"],
  heic: ["jpg", "png", "webp", "pdf"],
  svg: ["png", "jpg", "webp", "ico", "pdf"],
  pdf: ["jpg", "png", "txt"],
  media: ["mp3", "wav"],
  csv: ["json"],
  json: ["csv"],
};
const LABEL = { jpg: "JPG", png: "PNG", webp: "WebP", ico: "ICO (favicona)", pdf: "PDF", txt: "text (TXT)", mp3: "MP3", wav: "WAV", json: "JSON", csv: "CSV pro Excel" };
const MIME = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };
const KIND_NAME = { image: "obrázek", heic: "fotka HEIC", svg: "vektor SVG", pdf: "PDF", media: "zvuk / video", csv: "tabulka CSV", json: "JSON" };

const S = { items: [], results: [], used: new Set(), pref: null, busy: false };
let nextId = 1;

class UserError extends Error {}
const fail = (msg) => { throw new UserError(msg); };

const extOf = (name) => (name.match(/\.([^.]+)$/)?.[1] || "").toLowerCase();
const normExt = (e) => (e === "jpeg" || e === "jfif" ? "jpg" : e);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const baseName = (name) => name.replace(/\.[^.]+$/, "").trim().replace(/\s+/g, "-").replace(/[^\p{L}\p{N}_.-]+/gu, "").slice(0, 80) || "soubor";
const fmtSize = (b) => b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(0)} kB` : `${(b / 1048576).toLocaleString("cs-CZ", { maximumFractionDigits: 1 })} MB`;
const plural = (n, one, few, many) => `${n} ${n === 1 ? one : n > 1 && n < 5 ? few : many}`;
const tick = () => new Promise((r) => setTimeout(r, 0));

function kindOf(file) {
  const e = extOf(file.name), t = file.type || "";
  if (EXT_KIND[e]) return EXT_KIND[e];
  if (/^image\/hei[cf]/.test(t)) return "heic";
  if (t === "image/svg+xml") return "svg";
  if (t.startsWith("image/")) return "image";
  if (t === "application/pdf") return "pdf";
  if (t.startsWith("audio/") || t.startsWith("video/")) return "media";
  if (t === "text/csv") return "csv";
  if (t === "application/json") return "json";
  return null;
}
function targetsFor(it) {
  const list = TARGETS[it.kind];
  return it.kind === "image" ? list.filter((t) => t !== normExt(it.ext)) : list;
}
function defaultTarget(it) {
  const list = targetsFor(it);
  if (S.pref && list.includes(S.pref)) return S.pref;
  if (it.kind === "image") return normExt(it.ext) === "jpg" ? "png" : "jpg";
  return list[0];
}

/* ---------- přidávání souborů ---------- */
function addFiles(files) {
  const bad = [];
  for (const file of files) {
    const kind = kindOf(file);
    if (!kind) { bad.push(file.name); continue; }
    const it = { id: nextId++, file, kind, ext: extOf(file.name), state: "ready", p: 0, msg: "" };
    it.target = defaultTarget(it);
    if (kind === "image" || kind === "svg") it.thumb = URL.createObjectURL(file);
    S.items.push(it);
  }
  if (bad.length) toast(bad.length === 1 ? `${bad[0]}: tenhle typ souboru převodník neumí` : `${plural(bad.length, "soubor", "soubory", "souborů")} převodník neumí, přeskočeny`);
  render();
}

const drop = $("#drop"), pick = $("#pick");
pick.addEventListener("change", () => { addFiles([...pick.files]); pick.value = ""; });
drop.addEventListener("click", () => { pick.accept = ""; });
addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
addEventListener("dragleave", (e) => { if (!e.relatedTarget) drop.classList.remove("over"); });
addEventListener("drop", (e) => {
  e.preventDefault(); drop.classList.remove("over");
  if (e.dataTransfer?.files?.length) addFiles([...e.dataTransfer.files]);
});
addEventListener("paste", (e) => {
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) { e.preventDefault(); addFiles(files); }
});

document.querySelectorAll(".chip").forEach((chip) => chip.addEventListener("click", () => {
  document.querySelectorAll(".chip").forEach((c) => c.classList.toggle("on", c === chip));
  S.pref = chip.dataset.to;
  let changed = false;
  for (const it of S.items) {
    if (it.state !== "done" && targetsFor(it).includes(S.pref) && it.target !== S.pref) { it.target = S.pref; changed = true; }
  }
  if (changed) render();
  pick.accept = chip.dataset.accept;
  pick.click();
}));

/* ---------- vykreslení ---------- */
function stateHtml(it) {
  if (it.state === "busy") return `${Math.round(it.p * 100)} %<span class="bar" style="--p:${(it.p * 100).toFixed(1)}%"><i></i></span>`;
  if (it.state === "done") return "hotovo ✓";
  if (it.state === "err") return "chyba";
  return "";
}
function render() {
  const n = S.items.length;
  document.body.classList.toggle("has-files", n > 0);
  $("#work").hidden = n === 0;
  $("#dropTitle").textContent = n ? "Přidat další soubory" : "Přetáhněte soubory sem nebo klikněte";
  $("#list").innerHTML = S.items.map((it) => `
    <div class="row" data-id="${it.id}">
      <div class="thumb">${it.thumb ? `<img src="${it.thumb}" alt="">` : esc(it.ext || "?")}</div>
      <div class="name"><b title="${esc(it.file.name)}">${esc(it.file.name)}</b><small>${KIND_NAME[it.kind]} · ${fmtSize(it.file.size)}</small></div>
      <label class="to">na <select aria-label="Převést ${esc(it.file.name)} na">${targetsFor(it).map((t) => `<option value="${t}"${t === it.target ? " selected" : ""}>${LABEL[t]}</option>`).join("")}</select></label>
      <div class="state ${it.state === "done" ? "ok" : it.state === "err" ? "err" : ""}">${stateHtml(it)}</div>
      <button type="button" class="x" aria-label="Odebrat" title="Odebrat"${S.busy ? " disabled" : ""}>×</button>
      ${it.state === "err" ? `<p class="msg">${esc(it.msg)}</p>` : ""}
    </div>`).join("");
  updateOpts();
  updateGo();
}
function updRow(it) {
  const row = document.querySelector(`.row[data-id="${it.id}"]`);
  if (!row) return;
  const st = row.querySelector(".state");
  st.className = `state ${it.state === "done" ? "ok" : it.state === "err" ? "err" : ""}`;
  st.innerHTML = stateHtml(it);
}
function progress(it, p) { it.p = Math.max(0, Math.min(1, p)); updRow(it); }

$("#list").addEventListener("change", (e) => {
  const row = e.target.closest(".row"); if (!row) return;
  const it = S.items.find((x) => x.id === +row.dataset.id);
  it.target = e.target.value;
  if (it.state !== "busy") { it.state = "ready"; it.msg = ""; }
  render();
});
$("#list").addEventListener("click", (e) => {
  if (!e.target.closest(".x") || S.busy) return;
  const id = +e.target.closest(".row").dataset.id, it = S.items.find((x) => x.id === id);
  if (it.thumb) URL.revokeObjectURL(it.thumb);
  S.items = S.items.filter((x) => x !== it);
  render();
});

function updateOpts() {
  const todo = S.items.filter((it) => it.state !== "done");
  const f = new Set();
  const imgPdf = todo.filter((it) => it.target === "pdf" && it.kind !== "pdf").length;
  for (const it of todo) {
    if (it.target === "jpg" || it.target === "webp" || (it.target === "pdf" && it.kind !== "pdf")) f.add("jpg");
    if (it.kind === "pdf" && it.target !== "txt") f.add("pdfimg");
    if (it.target === "mp3") f.add("mp3");
  }
  if (imgPdf) f.add("pdf");
  if (imgPdf > 1) f.add("pdfmerge");
  let any = false;
  document.querySelectorAll("#opts [data-for]").forEach((el) => {
    const on = el.dataset.for.split(" ").some((k) => f.has(k));
    el.hidden = !on; any ||= on;
  });
  $("#opts").hidden = !any;
  $(".opts-none").hidden = true;
}
function updateGo() {
  const todo = S.items.filter((it) => it.state !== "done").length;
  const go = $("#go");
  go.disabled = S.busy || !todo;
  if (!S.busy) go.textContent = todo ? `Převést ${plural(todo, "soubor", "soubory", "souborů")}` : "Vše převedeno";
  $("#clear").disabled = S.busy;
}
$("#quality").addEventListener("input", (e) => { $("#qVal").innerHTML = `${e.target.value}&nbsp;%`; });
const quality = () => +$("#quality").value / 100;

$("#clear").addEventListener("click", () => {
  for (const it of S.items) if (it.thumb) URL.revokeObjectURL(it.thumb);
  for (const r of S.results) URL.revokeObjectURL(r.url);
  S.items = []; S.results = []; S.used.clear();
  renderResults(); render(); $("#status").textContent = "";
});

/* ---------- výsledky ---------- */
function uniq(name) {
  let n = name;
  for (let k = 2; S.used.has(n.toLowerCase()); k++) n = name.replace(/(\.\w+)?$/, (m) => `-${k}${m}`);
  S.used.add(n.toLowerCase());
  return n;
}
function addResult({ name, blob }) {
  name = uniq(name);
  S.results.push({ name, blob, url: URL.createObjectURL(blob) });
}
function renderResults() {
  $("#results").hidden = !S.results.length;
  $("#zipAll").hidden = S.results.length < 2;
  $("#out").innerHTML = S.results.map((r) => `<li><span title="${esc(r.name)}">${esc(r.name)}</span><small>${fmtSize(r.blob.size)}</small><a class="btn small ghost" href="${r.url}" download="${esc(r.name)}">Stáhnout</a></li>`).join("");
}
$("#zipAll").addEventListener("click", async () => {
  const btn = $("#zipAll"); btn.disabled = true; btn.textContent = "Balím…";
  const files = [];
  for (const r of S.results) files.push({ name: r.name, data: new Uint8Array(await r.blob.arrayBuffer()) });
  save(zip(files), "prevedene-soubory.zip");
  btn.disabled = false; btn.textContent = "Stáhnout vše (ZIP)";
});
function save(blob, name) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/* ---------- převod ---------- */
$("#go").addEventListener("click", async () => {
  const todo = S.items.filter((it) => it.state !== "done");
  if (!todo.length || S.busy) return;
  S.busy = true;
  for (const it of todo) { it.state = "ready"; it.msg = ""; it.p = 0; }
  render();
  const before = S.results.length;
  const imgPdf = todo.filter((it) => it.target === "pdf" && it.kind !== "pdf");
  const merged = $("#merge").checked && imgPdf.length > 1 ? imgPdf : [];
  let i = 0;
  for (const it of todo) {
    if (merged.includes(it)) continue;
    $("#go").textContent = `Převádím ${++i}/${todo.length - merged.length + (merged.length ? 1 : 0)}…`;
    await run(it, () => convert(it));
  }
  if (merged.length) {
    $("#go").textContent = `Skládám PDF…`;
    const pages = [];
    for (const it of merged) {
      await run(it, async () => { pages.push(await jpegPage(await loadImage(it))); return []; });
    }
    if (pages.length) addResult({ name: `${baseName(merged[0].file.name)}${pages.length > 1 ? `-a-dalsi-${pages.length - 1}` : ""}.pdf`, blob: makePdf(pages) });
  }
  S.busy = false;
  render(); renderResults();
  const made = S.results.length - before, errs = todo.filter((it) => it.state === "err").length;
  $("#status").textContent = errs ? `${plural(errs, "soubor se nepodařilo", "soubory se nepodařilo", "souborů se nepodařilo")} převést, důvod je u nich.` : "";
  if (made) {
    toast(`Hotovo: ${plural(made, "soubor", "soubory", "souborů")} ke stažení`);
    $("#results").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
});

async function run(it, fn) {
  it.state = "busy"; progress(it, 0);
  try {
    const outs = await fn();
    for (const o of outs) addResult(o);
    it.state = "done";
  } catch (e) {
    console.error(it.file.name, e);
    it.state = "err";
    it.msg = e instanceof UserError ? e.message : "Soubor se nepodařilo převést. Možná je poškozený nebo v nepodporované variantě formátu.";
  }
  updRow(it);
  renderResults();
}

function convert(it) {
  if (it.kind === "pdf") return fromPdf(it);
  if (it.kind === "media") return fromMedia(it);
  if (it.kind === "csv") return csvToJson(it);
  if (it.kind === "json") return jsonToCsv(it);
  return fromImage(it);
}

/* ---------- obrázky ---------- */
function imgFromBlob(blob) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(blob), img = new Image();
    img.onload = () => { res(img); setTimeout(() => URL.revokeObjectURL(url), 1000); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("decode")); };
    img.src = url;
  });
}
async function loadImage(it) {
  const f = it.file;
  try {
    if (it.kind === "svg") {
      const img = await imgFromBlob(f);
      let w = img.naturalWidth || 1024, h = img.naturalHeight || 1024;
      const s = Math.max(1, 2048 / Math.max(w, h));
      return { src: img, w: Math.round(w * s), h: Math.round(h * s) };
    }
    if (it.kind === "heic") {
      let bmp;
      try { bmp = await createImageBitmap(f); } catch {
        progress(it, 0.1);
        const { heicTo } = await import("./lib/heic-to.min.js");
        bmp = await heicTo({ blob: f, type: "bitmap" });
      }
      return { src: bmp, w: bmp.width, h: bmp.height };
    }
    try {
      const bmp = await createImageBitmap(f, { imageOrientation: "from-image" });
      return { src: bmp, w: bmp.width, h: bmp.height };
    } catch {
      const img = await imgFromBlob(f);
      return { src: img, w: img.naturalWidth, h: img.naturalHeight };
    }
  } catch (e) {
    console.error(e);
    fail(it.kind === "heic" ? "Fotku HEIC se nepodařilo přečíst. Možná je poškozená nebo v neobvyklé variantě." : "Obrázek se nepodařilo načíst. Je soubor v pořádku?");
  }
}
function toCanvas({ src, w, h }, bg) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
  g.imageSmoothingQuality = "high";
  g.drawImage(src, 0, 0, w, h);
  return c;
}
function canvasBlob(c, type, q) {
  return new Promise((res, rej) => c.toBlob((b) => {
    if (!b) return rej(new UserError("Obrázek je na prohlížeč příliš velký."));
    if (b.type !== type) return rej(new UserError(`Váš prohlížeč neumí ukládat ${type.split("/")[1].toUpperCase()}. Zkuste Chrome, Edge nebo Firefox.`));
    res(b);
  }, type, q));
}
async function fromImage(it) {
  const img = await loadImage(it);
  progress(it, 0.5);
  const base = baseName(it.file.name), t = it.target;
  try {
    if (t === "ico") return [{ name: `${base}.ico`, blob: await makeIco(img) }];
    if (t === "pdf") return [{ name: `${base}.pdf`, blob: makePdf([await jpegPage(img)]) }];
    const blob = await canvasBlob(toCanvas(img, t === "jpg" ? "#fff" : null), MIME[t], quality());
    return [{ name: `${base}.${t}`, blob }];
  } finally { img.src.close?.(); }
}
async function jpegPage(img) {
  const blob = await canvasBlob(toCanvas(img, "#fff"), "image/jpeg", quality());
  img.src.close?.();
  return { jpeg: new Uint8Array(await blob.arrayBuffer()), w: img.w, h: img.h };
}

// zmenšování po polovinách, aby malé ikony nebyly zubaté
function shrink(src, w, h, tw, th) {
  let cur = src, cw = w, ch = h;
  while (cw / 2 >= tw && ch / 2 >= th) {
    const c = document.createElement("canvas");
    c.width = Math.round(cw / 2); c.height = Math.round(ch / 2);
    const g = c.getContext("2d"); g.imageSmoothingQuality = "high";
    g.drawImage(cur, 0, 0, c.width, c.height);
    cur = c; cw = c.width; ch = c.height;
  }
  return cur;
}
async function makeIco(img) {
  const sizes = [16, 32, 48, 64, 128, 256], pngs = [];
  for (const s of sizes) {
    const k = s / Math.max(img.w, img.h), tw = Math.max(1, Math.round(img.w * k)), th = Math.max(1, Math.round(img.h * k));
    const c = document.createElement("canvas"); c.width = c.height = s;
    const g = c.getContext("2d"); g.imageSmoothingQuality = "high";
    g.drawImage(shrink(img.src, img.w, img.h, tw, th), (s - tw) / 2, (s - th) / 2, tw, th);
    pngs.push(new Uint8Array(await (await canvasBlob(c, "image/png")).arrayBuffer()));
  }
  const head = new DataView(new ArrayBuffer(6 + 16 * sizes.length));
  head.setUint16(2, 1, true); head.setUint16(4, sizes.length, true);
  let off = head.byteLength;
  sizes.forEach((s, i) => {
    const o = 6 + 16 * i;
    head.setUint8(o, s >= 256 ? 0 : s); head.setUint8(o + 1, s >= 256 ? 0 : s);
    head.setUint16(o + 4, 1, true); head.setUint16(o + 6, 32, true);
    head.setUint32(o + 8, pngs[i].length, true); head.setUint32(o + 12, off, true);
    off += pngs[i].length;
  });
  return new Blob([head, ...pngs], { type: "image/x-icon" });
}

// Minimální PDF: každá stránka = jeden JPEG (DCTDecode)
function makePdf(pages) {
  const mode = $("#page").value, enc = new TextEncoder(), parts = [], offs = [];
  let len = 0;
  const push = (x) => { const b = typeof x === "string" ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (n, body) => { offs[n] = len; push(`${n} 0 obj\n`); for (const b of [].concat(body)) push(b); push("\nendobj\n"); };
  const f = (x) => +x.toFixed(2);
  push(new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10, 37, 226, 227, 207, 211, 10])); // %PDF-1.4 + binární značka
  const N = pages.length;
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + 3 * i} 0 R`).join(" ")}] /Count ${N} >>`);
  pages.forEach((p, i) => {
    const pg = 3 + 3 * i;
    let W, H, x, y, dw, dh;
    if (mode === "img") {
      const k = Math.min(0.75, 14400 / Math.max(p.w, p.h));
      W = dw = p.w * k; H = dh = p.h * k; x = y = 0;
    } else {
      [W, H] = p.w > p.h ? [841.89, 595.28] : [595.28, 841.89];
      const m = 28, k = Math.min((W - 2 * m) / p.w, (H - 2 * m) / p.h, 1);
      dw = p.w * k; dh = p.h * k; x = (W - dw) / 2; y = (H - dh) / 2;
    }
    obj(pg, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(W)} ${f(H)}] /Resources << /XObject << /Im0 ${pg + 2} 0 R >> >> /Contents ${pg + 1} 0 R >>`);
    const cs = `q ${f(dw)} 0 0 ${f(dh)} ${f(x)} ${f(y)} cm /Im0 Do Q`;
    obj(pg + 1, [`<< /Length ${cs.length} >>\nstream\n`, cs, "\nendstream"]);
    obj(pg + 2, [`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`, p.jpeg, "\nendstream"]);
  });
  const total = 3 + 3 * N, xref = len;
  push(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let n = 1; n < total; n++) push(`${String(offs[n]).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}

/* ---------- PDF ---------- */
let pdfjsP;
function getPdfjs() {
  return (pdfjsP ??= import("./lib/pdfjs/pdf.min.mjs").then((m) => {
    m.GlobalWorkerOptions.workerSrc = new URL("lib/pdfjs/pdf.worker.min.mjs", location.href).href;
    return m;
  }));
}
async function fromPdf(it) {
  const pdfjs = await getPdfjs();
  const u = (p) => new URL(`lib/pdfjs/${p}/`, location.href).href;
  let doc, task;
  try {
    task = pdfjs.getDocument({
      data: new Uint8Array(await it.file.arrayBuffer()),
      cMapUrl: u("cmaps"), cMapPacked: true, standardFontDataUrl: u("standard_fonts"), wasmUrl: u("wasm"), iccUrl: u("iccs"),
      isEvalSupported: false,
    });
    doc = await task.promise;
  } catch (e) {
    console.error(e);
    fail(e?.name === "PasswordException" ? "PDF je zamčené heslem, převodník ho neotevře." : "Soubor se nepodařilo otevřít jako PDF. Možná je poškozený.");
  }
  const n = doc.numPages, base = baseName(it.file.name), t = it.target, out = [];
  const w = Math.max(2, String(n).length), pad = (i) => String(i).padStart(w, "0");
  try {
    if (t === "txt") {
      let text = "";
      for (let i = 1; i <= n; i++) {
        const tc = await (await doc.getPage(i)).getTextContent();
        text += tc.items.map((x) => (x.str ?? "") + (x.hasEOL ? "\n" : "")).join("") + "\n\n";
        progress(it, i / n);
      }
      if (!text.trim()) fail("V tomhle PDF není žádný text, nejspíš je to sken. Převeďte ho raději na JPG.");
      return [{ name: `${base}.txt`, blob: new Blob(["﻿" + text.trim().replace(/[ \t]+\n/g, "\n") + "\n"], { type: "text/plain;charset=utf-8" }) }];
    }
    const dpi = +$("#dpi").value;
    for (let i = 1; i <= n; i++) {
      const page = await doc.getPage(i);
      let scale = dpi / 72, vp = page.getViewport({ scale });
      const maxPx = 36e6;
      if (vp.width * vp.height > maxPx) { scale *= Math.sqrt(maxPx / (vp.width * vp.height)); vp = page.getViewport({ scale }); }
      const c = document.createElement("canvas");
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      const g = c.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: g, viewport: vp }).promise;
      const blob = await canvasBlob(c, MIME[t], quality());
      out.push({ name: n === 1 ? `${base}.${t}` : `${base}-strana-${pad(i)}.${t}`, blob });
      c.width = c.height = 0;
      page.cleanup();
      progress(it, i / n);
    }
    return out;
  } finally { task.destroy(); }
}

/* ---------- zvuk a video ---------- */
async function fromMedia(it) {
  if (it.file.size > 1.5 * 1024 ** 3) fail("Soubor je moc velký (přes 1,5 GB), prohlížeč by ho nezvládl načíst do paměti.");
  const buf = await it.file.arrayBuffer();
  progress(it, 0.03);
  let audio;
  try {
    const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    audio = await new Ctx(2, 1, 44100).decodeAudioData(buf);
  } catch (e) {
    console.error(e);
    fail("Zvuk z tohohle souboru prohlížeč neumí přečíst, nebo soubor žádný zvuk nemá. Zkuste Chrome nebo Edge.");
  }
  progress(it, 0.1);
  const ch = Math.min(2, audio.numberOfChannels), sr = audio.sampleRate, n = audio.length;
  const data = [audio.getChannelData(0), audio.getChannelData(ch - 1)];
  const base = baseName(it.file.name);
  const s16 = (x) => (x < -1 ? -32768 : x > 1 ? 32767 : x < 0 ? x * 32768 : x * 32767);

  if (it.target === "wav") {
    const bytes = n * ch * 2, v = new DataView(new ArrayBuffer(44 + bytes));
    const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, "RIFF"); v.setUint32(4, 36 + bytes, true); str(8, "WAVE"); str(12, "fmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, sr, true);
    v.setUint32(28, sr * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true);
    str(36, "data"); v.setUint32(40, bytes, true);
    const pcm = new Int16Array(v.buffer, 44);
    for (let i = 0, o = 0; i < n; i++) for (let c = 0; c < ch; c++) pcm[o++] = s16(data[c][i]);
    return [{ name: `${base}.wav`, blob: new Blob([v.buffer], { type: "audio/wav" }) }];
  }

  const { Mp3Encoder } = await import("./lib/lamejs.js");
  const enc = new Mp3Encoder(ch, sr, +$("#kbps").value);
  const BLOCK = 1152 * 32, L = new Int16Array(BLOCK), R = new Int16Array(BLOCK), parts = [];
  let last = performance.now();
  for (let i = 0; i < n; i += BLOCK) {
    const len = Math.min(BLOCK, n - i);
    for (let k = 0; k < len; k++) { L[k] = s16(data[0][i + k]); R[k] = s16(data[1][i + k]); }
    const l = len === BLOCK ? L : L.subarray(0, len), r = len === BLOCK ? R : R.subarray(0, len);
    const mp3 = ch === 2 ? enc.encodeBuffer(l, r) : enc.encodeBuffer(l);
    if (mp3.length) parts.push(new Uint8Array(mp3));
    if (performance.now() - last > 120) { progress(it, 0.1 + 0.9 * (i / n)); await tick(); last = performance.now(); }
  }
  const end = enc.flush();
  if (end.length) parts.push(new Uint8Array(end));
  return [{ name: `${base}.mp3`, blob: new Blob(parts, { type: "audio/mpeg" }) }];
}

/* ---------- tabulky ---------- */
async function readText(file) {
  const buf = await file.arrayBuffer();
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); }
  catch { return new TextDecoder("windows-1250").decode(buf); } // CSV z českého Excelu
}
function parseCsv(text) {
  text = text.replace(/^﻿/, "");
  const first = text.slice(0, text.search(/\r?\n|$/));
  const count = (d) => { let q = false, c = 0; for (const ch of first) { if (ch === '"') q = !q; else if (ch === d && !q) c++; } return c; };
  const delim = [",", ";", "\t", "|"].map((d) => [d, count(d)]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"' && cell === "") q = true;
    else if (ch === delim) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}
async function csvToJson(it) {
  const rows = parseCsv(await readText(it.file));
  if (rows.length < 1) fail("Tabulka je prázdná.");
  const seen = new Set();
  const head = rows[0].map((h, i) => {
    let k = h.trim() || `sloupec${i + 1}`;
    for (let n = 2; seen.has(k); n++) k = `${h.trim() || "sloupec"}_${n}`;
    seen.add(k); return k;
  });
  const val = (s) => (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(s) && s.length < 16 ? Number(s) : s);
  const data = rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, val(r[i] ?? "")])));
  return [{ name: `${baseName(it.file.name)}.json`, blob: new Blob([JSON.stringify(data, null, 2) + "\n"], { type: "application/json" }) }];
}
async function jsonToCsv(it) {
  let data;
  try { data = JSON.parse((await readText(it.file)).replace(/^﻿/, "")); } catch { fail("Soubor není platný JSON."); }
  if (!Array.isArray(data)) {
    const keys = data && typeof data === "object" ? Object.keys(data) : [];
    data = keys.length === 1 && Array.isArray(data[keys[0]]) ? data[keys[0]] : [data];
  }
  const flat = (o, pre = "", out = {}) => {
    for (const [k, v] of Object.entries(o)) {
      if (v && typeof v === "object" && !Array.isArray(v)) flat(v, `${pre}${k}.`, out);
      else out[pre + k] = v;
    }
    return out;
  };
  const rows = data.map((r) => (r && typeof r === "object" && !Array.isArray(r) ? flat(r) : { hodnota: r }));
  const cols = [...new Set(rows.flatMap(Object.keys))];
  const cell = (v) => {
    const s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [cols.map(cell).join(";"), ...rows.map((r) => cols.map((c) => cell(r[c])).join(";"))].join("\r\n");
  return [{ name: `${baseName(it.file.name)}.csv`, blob: new Blob(["﻿" + csv + "\r\n"], { type: "text/csv;charset=utf-8" }) }];
}

/* ---------- ZIP bez komprese ---------- */
const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (d) => { let c = 0xffffffff; for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  const now = new Date(), time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  let off = 0;
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data), h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
    h.setUint16(10, time, true); h.setUint16(12, date, true); h.setUint32(14, crc, true); h.setUint32(18, f.data.length, true); h.setUint32(22, f.data.length, true);
    h.setUint16(26, name.length, true);
    parts.push(h, name, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint16(12, time, true); c.setUint16(14, date, true); c.setUint32(16, crc, true); c.setUint32(20, f.data.length, true); c.setUint32(24, f.data.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    central.push(c, name);
    off += 30 + name.length + f.data.length;
  }
  const cSize = central.reduce((s, p) => s + p.byteLength, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cSize, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, e], { type: "application/zip" });
}

let tt;
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(tt); tt = setTimeout(() => t.classList.remove("on"), 2600); }
