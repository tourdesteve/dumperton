const { stamped, read } = require('../stamp.js'), a = require('assert');
for (const [name, text] of Object.entries(stamped())) a.ok(text === read(name), `${name} has out-of-date file links. Run: node stamp.js`);
console.log('ok');
