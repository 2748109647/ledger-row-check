import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

function index(text, file) {
  const [header, ...lines] = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (header !== 'id\tamount') throw Error(file + ': expected id<TAB>amount');
  const rows = new Map();
  lines.forEach((line, i) => {
    if (!line) return;
    const fields = line.split('\t');
    const [id, raw] = fields;
    if (fields.length !== 2 || !id || id.trim() !== id || !/^-?\d+(\.\d{1,2})?$/.test(raw))
      throw Error(file + ': invalid row ' + (i + 2));
    const [unit, fraction = ''] = raw.replace(/^-/, '').split('.');
    const cents = BigInt(unit + fraction.padEnd(2,'0')) * (raw.startsWith('-') ? -1n : 1n);
    if (!rows.has(id)) rows.set(id, []);
    rows.get(id).push({line:i+2, cents:cents.toString()});
  });
  return rows;
}

export function compare(left, right) {
  const a = index(left, 'orders'), b = index(right, 'payments');
  return [...new Set([...a.keys(), ...b.keys()])].map(id => {
    const orders = a.get(id) ?? [], payments = b.get(id) ?? [];
    const flags = [];
    if (!orders.length) flags.push('missing_order');
    if (!payments.length) flags.push('missing_payment');
    if (orders.length > 1) flags.push('multiple_orders');
    if (payments.length > 1) flags.push('multiple_payments');
    let deltaCents = null;
    if (!flags.length) {
      deltaCents = String(BigInt(orders[0].cents) - BigInt(payments[0].cents));
      if (deltaCents !== '0') flags.push('amount_difference');
    }
    return {id, flags, deltaCents, orders, payments};
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 4) throw Error('Usage: node reconcile.mjs orders.tsv payments.tsv');
  const report = compare(...process.argv.slice(2).map(path => readFileSync(path,'utf8')));
  console.log(JSON.stringify(report, null, 2));
}
