import test from 'node:test';
import assert from 'node:assert/strict';
import { merge } from '../src/merge.ts';

const base = '- 하나\n- 둘\n- 셋\n';
test('한쪽만 고쳤으면 그쪽을 따른다', () => {
  assert.equal(merge(base, base, '새것'), '새것');
  assert.equal(merge(base, '내것', base), '내것');
  assert.equal(merge(base, '같음', '같음'), '같음');
});
test('떨어진 곳을 고쳤으면 둘 다 남는다', () => {
  const mine = base.replace('하나', '하나!!');
  const theirs = base.replace('- 셋\n', '- 셋셋\n- 넷\n');
  const both = '- 하나!!\n- 둘\n- 셋셋\n- 넷\n';
  assert.equal(merge(base, mine, theirs), both);
  assert.equal(merge(base, theirs, mine), both);
});
test('같은 곳을 다르게 고쳤으면 합치지 않는다', () => {
  assert.equal(merge(base, base.replace('둘', '2'), base.replace('둘', '이')), null);
  assert.equal(merge(base, `${base}- 넷`, `${base}- 다섯`), null);
});
