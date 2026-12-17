// O resultado de uma rolagem do modo RPG no chat: os dados no formato de cada
// um (d4 triângulo, d20 hexágono…), os que caíram fora riscados, o total em
// número grande e o que a ação gastou.
import { useEffect, type CSSProperties } from 'react';
import { rollMath, type RpgRoll } from '../../../shared/rpg.ts';
import { settings } from '../../lib/settings.ts';
import { play } from '../../lib/sounds.ts';

const SHAPES = new Set([4, 6, 8, 10, 12, 20]);

export function RpgDie({ value, sides, kept = true, i = 0, size }: { value: number; sides: number; kept?: boolean; i?: number; size?: 'lg' }) {
  const edge = !kept ? ' is-out' : value === sides ? ' is-top' : value === 1 ? ' is-low' : '';
  const shape = SHAPES.has(sides) ? `d${sides}` : 'dx';
  return (
    <span className={`rd rd-${shape}${edge}${size ? ` is-${size}` : ''}`} style={{ '--i': i } as CSSProperties} aria-label={`${value} no d${sides}${kept ? '' : ', descartado'}`}>
      <span className="rd-face">{value}</span>
    </span>
  );
}

export function RpgRollCard({ roll, fresh }: { roll: RpgRoll; fresh: boolean }) {
  const dice = roll.groups.flatMap((g, gi) => g.rolls.map((v, i) => ({ v, sides: g.sides, kept: g.kept[i]!, key: `${gi}-${i}`, neg: g.sign < 0 })));
  const many = dice.length > 12;
  const style = roll.color ? ({ '--who': roll.color } as CSSProperties) : undefined;
  const onlySpent = !roll.ask;
  // os dados batendo na mesa, para quem está vendo a rolagem chegar
  useEffect(() => {
    if (fresh && !onlySpent && settings().soundMessages && !document.hidden) play(roll.crit === 'hi' ? 'diceCrit' : 'dice');
  }, []);
  return (
    <div className={`rr${fresh ? ' is-fresh' : ''}${roll.crit ? ` is-crit-${roll.crit}` : ''}${onlySpent ? ' is-use' : ''}`} style={style}>
      {(roll.who || roll.label) && (
        <p className="rr-head">
          {roll.who && <b className="rr-who">{roll.who}</b>}
          {roll.who && roll.label && <span className="rr-dot" aria-hidden="true" />}
          {roll.label && <span className="rr-label">{onlySpent ? `usou ${roll.label}` : roll.label}</span>}
        </p>
      )}
      {!onlySpent && (
        <div className="rr-body">
          <div className={`rr-dice${many ? ' is-many' : ''}`}>
            {dice.map((d, i) => (
              <RpgDie key={d.key} value={d.v} sides={d.sides} kept={d.kept} i={Math.min(i, 10)} />
            ))}
            {roll.mods.map((m, i) => (
              <span key={`m${i}`} className="rr-mod mono">
                {m.value < 0 ? '−' : '+'}
                {Math.abs(m.value)}
                {m.label && <small>{m.label}</small>}
              </span>
            ))}
          </div>
          <div className="rr-total" aria-label={`total ${roll.total}`}>
            <span className="rr-eq" aria-hidden="true">
              =
            </span>
            <strong>{roll.total}</strong>
          </div>
        </div>
      )}
      <p className="rr-foot">
        {!onlySpent && (
          <span className="rr-ask mono" data-tip={rollMath(roll)}>
            {roll.ask}
          </span>
        )}
        {roll.crit === 'hi' && <span className="rr-crit">crítico</span>}
        {roll.crit === 'lo' && <span className="rr-crit is-low">falha crítica</span>}
        {roll.spent.map((s) => (
          <span key={s.name} className="rr-spent" style={{ '--bar': s.color } as CSSProperties}>
            <i aria-hidden="true" />−{s.amount} {s.name}
            <small className="mono">sobra {s.left}</small>
          </span>
        ))}
      </p>
    </div>
  );
}
