const test = require('node:test');
const assert = require('node:assert');
const MatchAnalysis = require('../src/features/chien-bao/models/MatchAnalysis');
const { extractResult, parseMatchDate, saveMatchRecord } = require('../src/features/chien-bao/matchRecord');

test('extractResult: đọc dòng kết quả và gỡ khỏi bài', () => {
  assert.deepStrictEqual(extractResult('# T\n\nBài\n\n[[KQ: THẮNG]]'), { text: '# T\n\nBài', result: 'thang' });
  assert.deepStrictEqual(extractResult('Bài\n**[[Kết quả: thua]]**'), { text: 'Bài', result: 'thua' });
  assert.strictEqual(extractResult('x\n[[KQ: THẮNG, THUA]]').result, 'hoa');
  assert.strictEqual(extractResult('x\n[[KQ: THẮNG, THẮNG]]').result, 'thang');
});

test('extractResult: thiếu dòng kết quả thì dựa vào icon, không có gì thì chưa rõ', () => {
  assert.strictEqual(extractResult('🟢 **TRẬN 1**\nx\n🔴 **TRẬN 2**').result, 'hoa');
  assert.strictEqual(extractResult('🔴 **TRẬN 1**').result, 'thua');
  assert.strictEqual(extractResult('Anh em chiến thắng').result, 'chua-ro');
});

test('parseMatchDate: ngày trong lệnh, năm gần nhất, sai thì hôm nay (giờ VN)', () => {
  const now = new Date('2026-12-25T18:00:00Z'); // 26/12 giờ VN
  const day = (s) => parseMatchDate(s, now).toISOString().slice(0, 10);
  assert.strictEqual(day('19/12'), '2026-12-19');
  assert.strictEqual(day('30/12'), '2025-12-30');
  assert.strictEqual(day('5/1/2026'), '2026-01-05');
  assert.strictEqual(day('31/2'), '2026-12-26');
  assert.strictEqual(day(''), '2026-12-26');
});

test('saveMatchRecord: bản ghi hợp lệ dù chưa có phần sai sót', async (t) => {
  t.mock.method(MatchAnalysis, 'create', async (d) => { const doc = new MatchAnalysis(d); await doc.validate(); return doc; });
  const doc = await saveMatchRecord({ title: 'T', body: 'B', url: 'https://x', result: 'thang', date: '19/12', author: { discordId: '1', name: 'A' } });
  assert.strictEqual(doc.source, 'chienbao');
  assert.strictEqual(doc.mistakes, '');
  assert.strictEqual(doc.report, 'B');
});
