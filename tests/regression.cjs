const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(__dirname + '/../script.js', 'utf8');
const context = vm.createContext({ window: { addEventListener() {} } });
vm.runInContext(source, context);
test('local dates follow Bangkok across midnight', () => {
  process.env.TZ = 'Asia/Bangkok';
  assert.equal(vm.runInContext("localDateString(new Date('2026-09-06T17:01:00Z'))", context), '2026-09-07');
});
test('legacy backup accepted; malformed imports rejected before replacement', () => {
  vm.runInContext('seedInitialBettingData()', context);
  assert.equal(vm.runInContext('ledgerState.transactions.length', context), 0, 'a new ledger must not contain invented money');
  vm.runInContext("ledgerState.transactions.push({ id: 't-1', date: '2026-06-10', channelId: 1, gross: 12000, commPct: 5, net: 11400, isTransferred: true })", context);
  const backup = JSON.parse(vm.runInContext('JSON.stringify(ledgerState)', context));
  assert.equal(context.validateBackup(backup), backup);
  for (const patch of [{ gross: null }, { date: '2026-02-30' }, { commPct: 101 }, { channelId: 99 }]) {
    const invalid = structuredClone(backup);
    Object.assign(invalid.transactions[0], patch);
    assert.throws(() => context.validateBackup(invalid));
  }
});
test('modal can reopen repeatedly and binds only the newest action', () => {
  function button() {
    return { textContent: '', handlers: [], cloneNode() { return button(); }, addEventListener(_, fn) { this.handlers.push(fn); } };
  }
  const parent = { replaceChild(next, previous) { assert.equal(previous.parentNode, this); previous.parentNode = null; next.parentNode = this; } };
  const primary = button(), secondary = button(); primary.parentNode = secondary.parentNode = parent;
  const c = vm.createContext({ modalBtnPrimary: primary, modalBtnSecondary: secondary, modalTitle: {}, modalDesc: {}, modalTextarea: {}, modalFileInputContainer: {style:{}}, modalFileInput: {}, modal: {style:{}}, sounds:{playClick(){}}, count:0 });
  vm.runInContext(source.slice(source.indexOf('  function openModal('), source.indexOf('  function closeModal(')), c);
  for(let i=0;i<3;i++) {
    vm.runInContext("openModal({title:'Test', onPrimaryClick:()=>count++})", c);
    assert.equal(c.modalBtnPrimary.handlers.length,1);
    c.modalBtnPrimary.handlers[0]();
  }
  assert.equal(c.count,3);
});
test('service worker prefers network and falls back offline without deleting unrelated caches', async () => {
  const handlers = {}, deleted = [];
  let offline = false;
  const cache = { put:async()=>{}, match:async()=>new Response('cached') };
  const c = vm.createContext({ URL, Response, fetch:async()=>{if(offline) throw Error('offline'); return new Response('fresh');}, caches:{open:async()=>cache,keys:async()=>['other-app','boxing-ledger-cache-v5','boxing-ledger-cache-v6'],delete:async key=>deleted.push(key)}, self:{location:{origin:'https://example.com'},registration:{scope:'https://example.com/boxing-ledger/'},clients:{claim:async()=>{}},addEventListener:(name,fn)=>handlers[name]=fn} });
  vm.runInContext(fs.readFileSync(__dirname+'/../sw.js','utf8'),c);
  let activation; handlers.activate({waitUntil:p=>activation=p}); await activation;
  assert.deepEqual(deleted,['boxing-ledger-cache-v5']);
  for (const expected of ['fresh','cached']) {
    let result; const waits=[];
    handlers.fetch({request:{url:'https://example.com/boxing-ledger/script.js',method:'GET'},waitUntil:p=>waits.push(p),respondWith:p=>result=p});
    assert.equal(await (await result).text(),expected); await Promise.all(waits); offline=true;
  }
});
test('daily, weekly and monthly cards always put latest periods first', () => {
  const container = { innerHTML: '', appendChild(fragment) { this.cards = fragment.children; } };
  context.document = {
    getElementById: () => container,
    createDocumentFragment: () => ({ children: [], appendChild(card) { this.children.push(card); } }),
    createElement: () => ({})
  };
  // Intentionally unordered, including the month and year boundaries.
  vm.runInContext(`ledgerState.transactions = [
    {date:'2026-06-08',gross:111,net:111,isTransferred:true},
    {date:'2027-01-05',gross:444,net:444,isTransferred:true},
    {date:'2026-08-31',gross:333,net:333,isTransferred:true},
    {date:'2026-07-06',gross:222,net:222,isTransferred:true}
  ]`, context);
  for (const range of ['daily','weekly','monthly']) {
    vm.runInContext(`ledgerState.summaryRange = '${range}'; renderPeriodSummaries()`, context);
    assert.equal(container.cards.length,4);
    const values = container.cards.map(card => card.innerHTML.match(/\+(444|333|222|111)/)[1]);
    assert.deepEqual(values,['444','333','222','111'],range);
  }
});
test('win rate combines net outcomes by day, excluding zero and absent days', () => {
  const tx = (date, net) => ({date, net});
  const stats = context.periodWinStats([
    tx('2026-09-01',100), tx('2026-09-01',-150),
    tx('2026-09-02',200), tx('2026-09-02',-50),
    tx('2026-09-03',100), tx('2026-09-03',-100),
    tx('2026-09-04',50)
  ]);
  assert.equal(stats.wins,2);
  assert.equal(stats.losses,1);
  assert.equal(stats.neutral,1);
  assert.equal(stats.rate,2/3*100);
  assert.equal(context.periodWinStats([]).rate,null);
  assert.equal(context.periodWinStats([tx('2026-09-01',0)]).rate,null);
  assert.equal(context.periodWinStats([tx('2026-09-01',-10)]).rate,0);
  assert.equal(context.periodWinStats([tx('2026-09-01',10)]).rate,100);
  assert.equal(context.periodWinStats([tx('2026-09-01',0.1),tx('2026-09-01',0.2),tx('2026-09-01',-0.3)]).neutral,1);
});
test('overdue alert flags only untransferred entries pending 48h or more, oldest first', () => {
  process.env.TZ = 'Asia/Bangkok';
  const now = new Date(2026, 9, 3, 0, 0).getTime(); // 3 Oct 2026 00:00 local
  vm.runInContext(`ledgerState.channels = [{id:1,name:'ช่อง A'}];
    ledgerState.transactions = [
      {id:'exactly48',date:'2026-10-01',channelId:1,gross:1000,net:950,isTransferred:false},
      {id:'only24',date:'2026-10-02',channelId:1,gross:500,net:500,isTransferred:false},
      {id:'settled',date:'2026-09-20',channelId:1,gross:700,net:700,isTransferred:true},
      {id:'oldest',date:'2026-09-25',channelId:1,gross:-300,net:-300,isTransferred:false},
      {id:'unknownChannel',date:'2026-09-30',channelId:99,gross:100,net:100,isTransferred:false}
    ]`, context);
  const result = context.getOverduePending(now);
  assert.deepEqual(Array.from(result, r => r.tx.id), ['oldest', 'unknownChannel', 'exactly48']);
  assert.equal(result[0].channelName, 'ช่อง A');
  assert.equal(result[1].channelName, 'ช่องทาง 99');
  assert.equal(result[2].ageHours, 48);
  const { receivable, payable, count } = context.splitPending(Array.from(result, r => r.tx));
  assert.deepEqual([receivable, payable, count], [1050, 300, 3]);
});
test('alert helpers format age and escape channel names', () => {
  assert.equal(context.formatAge(50), '2 วัน');
  assert.equal(context.formatAge(30), '30 ชม.');
  assert.equal(context.escapeHtml('<b onclick="x">&\''), '&lt;b onclick=&quot;x&quot;&gt;&amp;&#39;');
});
test('one commission formula: current, flat and legacy records never give NaN', () => {
  const comm = t => context.getTxCommission(t);
  assert.equal(comm({ gross: 10000, commType: 'pct', commVal: 5 }), 500);
  assert.equal(comm({ gross: 10000, commType: 'flat', commVal: 200 }), 200);
  assert.equal(comm({ gross: 100, commType: 'flat', commVal: 200 }), 100);
  assert.equal(comm({ gross: 1000, commPct: 3 }), 30);
  assert.equal(comm({ gross: 1000 }), 0);
  assert.equal(comm({ gross: -5000, commType: 'pct', commVal: 5 }), 0);
  assert.equal(comm({ gross: 33.33, commType: 'pct', commVal: 5 }), 1.67);
  assert.ok(!/commPct\s*\/\s*100/.test(source), 'no screen may compute commission on its own');
});
test('money owed in both directions is not netted to zero', () => {
  const split = context.splitPending([{ net: 5000, isTransferred: false }, { net: -5000, isTransferred: false }, { net: 900, isTransferred: true }]);
  assert.deepEqual([split.receivable, split.payable, split.count], [5000, 5000, 2]);
});
test('amounts accept separators and reject non-numbers', () => {
  assert.equal(context.parseAmount('12,500'), 12500);
  assert.equal(context.parseAmount(' ฿1,000.50 '), 1000.5);
  assert.equal(context.parseAmount('-3000'), -3000);
  for (const bad of ['', 'abc', '1e5', '5 บาท', '-', '.']) assert.ok(Number.isNaN(context.parseAmount(bad)), bad);
});
test('period totals use the Mon-Sun week and calendar month of today', () => {
  vm.runInContext(`ledgerState.transactions = [
    {date:'2026-12-22',net:100},{date:'2026-12-21',net:20},{date:'2026-12-20',net:3},{date:'2026-11-30',net:9000}]`, context);
  const t = context.currentPeriodTotals('2026-12-22');
  assert.deepEqual([t.today, t.week, t.month, t.monthCount], [100, 120, 123, 3]);
});
test('sync: only what changed is stamped, deletions are remembered, undo beats the deletion', () => {
  const state = { channels: [{ id: 1, name: 'A' }], transactions: [{ id: 't-1', net: 5 }, { id: 't-2', net: 7 }], deleted: {} };
  let index = context.indexRecords(state);
  state.transactions[0].net = 6;
  index = context.stampChanges(state, index, 1000);
  assert.deepEqual([state.transactions[0].u, state.transactions[1].u, state.channels[0].u], [1000, undefined, undefined]);
  const [gone] = state.transactions.splice(1, 1);
  index = context.stampChanges(state, index, 2000);
  assert.equal(state.deleted['t:t-2'], 2000);
  state.transactions.push(gone);
  context.stampChanges(state, index, 2000); // same millisecond
  assert.ok(gone.u > 2000); assert.equal(state.deleted['t:t-2'], undefined);
});
test('sync: newer wins both ways, and two devices end up equal', () => {
  const run = (a, b) => vm.runInContext(`(${(x, y) => {
    const cloud = new Map();
    const pass = s => { const { pull, push } = reconcile(localRecords(s), cloud); applyRecords(s, pull); push.forEach(([k, r]) => cloud.set(k, r)); };
    [x, y, x, y].forEach(pass);
    const flat = s => JSON.stringify([...localRecords(s)].filter(([, r]) => !r.x).sort());
    return { equal: flat(x) === flat(y), ids: x.transactions.map(t => t.id + '=' + t.net).sort().join(), names: x.channels.map(c => c.name).join(), idle: reconcile(localRecords(x), cloud).push.length + reconcile(localRecords(y), cloud).pull.length };
  }})(${JSON.stringify(a)}, ${JSON.stringify(b)})`, context);
  const ch = (name, u) => [{ id: 1, name, u }];
  let r = run({ channels: ch('จริง'), transactions: [{ id: 't-1', net: 1, u: 50 }, { id: 't-2', net: 2 }, { id: 't-4', net: 4 }], deleted: { 't:t-3': 90 } },
              { channels: ch('ใหม่', 80), transactions: [{ id: 't-1', net: 9, u: 40 }, { id: 't-3', net: 3, u: 60 }, { id: 't-5', net: 5 }], deleted: { 't:t-4': 70 } });
  assert.deepEqual({ ...r }, { equal: true, ids: 't-1=1,t-2=2,t-5=5', names: 'ใหม่', idle: 0 });
  r = run({ channels: ch('ช่องทางมวย 1'), transactions: [], deleted: {} }, { channels: ch('นุ่น'), transactions: [{ id: 't-1', net: 1 }], deleted: {} });
  assert.deepEqual({ ...r }, { equal: true, ids: 't-1=1', names: 'นุ่น', idle: 0 });
});
