// Each slot belongs to one speaker. A term used once is a speech event, not a change.
// Keep distinct complete lists per audience and grammatical use. Never fall back to a
// private list in public. An empty replacement retires the previous list for this slot.
const validId = x => typeof x === 'string' && x.length > 0 && x.length <= 128 && !x.includes('\0') && !x.startsWith('@');
const check = (ok, message) => { if (!ok) throw Error(message) };
const clean = (s, max) => typeof s === 'string' && s === s.trim() && s.length > 0 && s.length <= max && !/[\x00-\x1f]/.test(s);

export function addressSlot({target, scene, use}) {
  check(validId(target) && clean(scene, 48) && ['direct','mention'].includes(use), 'invalid address scope');
  return '@address:' + JSON.stringify([target,scene,use]);
}

export function validateAddress(e) {
  const d=JSON.parse(e.body);
  check(validId(e.owner) && e.owner !== d.target && addressSlot(d) === e.slot,'invalid address pair');
  check(clean(d.reason,500) && Array.isArray(d.forms) && d.forms.length <= 24,'invalid address rule');
  check(['prior','agreed','established','player'].includes(d.basis),'unconfirmed address change');
  check(d.basis === 'prior' || d.basis === 'player' || e.links?.length,'address evidence required');
  const names=new Set();
  for (const item of d.forms) {
    check(clean(item.name,32) && clean(item.when,80) && !names.has(item.name),'invalid address form');
    const tests=item.if ?? {};
    check(typeof tests==='object' && !Array.isArray(tests) && Object.keys(tests).length<=16, 'invalid address conditions');
    for(const [facet,expected] of Object.entries(tests)){
      check(clean(facet,48) && (typeof expected==='boolean' || clean(expected,64)), 'invalid address condition');
    }
    names.add(item.name);
  }
  return d;
}

export function addressChange({key, speaker, target, scene, use='direct', forms, reason, basis, links=[]}) {
  const data={target,scene,use,forms,reason,basis};
  const e={key,owner:speaker,slot:addressSlot(data),kind:'address',body:JSON.stringify(data),links};
  validateAddress(e);
  return e;
}

// Context is a director-confirmed snapshot (audience, cover identity, ritual, mood...).
// Unconfirmed facts do not count as false. A private rule must explicitly match.
export function applicableForms(forms,facts={}){
  return forms.filter(form=>Object.entries(form.if??{}).every(([k,v])=>
    facts && Object.hasOwn(facts,k) && facts[k]===v));
}

export function describeAddress({forms,use,scene}) {
  if(!forms.length) return '';
  const verb=use==='direct'?'当面称呼':'向人提起';
  return [scene,verb,'常用「'+forms[0].name+'」'].join(' · ')+'。'+
    forms.map(f=>f.when+'时用「'+f.name+'」').join('，')+'。';
}
