import {compare} from './reconcile.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
const run = (a,b) => compare('id\tamount\n'+a, 'id\tamount\n'+b);
test('equal totals can hide two errors', () => {
  const rows = run('A\t100\nB\t200','A\t90\nB\t210');
  assert.deepEqual(rows.map(r=>r.deltaCents), ['1000','-1000']);
});
test('preserve leading zeros', () => {
  assert.deepEqual(run('01\t0','1\t0').map(r=>r.flags),[['missing_payment'],['missing_order']]);
});
test('split payment stays unconfirmed', () => {
  const [r] = run('X\t30','X\t10\nX\t20');
  assert.equal(r.deltaCents,null);
  assert.deepEqual(r.payments.map(p=>p.line),[2,3]);
  assert.deepEqual(r.flags,['multiple_payments']);
});
test('carry all flags',()=>assert.deepEqual(run('A\t1\nA\t1','')[0].flags,['missing_payment','multiple_orders']));
test('negative refund',()=>assert.equal(run('Z\t-0.1','Z\t-0.10')[0].deltaCents,'0'));
test('one cent beyond safe integer',()=>assert.equal(run('Z\t999999999999999.01','Z\t999999999999999')[0].deltaCents,'1'));
test('reject fractional cents',()=>assert.throws(()=>run('Z\t1.005',''),/invalid row 2/));
test('Windows TSV',()=>assert.equal(compare('\uFEFFid\tamount\r\nQ\t2\r\n','id\tamount\nQ\t2')[0].flags.length,0));
