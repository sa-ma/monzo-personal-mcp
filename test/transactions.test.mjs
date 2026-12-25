import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { MonzoError, readMonzo, summarizeTransaction, transactions } from '../lib/monzo.mjs';
import { ConfigurationError, logError, toolErrorMessage } from '../lib/errors.mjs';
import { now, seal } from '../lib/crypto.mjs';
import mcp from '../api/mcp.js';

const day = 24 * 60 * 60 * 1000;
const since = '2022-01-01T00:00:00Z';
const before = '2025-01-01T00:00:00Z';
const records = Array.from({ length: 1000 }, (_, index) => ({
  id: `tx_${index}`, created: new Date(Date.parse(since) + index * day).toISOString(), amount: -100,
  merchant: { id: 'merchant_test', name: 'Shop', category: 'groceries', logo: 'z'.repeat(1000) },
  metadata: { raw: 'z'.repeat(1500) },
}));

function simulateMonzo() {
  let calls = 0;
  const read = async (_token, _path, query) => {
    calls++;
    const cursor = records.find(row => row.id === query.since);
    const start = cursor ? Date.parse(cursor.created) : Date.parse(query.since);
    const end = Date.parse(query.before);
    if (end - start >= 365 * day) throw new MonzoError(400);
    // Deliberately include the cursor and end boundary to exercise de-duplication.
    return { transactions: records.filter(row => Date.parse(row.created) >= start && Date.parse(row.created) <= end).slice(0, query.limit) };
  };
  return { read, count: () => calls };
}

test('historical reads use sub-year windows and return every row once across bounded pages', async () => {
  const mock = simulateMonzo();
  let cursor;
  const all = [];
  do {
    const page = await transactions('mock', 'acc_test', since, before, { cursor, read: mock.read });
    assert.ok(page.transactions.length <= 100);
    all.push(...page.transactions);
    cursor = page.next;
    assert.ok(mock.count() < 30, 'pagination must not loop');
  } while (cursor);
  assert.deepEqual(all.map(row=>row.id), records.map(row=>row.id));
  assert.ok(mock.count() > 10);
});

test('rate limits, permanent errors and operational logs are safe and actionable', async () => {
  const error = await readMonzo('mock', '/accounts', {}, async () => new Response('private response body', { status: 429, headers: { 'Retry-After': '45' } })).catch(failure => failure);
  assert.equal(error.status,429);
  assert.match(toolErrorMessage(error),/45 seconds/);
  assert.doesNotMatch(toolErrorMessage(new MonzoError(400)),/retry the request/i);
  assert.match(toolErrorMessage(new MonzoError(404)),/check the ID/i);
  const log = [];
  const original = console.error;
  try {
    console.error = value => log.push(value);
    logError('test', new ConfigurationError('MONZO_CLIENT_SECRET','private credential value'));
    logError('test', error);
  } finally { console.error = original; }
  assert.deepEqual(log.map(JSON.parse), [{operation:'test',name:'ConfigurationError',status:500,field:'MONZO_CLIENT_SECRET'}, {operation:'test',name:'MonzoError',status:429}]);
  assert.ok(!log.join('').includes('private'));
});

test('MCP returns compact transaction pages once with authenticated, query-bound cursors', async () => {
  const origin='https://server.example', owner='user_test', key=randomBytes(32);
  Object.assign(process.env,{PUBLIC_URL:origin,MONZO_CLIENT_ID:'oauthclient_test',MONZO_CLIENT_SECRET:'mock-secret',MONZO_USER_ID:owner,TOKEN_KEY:key.toString('base64url')});
  const access=seal(key,'access',{iss:origin,aud:origin+'/api/mcp',sub:owner,clientId:'client',scope:'monzo:read',monzoToken:'mock',iat:now(),exp:now()+1000});
  const args = { account_id:'acc_test',since,before };
  const mock=simulateMonzo();
  const originalFetch=globalThis.fetch;
  const originalError=console.error;
  const logs=[];
  async function call(argumentsValue) {
    const response=await mcp.fetch(new Request(origin+'/api/mcp',{method:'POST',headers:{Authorization:`Bearer ${access}`,'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'list_transactions',arguments:argumentsValue}})}));
    assert.equal(response.status,200);
    const raw=await response.text();
    const message=JSON.parse(raw.startsWith('{')?raw:raw.split('\n').find(line=>line.startsWith('data: ')).slice(6));
    return {raw,result:message.result};
  }
  try {
    globalThis.fetch=async(url,options)=>{
      assert.equal(url.pathname,'/transactions'); assert.equal(options.method,'GET');
      return Response.json(await mock.read('',url.pathname,Object.fromEntries(url.searchParams)));
    };
    console.error=value=>logs.push(value);
    const first=await call(args);
    assert.equal(first.result.structuredContent,undefined);
    const page=JSON.parse(first.result.content[0].text);
    assert.equal(page.transactions.length,100);
    assert.ok(page.next_cursor);
    assert.ok(first.raw.length < 35000);
    assert.doesNotMatch(first.raw,/metadata|"logo"/);
    const second=JSON.parse((await call({...args,cursor:page.next_cursor})).result.content[0].text);
    assert.notEqual(second.transactions[0].id, page.transactions.at(-1).id);
    const count=mock.count();
    const changed=await call({...args,account_id:'acc_other',cursor:page.next_cursor});
    assert.equal(changed.result.isError,true);
    assert.equal(mock.count(),count);
  } finally { globalThis.fetch=originalFetch; console.error=originalError; }
});


test('window starts are inclusive through an exclusive Monzo since filter, with future dates capped', async () => {
  const start = Date.parse(since), time = start + 360 * day;
  const rows = [0, 179, 180, 359, 360].map((offset,index)=>({id:`tx_${index}`,created:new Date(start+offset*day).toISOString()}));
  let calls=0;
  const read = async (_token,_path,query) => {
    calls++;
    assert.ok(Date.parse(query.before) <= time);
    return {transactions:rows.filter(row=>Date.parse(row.created)>Date.parse(query.since)&&Date.parse(row.created)<Date.parse(query.before))};
  };
  const page=await transactions('mock','acc_test',since,'2100-01-01T00:00:00Z',{read,time,limit:300});
  assert.deepEqual(page.transactions.map(row=>row.id),['tx_0','tx_1','tx_2','tx_3']);
  assert.equal(page.next,null);
  assert.equal(calls,2);
  const future=await transactions('mock','acc_test','2099-01-01T00:00:00Z','2100-01-01T00:00:00Z',{read,time});
  assert.deepEqual(future,{transactions:[],next:null});
  assert.equal(calls,2);
});

test('optional larger pages remain bounded and preserve transaction coverage', async () => {
  const mock=simulateMonzo();
  let cursor;
  const all=[];
  do {
    const page=await transactions('mock','acc_test',since,before,{cursor,read:mock.read,limit:300});
    assert.ok(page.transactions.length<=300);
    all.push(...page.transactions);
    cursor=page.next;
    assert.ok(mock.count()<30);
  } while(cursor);
  assert.deepEqual(all.map(row=>row.id),records.map(row=>row.id));
});

test('transfer summaries retain counterparty names without banking identifiers', () => {
  const result=summarizeTransaction({id:'tx_transfer',amount:-5000,description:'rent',counterparty:{name:'Jane Doe',account_number:'12345678',sort_code:'123456'}});
  assert.deepEqual(result.counterparty,{name:'Jane Doe'});
  assert.doesNotMatch(JSON.stringify(result),/account_number|sort_code|123456/);
});
