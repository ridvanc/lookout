// Kalan testleri GitHub'da not olarak gösterir; nedenini görmek için bütün günlüğü okumak gerekmez.
export default async function* notes(source) {
  const lines = [];
  for await (const { type, data } of source) {
    if (type !== 'test:fail' || data.details?.type === 'suite') continue;
    const e = data.details?.error;
    lines.push(`${data.name}: ${String(e?.cause?.stack ?? e?.cause ?? e?.message).slice(0, 700)}`);
  }
  if (lines.length) yield `::error title=Kalan testler (${lines.length})::${lines.join('\n').slice(0, 20000).replace(/%/g, '%25').replace(/\r/g, '').replace(/\n/g, '%0A')}\n`;
}
