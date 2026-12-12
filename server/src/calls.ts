// Ligação no privado: a conversa é a "sala". Este módulo só cuida do que a
// sala de voz não tem: chamar, recusar, desistir, esperar quem caiu voltar e
// deixar o registro na conversa. Áudio e vídeo vão direto entre as duas.
//
//   ligou ──▶ chamando ──(a outra entra)──▶ em ligação ──(alguém desliga)──▶ fim
//                 └─ recusou / desistiu / não atendeu ─────────────────────▶ fim
import { CALL_RING_MS, type CallEnd, type CallLog, type ID, type ServerEvent } from '../../shared/protocol.ts';

/** Quem caiu (internet, recarregou a página) tem este tempo para voltar. */
const CALL_BACK_MS = 30_000;

export interface CallTimes {
  ring: number;
  back: number;
}

interface Call {
  threadId: ID;
  from: ID;
  to: ID;
  /** está (ou esteve) chamando; false = voltou depois de o servidor reiniciar */
  rang: boolean;
  until: number;
  answeredAt: number | null;
  timer: ReturnType<typeof setTimeout> | null;
}

interface Io {
  /** manda para as janelas das duas pessoas */
  emit(threadId: ID, event: ServerEvent): void;
  /** a pessoa está na ligação agora? */
  present(threadId: ID, userId: ID): boolean;
  /** tira quem sobrou da voz */
  hangUp(threadId: ID): void;
  log(threadId: ID, from: ID, call: CallLog): void;
}

export class Calls {
  private calls = new Map<ID, Call>();
  private io: Io;
  private times: CallTimes;

  constructor(io: Io, times: Partial<CallTimes> = {}) {
    this.io = io;
    this.times = { ring: CALL_RING_MS, back: CALL_BACK_MS, ...times };
  }

  has(threadId: ID) {
    return this.calls.has(threadId);
  }

  /** `from` já entrou. ring = chama a outra (devolve até quando); senão só espera ela voltar. */
  start(threadId: ID, from: ID, to: ID, ring: boolean): number | null {
    if (this.calls.has(threadId)) return null;
    const wait = ring ? this.times.ring : this.times.back;
    const call: Call = { threadId, from, to, rang: ring, until: Date.now() + wait, answeredAt: null, timer: null };
    this.calls.set(threadId, call);
    this.after(call, wait, ring ? 'missed' : 'ended');
    if (!ring) return null;
    this.io.emit(threadId, { t: 'call.ring', threadId, from, until: call.until });
    return call.until;
  }

  /** Alguém entrou: com as duas pessoas, é ligação valendo. */
  joined(threadId: ID) {
    const call = this.calls.get(threadId);
    if (!call || !this.io.present(threadId, call.from) || !this.io.present(threadId, call.to)) return;
    this.stopTimer(call);
    if (call.answeredAt) return;
    call.answeredAt = Date.now();
    if (call.rang) this.io.emit(threadId, { t: 'call.end', threadId, reason: 'answered' });
  }

  /** Alguém saiu. dropped = caiu (não apertou desligar): espera voltar. */
  left(threadId: ID, userId: ID, dropped: boolean) {
    const call = this.calls.get(threadId);
    if (!call || this.io.present(threadId, userId)) return; // só trocou de janela
    if (!call.answeredAt) return this.end(threadId, call.rang ? 'cancelled' : 'ended');
    if (!dropped) return this.end(threadId, 'ended');
    this.after(call, this.times.back, 'ended');
  }

  decline(threadId: ID, userId: ID) {
    const call = this.calls.get(threadId);
    if (call?.rang && !call.answeredAt && call.to === userId) this.end(threadId, 'declined');
  }

  end(threadId: ID, reason: CallEnd) {
    const call = this.calls.get(threadId);
    if (!call) return;
    this.calls.delete(threadId); // antes de tirar as pessoas: sair não encerra de novo
    this.stopTimer(call);
    this.io.emit(threadId, { t: 'call.end', threadId, reason });
    this.io.hangUp(threadId);
    if (call.answeredAt) this.io.log(threadId, call.from, { answered: true, seconds: Math.round((Date.now() - call.answeredAt) / 1000) });
    else if (call.rang) this.io.log(threadId, call.from, { answered: false, seconds: 0 });
  }

  /** Entrou em pausa: quem está chamando esta pessoa fica sem resposta. */
  silence(userId: ID) {
    for (const c of [...this.calls.values()]) if (c.to === userId && c.rang && !c.answeredAt) this.end(c.threadId, 'missed');
  }

  /** Quem abriu o app agora também vê que estão ligando. */
  ringingFor(userId: ID): ServerEvent[] {
    return [...this.calls.values()]
      .filter((c) => c.rang && !c.answeredAt && (c.to === userId || c.from === userId))
      .map((c) => ({ t: 'call.ring', threadId: c.threadId, from: c.from, until: c.until }));
  }

  private after(call: Call, ms: number, reason: CallEnd) {
    this.stopTimer(call);
    call.timer = setTimeout(() => this.end(call.threadId, reason), ms);
    call.timer.unref();
  }

  private stopTimer(call: Call) {
    if (call.timer) clearTimeout(call.timer);
    call.timer = null;
  }
}
