'use strict';

const mode = 'solo';
const isSolo = card => card?.completionMode === mode;
const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Sao_Paulo', weekday: 'short', hour: '2-digit', hourCycle: 'h23',
});
function outsideWorkHours(at) {
  const parts = Object.fromEntries(clock.formatToParts(at).map(({type,value}) => [type,value]));
  return ['Sat','Sun'].includes(parts.weekday) || Number(parts.hour) < 9 || Number(parts.hour) >= 18;
}
module.exports = {mode,isSolo,outsideWorkHours};
