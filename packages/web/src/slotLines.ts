import { massRate, type Observation } from '@vampire/core';
import { COMMISSARIAT_STRENGTH_PER_WORKER, type SlotAction } from '@vampire/data';

/** Краткие подписи ресурсов для действий слотов. */
const R = { gold: 'зол', blood: 'кр', ore: 'руд', compromat: 'комп' } as const;

/** Ресурсы строкой: «1 руд + 1 зол». */
function resLine(r: Partial<Record<keyof typeof R, number>>): string {
  return (Object.entries(r) as [keyof typeof R, number][])
    .map(([k, v]) => `${v} ${R[k]}`)
    .join(' + ');
}

/**
 * Действие слота как на поле: по одному обмену на строку (строки не переносятся внутри).
 * Слова ресурсов потом заменяются иконками (RichText). Все числа — из данных слота.
 */
export function slotLines(a: SlotAction, obs: Pick<Observation, 'config'>): string[] {
  switch (a.kind) {
    case 'gain':
      return [
        Object.entries(a.gain)
          .map(([k, v]) => `+${v} ${R[k as keyof typeof R]}`)
          .join('  '),
      ];
    case 'lairStash':
      return ['забрать копилку', `${a.bloodPerOre} кр → 1 руд`];
    case 'mass':
      return [
        `${a.unit} зол → ${massRate(obs, a.rate, 'gold')} кр${a.maxTimes > 1 ? `  ×${a.maxTimes}` : ''}`,
        `${a.unit} кр → ${massRate(obs, a.rate, 'blood')} зол${a.maxTimes > 1 ? `  ×${a.maxTimes}` : ''}`,
      ];
    case 'powerToken':
      return [`${resLine(a.cost)} → ${a.count} жет. силы`.replace(/^ → /, ''), 'в любой регион'];
    case 'market':
      return a.sellGain === null
        ? [`${a.buyCost} зол/кр → ${a.ore} руд`]
        : [`${a.buyCost} зол/кр → ${a.ore} руд`, `${a.ore} руд → ${a.sellGain} зол/кр`];
    case 'chancery':
      return [
        `до ${a.maxActions} обменов:`,
        ...a.exchanges.map((e) => `${resLine(e.cost)} → ${e.build ? 'стройка' : resLine(e.gain)}`),
      ];
    case 'chanceryBuild':
      return [`${resLine(a.cost)} → стройка`];
    case 'buyVp':
      return [`${resLine(a.cost)} → ${a.vp} ПО`];
    case 'transfer':
      return ['после пасов —', 'в другую локацию'];
    case 'recallTokens':
      return [`вернуть до ${a.max} жетонов`, 'боя из сброса'];
    case 'copy':
      return [
        a.goldCost > 0 ? `${a.goldCost} зол → любое действие` : 'любое действие',
        a.scope.length < 3 ? 'Леса или Долины' : 'на поле',
      ];
    case 'commissariatToken':
      return [
        'жетон Комиссариата:',
        `${COMMISSARIAT_STRENGTH_PER_WORKER} силы за рабочего в госпитале`,
      ];
    case 'tavernSwap':
      return ['заменить пару', 'на пару из пула'];
  }
}
