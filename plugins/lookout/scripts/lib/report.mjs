import { SEVERITIES } from './analyze.mjs';

const nf = new Intl.NumberFormat('tr-TR');
const duration = (ms) => (ms < 60000 ? `${Math.round(ms / 1000)} sn` : `${Math.floor(ms / 60000)} dk ${Math.round((ms % 60000) / 1000)} sn`);
const stamp = (d) => d.toLocaleString('tr-TR', { dateStyle: 'long', timeStyle: 'short' });
const clock = (iso) => (iso ? new Date(iso).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '?');
const statusText = (g) => (g.status === 'devam' ? `${g.since} tarihinden beri` : g.status);
const tags = (g) => [statusText(g), g.intermittent && 'aralıklı', g.spike && `${g.spike} kat arttı`].filter(Boolean);

/** Taramanın neyi kapsamadığını söyleyen satırlar. "Sorun yok" ile "bakılamadı" karışmasın. */
export function coverage(d) {
  const out = [];
  const { ui, logs } = d;
  if (ui && !ui.ok) out.push(ui.reason === 'oturum' ? `Ekranlara bakılamadı, giriş gerekiyor. ${ui.message}` : `Ekranlara bakılamadı. ${ui.message}`);
  if (ui?.aborted) out.push(`Ekran taraması yarıda kesildi: ${ui.aborted}.`);
  if (ui?.skipped?.length) out.push(`${ui.skipped.length} ekrana süre yetmedi, sonraki kontrolde ilk sırada: ${short(ui.skipped, 6)}`);
  if (ui?.unresolved?.length) out.push(`${ui.unresolved.length} detay ekranı için örnek kayıt bulunamadı: ${short(ui.unresolved, 6)}`);
  if (ui?.unknown?.length) out.push(`Listede olmayan ${ui.unknown.length} adrese bakılmadı: ${short(ui.unknown, 6)}`);
  const guarded = [...new Set((ui?.results ?? []).flatMap((r) => r.guarded ?? []))];
  if (guarded.length) out.push(`Düğmeye basınca giden ${guarded.length} istek veri değiştirebilir diye engellendi, arkasındaki pencere açılmamış ya da eksik olabilir: ${short(guarded, 6)}. Yalnız okuyorsa ayardaki allowUrls listesine ekle.`);
  if (d.routesChanged) out.push('Yönlendirme dosyaları değişmiş, menüde görünmeyen yeni ekran olabilir.');
  if (logs && !logs.sources.length) out.push('Log kaynağı tanımlı değil, loglara bakılmadı.');
  if (logs?.groups.length >= 200) out.push('Logda 200\'den fazla farklı sorun var, yalnız en sık görülen 200 tanesi alındı.');
  for (const s of logs?.sources ?? []) {
    if (!s.ok) out.push(`"${s.name}" logu okunamadı: ${s.error}`);
    else if (!s.inWindow && !s.untimed) out.push(`"${s.name}" logunda bu aralıkta hiç kayıt yok. Kaynak doğru mu?`);
    if (s.truncated) out.push(`"${s.name}" logu çok büyük, yalnız son kısmı okundu.`);
  }
  return out;
}

const short = (list, n) => list.slice(0, n).join(', ') + (list.length > n ? ` (+${list.length - n})` : '');

function headline(d) {
  const parts = [];
  if (d.ui?.ok) parts.push(`${d.ui.results.length}/${d.screenCount} ekran, ${d.ui.results.reduce((n, r) => n + r.tabs.length, 0)} sekme, ${d.ui.results.reduce((n, r) => n + (r.windows ?? 0), 0)} detay penceresi`);
  for (const s of d.logs?.sources ?? []) if (s.ok) parts.push(`${s.name}: ${nf.format(s.inWindow + s.untimed)} log kaydı`);
  parts.push(duration(d.durationMs));
  return parts.join(' · ');
}

const counts = (d) => SEVERITIES.map((s) => [s, d.groups.filter((g) => g.severity === s).length]);

const setupLine = (s) => (s.left
  ? `Kurulum sürüyor: ${s.total} ekranın ${s.total - s.left} tanesinin detaylarına inildi. Kalan ${s.left} ekrana sonraki çalıştırmalarda ${s.chunk}'er ${s.chunk}'er bakılacak.`
  : `Kurulum bitti: ${s.total} ekranın hepsinin detaylarına inildi.`);

const skippedLine = (n) => `Bugün daha önce bakılan ${n} ekrana yeniden bakılmadı; onların bulguları günün önceki raporunda. Hepsine baştan bakmak için: --all`;

/** Claude'un okuyacağı kısa özet. */
export function renderSummary(d) {
  const L = [`# Lookout: ${d.project} (${d.env})`, `${stamp(d.now)} · ${headline(d)}`];
  if (d.logs) L.push(`Log aralığı: ${clock(d.since)} ile ${clock(d.now)} arası`);
  L.push(`Bulgu: ${counts(d).map(([s, n]) => `${n} ${s}`).join(', ')} · ${d.groups.filter((g) => g.status === 'yeni').length} yeni · ${d.fixed.length} çözülmüş${d.silenced.length ? ` · ${d.silenced.length} susturulmuş` : ''}`);
  if (d.skippedToday) L.push(skippedLine(d.skippedToday));
  if (d.setup) L.push(setupLine(d.setup));
  if (d.added?.length) L.push('', `## Listeye eklenen yeni ekranlar (${d.added.length})`, ...d.added.slice(0, 30).map((s) => `- ${s.path} (${s.name})`), ...(d.added.length > 30 ? [`- ve ${d.added.length - 30} ekran daha, tamamı rapor.html içinde`] : []));
  const cov = coverage(d);
  if (cov.length) L.push('', '## Bakılamayanlar ve uyarılar', ...cov.map((c) => `- ${c}`));

  for (const sev of SEVERITIES) {
    const gs = d.groups.filter((g) => g.severity === sev);
    if (!gs.length) continue;
    L.push('', `## ${sev[0].toLocaleUpperCase('tr') + sev.slice(1)} (${gs.length})`);
    const limit = sev === 'düşük' ? 12 : 30;
    for (const g of gs.slice(0, limit)) {
      L.push(`#${g.no} [${tags(g).join(', ')}] ${g.title} {${g.kind}, id ${g.id}}`);
      if (g.area === 'log') {
        const l = g.log;
        L.push(`   ${l.count} kez, ${clock(l.first)} ile ${clock(l.last)} arası, kaynak ${l.source}${l.repo ? ` (${l.repo})` : ''}${l.frame ? `, kod ${l.frame}` : ''}${l.maxMs ? `, en uzun ${nf.format(l.maxMs)} ms` : ''}`);
        if (sev !== 'düşük') L.push(...l.sample.split('\n').slice(0, 3).map((x) => `   | ${x.trim().slice(0, 180)}`));
      } else {
        L.push(`   ${g.screens.length} ekran: ${short(g.screens, 5)}`);
        const seen = new Set([g.title]);
        for (const i of g.items) {
          if (seen.size > (sev === 'düşük' ? 2 : 4)) break;
          const line = i.tab ? `${i.detail} [${i.tab}]` : i.detail;
          if (seen.has(line)) continue;
          seen.add(line);
          L.push(`   - ${i.screen}${i.tab ? ` [${i.layer ? 'detay' : 'sekme'} ${i.tab}]` : ''}: ${i.detail}${i.el ? ` · ${i.el}` : ''}${i.evidence ? ` · ${i.evidence}` : ''}`);
        }
        const trace = g.items.find((i) => i.api?.trace)?.api;
        if (trace) L.push(`   istek no ${trace.trace}, ${clock(trace.at)}`);
        if (g.logNos.length) L.push(`   log karşılığı: ${g.logNos.map((n) => '#' + n).join(', ')}`);
      }
    }
    if (gs.length > limit) L.push(`(+${gs.length - limit} bulgu daha, rapor.json içinde)`);
  }
  if (d.fixed.length) L.push('', '## Düzelmiş', ...d.fixed.slice(0, 15).map((f) => `- ${f.title}${f.screens.length ? ` (${short(f.screens, 3)})` : ''}`));
  const shots = d.partial ? (d.ui?.results ?? []).flatMap((r) => r.shots) : [];
  if (shots.length) L.push('', '## Görüntüler', ...shots.slice(0, 40).map((s) => `- ekran/${s}`));
  if (d.visual) L.push('', '## Göz kontrolü', `Resimler: ${d.visual.files.join(', ') || 'yok'}`, ...(d.visual.changed.length ? [`Görünümü önceki kontrole göre değişen: ${d.visual.changed.join(', ')}`] : []));
  return L.join('\n') + '\n';
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function card(d, g) {
  const rows = g.area === 'ekran'
    ? g.items.slice(0, 40).map((i) => `<tr><td><a href="${esc(d.baseUrl + (d.sampleOf[i.screen] ?? i.screen))}">${esc(i.name)}</a>${i.tab ? `<small>${i.layer ? 'Detay' : 'Sekme'}: ${esc(i.tab)}</small>` : ''}<small>${esc(i.screen)}</small></td><td>${esc(i.detail)}${i.el ? `<small><code>${esc(i.el)}</code></small>` : ''}${i.api?.trace ? `<small>İstek no ${esc(i.api.trace)}</small>` : ''}</td><td>${i.evidence ? `<a href="${esc(i.evidence)}"><img loading="lazy" src="${esc(i.evidence)}" alt="Kanıt: ${esc(i.name)}"></a>` : ''}</td></tr>`).join('')
    : '';
  const where = g.area === 'ekran' ? `${g.screens.length} ekran` : `${nf.format(g.log.count)} kez`;
  const links = g.logNos.map((n) => `<a href="#b${n}">Log #${n}</a>`).join(' ');
  return `<details class="b" id="b${g.no}" data-s="${g.severity}" data-a="${g.area}" data-d="${g.status}"${g.severity === 'kritik' ? ' open' : ''}>
<summary><span class="no">${g.no}</span><span class="t">${esc(g.title)}</span><span class="m">${tags(g).map(esc).join(', ')}</span><span class="n">${where}</span></summary>
<div class="i">${links ? `<p>Bağlantılı kayıt: ${links}</p>` : ''}${g.area === 'ekran'
    ? `<div class="w"><table>${rows}</table></div>${g.items.length > 40 ? `<p>${g.items.length - 40} satır daha rapor.json içinde.</p>` : ''}`
    : `<p>${esc(g.log.source)} · ${clock(g.log.first)} ile ${clock(g.log.last)} arası${g.log.frame ? ` · <code>${esc(g.log.frame)}</code>` : ''}${g.log.maxMs ? ` · en uzun ${nf.format(g.log.maxMs)} ms` : ''}</p><pre>${esc(g.log.sample)}</pre>`}
<p class="id">Susturmak için kimlik: <code>${g.id}</code></p></div></details>`;
}

/** İnsanların açacağı rapor. Tek dosya, dış kaynak yok. */
export function renderHtml(d) {
  const cov = coverage(d);
  const slow = [...(d.ui?.results ?? [])].filter((r) => r.loadMs).sort((a, b) => b.loadMs - a.loadMs).slice(0, 10);
  const section = (sev) => {
    const gs = d.groups.filter((g) => g.severity === sev);
    return gs.length ? `<section data-sec><h2 class="${sev}">${sev[0].toLocaleUpperCase('tr') + sev.slice(1)} <span>${gs.length}</span></h2>${gs.map((g) => card(d, g)).join('')}</section>` : '';
  };
  return `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Lookout: ${esc(d.project)}</title><style>
:root{color-scheme:light dark;--bg:#fbfbfa;--fg:#1c1e21;--mut:#5d636b;--line:#dcdee2;--card:#fff;--kritik:#b3122a;--yüksek:#a84a00;--orta:#75610a;--düşük:#4a5f78;--tasarım:#2b6a55}
@media(prefers-color-scheme:dark){:root{--bg:#16181b;--fg:#e7e9ec;--mut:#a0a6af;--line:#33373d;--card:#1d2024;--kritik:#ff7b8b;--yüksek:#ffa45c;--orta:#e0c65a;--düşük:#9db6d3;--tasarım:#7fd0b3}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,sans-serif}main{max-width:1080px;margin:0 auto;padding:32px 20px 80px}
h1{font-size:26px;line-height:1.2;margin:0 0 4px}h2{font-size:17px;margin:32px 0 8px}h2 span{color:var(--mut);font-weight:400}h2.kritik{color:var(--kritik)}h2.yüksek{color:var(--yüksek)}h2.orta{color:var(--orta)}h2.düşük{color:var(--düşük)}h2.tasarım{color:var(--tasarım)}
.sub{color:var(--mut);margin:0}a{color:inherit}code,pre{font:13px/1.45 ui-monospace,Consolas,monospace}
.f{display:flex;flex-wrap:wrap;gap:8px;margin:20px 0 0}.f button{font:inherit;color:inherit;background:var(--card);border:1px solid var(--line);border-radius:6px;padding:6px 12px;cursor:pointer}.f button[aria-pressed=true]{background:var(--fg);color:var(--bg);border-color:var(--fg)}
.u{margin:20px 0 0;padding:12px 16px 12px 32px;background:var(--card);border:1px solid var(--line);border-radius:8px}
.b{background:var(--card);border:1px solid var(--line);border-radius:8px;margin:0 0 8px}.b summary{display:grid;grid-template-columns:32px 1fr auto 80px;gap:12px;padding:10px 14px;cursor:pointer;list-style:none;align-items:baseline}.b summary::-webkit-details-marker{display:none}
.no,.n,.m{color:var(--mut);font-variant-numeric:tabular-nums}.n{text-align:right}.t{font-weight:600;overflow-wrap:anywhere}.i{padding:0 14px 12px;border-top:1px solid var(--line)}.id{color:var(--mut);font-size:13px;margin:8px 0 0}
.w{overflow-x:auto}table{border-collapse:collapse;width:100%}td{padding:8px 12px 8px 0;border-bottom:1px solid var(--line);vertical-align:top;overflow-wrap:anywhere}td small{display:block;color:var(--mut)}td img{width:200px;border:1px solid var(--line);border-radius:4px;display:block}td.r{text-align:right;white-space:nowrap}
pre{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--bg);padding:10px;border-radius:6px;max-height:320px;overflow:auto}.g img{max-width:100%;border:1px solid var(--line);border-radius:6px;margin:0 0 12px}
@media(max-width:640px){.b summary{grid-template-columns:28px 1fr auto}.m{display:none}}
</style></head><body><main>
<h1>${esc(d.project)}: günlük kontrol</h1><p class="sub">${stamp(d.now)} · ${esc(d.env)} ortamı · ${esc(headline(d))}</p>
<div class="f" role="group" aria-label="Bulguları süz"><button aria-pressed="true" data-f="">Tümü ${d.groups.length}</button><button aria-pressed="false" data-f="d:yeni">Yeni ${d.groups.filter((g) => g.status === 'yeni').length}</button><button aria-pressed="false" data-f="a:ekran">Ekran ${d.groups.filter((g) => g.area === 'ekran').length}</button><button aria-pressed="false" data-f="a:log">Log ${d.groups.filter((g) => g.area === 'log').length}</button></div>
${d.skippedToday ? `<p>${esc(skippedLine(d.skippedToday))}</p>` : ''}
${d.setup ? `<p>${esc(setupLine(d.setup))}</p>` : ''}
${cov.length ? `<ul class="u">${cov.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
${d.added?.length ? `<h2>Listeye eklenen yeni ekranlar <span>${d.added.length}</span></h2><ul>${d.added.map((s) => `<li>${esc(s.name)} <code>${esc(s.path)}</code></li>`).join('')}</ul>` : ''}
${d.groups.length ? SEVERITIES.map(section).join('') : '<h2>Sorun bulunmadı</h2>'}
${d.fixed.length ? `<h2>Düzelmiş <span>${d.fixed.length}</span></h2><ul>${d.fixed.map((f) => `<li>${esc(f.title)}</li>`).join('')}</ul>` : ''}
${slow.length ? `<h2>En yavaş açılan ekranlar</h2><div class="w"><table>${slow.map((r) => `<tr><td>${esc(r.name)}<small>${esc(r.path)}</small></td><td class="r">${(r.loadMs / 1000).toFixed(1).replace('.', ',')} sn</td></tr>`).join('')}</table></div>` : ''}
${d.visual?.files.length ? `<h2>Bugün gözle bakılan ekranlar</h2><div class="g">${d.visual.files.map((f) => `<img loading="lazy" src="${esc(f)}" alt="Ekran önizlemeleri">`).join('')}</div>` : ''}
</main><script>
document.querySelector('.f').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
document.querySelectorAll('.f button').forEach(x=>x.setAttribute('aria-pressed',x===b));const[k,v]=b.dataset.f.split(':');
document.querySelectorAll('.b').forEach(x=>x.hidden=!!v&&x.dataset[k]!==v);
document.querySelectorAll('[data-sec]').forEach(s=>s.hidden=!s.querySelector('.b:not([hidden])'))});
</script></body></html>`;
}
