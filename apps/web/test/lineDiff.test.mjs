import test from 'node:test';
import assert from 'node:assert/strict';
import { lineDiff } from '../src/lineDiff.ts';

const show = (a, b) => lineDiff(a, b).map((l) => ({ same: ' ', add: '+', del: '-' })[l.kind] + l.text);

test('바뀐 줄은 지운 줄 다음에 새 줄로 나온다', () => {
  assert.deepEqual(show('가\n5잔\n나', '가\n10잔\n나'), [' 가', '-5잔', '+10잔', ' 나']);
});
test('추가·삭제만 있을 때 나머지는 그대로다', () => {
  assert.deepEqual(show('가\n나', '가\n새\n나'), [' 가', '+새', ' 나']);
  assert.deepEqual(show('가\n나\n다', '가\n다'), [' 가', '-나', ' 다']);
});
