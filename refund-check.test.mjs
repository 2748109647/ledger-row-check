import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext, Script } from 'node:vm';

const src=readFileSync(new URL('refund-check.html',import.meta.url),'utf8');
const code=id=>src.split('<script id="'+id+'">')[1].split('</script>')[0];
const core=code('core');
const screen=code('screen');
const {samples,review,read,select,exportRows,money}=runInNewContext(core+'\nrefundKit');
const head='退款单号\t订单号\t退款金额\n';
const demo=(a,b,negative=false)=>review(head+a,head+b,negative);
const swap=review(...samples.swapped);
const mixed=review(...samples.mixed);
test('equal grand totals and equal order totals still expose swapped refunds',()=>{
  assert.equal(swap.left,15800n);
  assert.equal(swap.right,15800n);
  assert.equal(swap.orders.length,2);
  assert.equal(swap.totalMismatch,0);
  assert.equal(swap.misplaced,2);
  assert.equal(swap.reviewCount,2);
  assert.equal(swap.items[0].a[0].line,2);
  assert.equal(swap.items[0].b[0].line,3);
  assert.equal(swap.items[1].b[0].line,5);
  assert.equal(swap.orders[0].left,8900n);
  assert.equal(select(swap,'order')[0].difference,0n);
  assert.equal(select(swap,'ok').length,2);
});
test('source row references survive blanks, BOM, quotation, Windows newlines and column order',()=>{
  const text='\uFEFF"amount",order_id,refund_id\r\n\r\n"0.07",00042,"R-1"\r\n';
  const r=review(text,head+'R-1\t00042\t0.07');
  assert.equal(r.items[0].a[0].line,3);
  assert.equal(r.items[0].a[0].order,'00042');
  assert.equal(r.reviewCount,0);
  assert.equal(r.left,7n);
});
test('missing and repeated records stay separate even if their sums agree',()=>{
  assert.equal(mixed.reviewCount,4);
  assert.equal(mixed.items.length,5);
  assert.equal(select(mixed,'missing').length,2);
  const double=select(mixed,'repeated')[0];
  assert.equal(double.difference,null);
  assert.equal(double.b.length,2);
  assert.equal(double.b[0].line,3);
  assert.equal(double.b[1].line,5);
  assert.equal(select(mixed,'value')[0].difference,1n);
  assert.equal(select(mixed,'ok')[0].id,'R-204');
  assert.equal(select(mixed,'ok','D231').length,1);
  assert.equal(select(mixed,'review','d231')[0].id,'R-205');
});
test('same id can be repeated on one side and missing on the other',()=>{
  const r=demo('X\tO\t1\nX\tO\t2','Y\tO\t3');
  assert.equal(r.totalMismatch,0);
  assert.equal(select(r,'repeated')[0].label,'缺渠道、售后多笔');
  assert.equal(select(r,'missing').length,2);
  assert.ok(r.items.every(x=>x.difference===null));
});
test('order and amount can both be wrong',()=>{
  const r=demo('R\tQ10\t1','R\tQ11\t1.01');
  assert.equal(select(r,'value')[0].id,select(r,'order')[0].id);
  assert.equal(r.totalMismatch,2);
  assert.equal(r.items[0].label,'订单号不同、金额不同');
  assert.equal(money(r.items[0].difference),'−0.01');
});
test('leading zeros and case are significant',()=>{
  const r=demo('017\tX\t1\nX\tB\t3','17\tX\t1\nX\tb\t3');
  assert.equal(r.reviewCount,3);
  assert.equal(select(r,'order').length,1);
  assert.equal(select(r,'missing').length,2);
});
test('one cent is exact beyond the safe integer range',()=>{
  const r=demo('X\tA\t999999999999999.99','X\tA\t999999999999999.98');
  assert.equal(r.items[0].difference,1n);
  assert.equal(money(r.left),'999999999999999.99');
});
test('strict refund direction and rejection of zero',()=>{
  const r=demo('R\tA\t12','R\tA\t-12.00',true);
  assert.equal(r.reviewCount,0);
  assert.equal(r.right,1200n);
  assert.throws(()=>demo('R\tA\t1','R\tA\t-1'));
  assert.throws(()=>demo('R\tA\t1','R\tA\t-1\nS\tA\t2',true));
  for(const money of ['-0.00','-0.01','0','0.001','1,000.00','0x10','.01','+20','5%','1e3','NaN'])
    assert.throws(()=>read(head+'R\tA\t'+money,'表'));
});
test('malformed headers, accidental formulas, cut fields and scientific notation are rejected',()=>{
  for(const x of ['','退款号,退款号,金额\nR,A,10',head,head+'R\tA',head+'R\tA\t10\tnotes',
    ...['=1+2','-8','+33','@x','R"','900E09','12.4e+18','A\nB','<img>','X ',' R','R\u0000X','R\u202eT','x'.repeat(97)]
      .flatMap(id=>[head+id+'\tA\t5',head+'R\t'+id+'\t5'])])
    assert.throws(()=>read(x,'输入'));
  assert.throws(()=>read(head+'R\tA\t1\n\nF\t\t2','售后'),/第 4 行/);
});
test('UTF-8 TSV exports all original lines in the selected view and one delta per comparable pair',()=>{
  const rows=exportRows(select(mixed,'repeated')).trimEnd().split('\r\n');
  assert.equal(rows[0].charCodeAt(0),0xfeff);
  assert.equal(rows.length,4);
  assert.equal(rows[1].split('\t')[2],'售后登记');
  assert.equal(rows[2].split('\t')[3],'3');
  assert.equal(rows[3].split('\t')[3],'5');
  const sample=demo('R\tA\t10','R\tA\t10.2');
  const data=exportRows(sample.items).split('\r\n');
  assert.equal(data[1].split('\t').at(-1),'-0.20');
  assert.equal(data[2].split('\t').at(-1),'');
});
test('row count and input length limits are enforced',()=>{
  const batch=Array.from({length:5000},(_,i)=>'R'+i+'\tA\t1.01').join('\n');
  const r=demo(batch,batch);
  assert.equal(r.reviewCount,0);
  assert.equal(r.right,505000n);
  assert.throws(()=>read(head+batch+'\nX\tB\t1','渠道'),/5,000/);
  assert.throws(()=>read(' '.repeat(1500001),'渠道'),/太长/);
});
test('scripts parse, every referenced node exists once and inputs stay local',()=>{
  new Script(core+'\n'+screen);
  const ids=Array.from(src.matchAll(/\sid="([^"]+)"/g),x=>x[1]);
  assert.equal(new Set(ids).size,ids.length);
  for(const [,id] of screen.matchAll(/\$\('([^']+)'\)/g))assert(ids.includes(id),id);
  assert.doesNotMatch(src,/\s(?:src|action)=|fetch\(|innerHTML|localStorage|sessionStorage|XMLHttpRequest|WebSocket|sendBeacon|document\.cookie/i);
  assert.match(src,/connect-src 'none'/);
});
test('controller clears stale results and exports only a checked selection using memory stubs',()=>{
  const elements=new Map();
  function stub(id){
    const box={
      id,hidden:false,open:false,disabled:false,textContent:'',value:'',checked:false,
      children:[],append(child){this.children.push(child)},
      replaceChildren(){this.children=[]},
      insertCell(){const c=stub();this.append(c);return c},
      insertRow(){const c=stub();this.append(c);return c},
      focus(){},closest(){return box},click(){},remove(){}
    };
    return box;
  }
  for(const [,id] of src.matchAll(/\sid="([^"]+)"/g))elements.set(id,stub(id));
  const el=id=>elements.get(id);
  const assets=[];
  runInNewContext(core+'\n'+screen,{
    document:{body:stub(),getElementById:el,createElement:stub},
    window:{confirm:()=>true}, Blob,
    URL:{createObjectURL:x=>{assets.push(x);return 'mock'},revokeObjectURL(){}},
    setTimeout:f=>f()
  });
  assert.equal(el('report').hidden,false);
  assert.equal(el('sumL').textContent,'158.00');
  assert.equal(el('reviewCount').textContent,'2 / 4');
  assert.equal(el('rows').children.length,4);
  el('byOrder').open=true;el('byOrder').ontoggle();
  assert.equal(el('orders').children.length,2);
  el('filter').value='review';el('filter').onchange();
  assert.equal(el('rows').children.length,2);
  el('export').onclick();assert.equal(assets.length,1);
  el('left').value='x';el('left').oninput({target:el('left')});
  assert.equal(el('sampleAlert').hidden,false);
  assert.equal(el('rows').children.length,0);
  assert.equal(el('export').disabled,true);
  el('check').onclick();assert.equal(el('report').hidden,true);
  assert.match(el('notice').textContent,/第 1 行/);
  el('export').onclick();assert.equal(assets.length,1);
  el('mixed').onclick();assert.equal(el('reviewCount').textContent,'4 / 5');
  el('clear').onclick();assert.equal(el('right').value,'');
  assert.equal(el('report').hidden,true);
  assert.equal(el('orders').children.length,0);
  for(const id of ['left','right']){
    el(id).value=head+Array.from({length:76},(_,i)=>'A'+i+'\tT\t1').join('\n');
    el(id).oninput({target:el(id)});
  }
  el('check').onclick();
  assert.equal(el('rows').children.length,75);el('next').onclick();
  assert.equal(el('rows').children.length,1);assert.equal(el('next').disabled,true);
  el('prev').onclick();assert.equal(el('prev').disabled,true);
  el('query').value='none';el('query').oninput();
  assert.equal(el('export').disabled,true);
});
