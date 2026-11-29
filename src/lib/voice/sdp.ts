// ============================================================================
// Ajuste fino do SDP para o áudio da transmissão.
//
// O padrão do WebRTC é Opus mono ~32 kbps — ótimo para voz, péssimo para
// trilha de jogo e música. Para as seções de áudio que pertencem à stream de
// tela (identificadas pelo id do MediaStream no "a=msid"), ligamos estéreo e
// subimos o bitrate. O microfone continua mono, como deve ser.
// ============================================================================

interface Section {
  lines: string[];
}

function split(sdp: string): { head: string[]; sections: Section[] } {
  const lines = sdp.split(/\r\n/);
  const head: string[] = [];
  const sections: Section[] = [];
  for (const line of lines) {
    if (line.startsWith('m=')) sections.push({ lines: [line] });
    else if (sections.length) sections[sections.length - 1].lines.push(line);
    else head.push(line);
  }
  return { head, sections };
}

function midOf(s: Section) {
  return s.lines.find((l) => l.startsWith('a=mid:'))?.slice(6) ?? null;
}

/** mids das seções de áudio cujo a=msid aponta para um dos streams dados. */
export function audioMidsForStreams(sdp: string | undefined | null, streamIds: (string | null | undefined)[]): Set<string> {
  const ids = streamIds.filter(Boolean) as string[];
  const out = new Set<string>();
  if (!sdp || !ids.length) return out;
  for (const s of split(sdp).sections) {
    if (!s.lines[0].startsWith('m=audio')) continue;
    const owns = s.lines.some((l) => l.startsWith('a=msid:') && ids.includes(l.slice(7).split(' ')[0]));
    const mid = midOf(s);
    if (owns && mid !== null) out.add(mid);
  }
  return out;
}

export function enableStereo(sdp: string, mids: Set<string>, maxBitrate = 160_000): string {
  if (!mids.size) return sdp;
  const { head, sections } = split(sdp);
  for (const s of sections) {
    const mid = midOf(s);
    if (!s.lines[0].startsWith('m=audio') || mid === null || !mids.has(mid)) continue;
    const rtpmap = s.lines.find((l) => /^a=rtpmap:\d+ opus\/48000/i.test(l));
    if (!rtpmap) continue;
    const pt = rtpmap.slice(9).split(' ')[0];
    const idx = s.lines.findIndex((l) => l.startsWith(`a=fmtp:${pt} `));
    const wanted = { stereo: '1', 'sprop-stereo': '1', maxaveragebitrate: String(maxBitrate), usedtx: '0', cbr: '0' };
    if (idx >= 0) {
      const params = new Map(
        s.lines[idx]
          .slice(`a=fmtp:${pt} `.length)
          .split(';')
          .map((kv) => kv.trim().split('=') as [string, string])
          .filter(([k]) => k),
      );
      for (const [k, v] of Object.entries(wanted)) params.set(k, v);
      s.lines[idx] = `a=fmtp:${pt} ` + [...params].map(([k, v]) => `${k}=${v}`).join(';');
    } else {
      const at = s.lines.indexOf(rtpmap) + 1;
      s.lines.splice(at, 0, `a=fmtp:${pt} ` + Object.entries(wanted).map(([k, v]) => `${k}=${v}`).join(';'));
    }
  }
  return [...head, ...sections.flatMap((s) => s.lines)].join('\r\n');
}
