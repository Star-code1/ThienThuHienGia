const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

// Mỗi bản hướng dẫn được đăng thành MỘT thẻ tin nhắn, Discord giới hạn 4000 ký tự chữ cho một tin
const DOCS = ['huong-dan-du-hoc-sinh.md', 'huong-dan-bang-chung.md', 'huong-dan-ban-quan-tri.md'];

for (const file of DOCS) {
    test(`${file}: dưới 4000 ký tự và có tiêu đề # ở dòng đầu`, () => {
        const text = fs.readFileSync(path.join(__dirname, '..', 'docs', file), 'utf8');
        assert.ok([...text].length < 4000, `${file} có ${[...text].length} ký tự`);
        assert.match(text.split('\n')[0], /^# \S/);
    });
}
