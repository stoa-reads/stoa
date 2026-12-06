import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inviteCode } from '../public/invite.js';

test('an invite link or a bare code gives the code', () => {
  assert.equal(inviteCode('https://cltbb.com/join/x6qak6BuntTT'), 'x6qak6BuntTT');
  assert.equal(inviteCode('  https://cltbb.com/join/x6qak6BuntTT/  '), 'x6qak6BuntTT');
  assert.equal(inviteCode('https://cltbb.com/join#x6qak6BuntTT'), 'x6qak6BuntTT');
  assert.equal(inviteCode('cltbb.com/join/x6qak6BuntTT?ref=email'), 'x6qak6BuntTT');
  assert.equal(inviteCode('x6qak6BuntTT'), 'x6qak6BuntTT');
});

test('a mistyped paste is not an invite, so it never lands on an "expired" page', () => {
  assert.equal(inviteCode('hello there'), null);
  assert.equal(inviteCode('https://cltbb.com/'), null);
  assert.equal(inviteCode('https://cltbb.com'), null);
  assert.equal(inviteCode('there'), null);
  assert.equal(inviteCode(''), null);
});
