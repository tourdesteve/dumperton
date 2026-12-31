// Run "node stamp.js" after changing any file and before committing.
// Browsers keep files for hours, so each link carries a code made from the file's content:
// a changed file gets a new address, and nobody sees a new page with old styles or scripts.
const { createHash } = require('crypto'), { readFileSync, writeFileSync } = require('fs'), { join } = require('path');

const read = name => readFileSync(join(__dirname, name), 'utf8');
const code = data => createHash('sha256').update(data).digest('hex').slice(0, 10);
const stamp = (text, link, files = {}) => text.replace(link, (_, before, name) =>
  `${before}${name}?v=${code(files[name] ?? readFileSync(join(__dirname, name)))}`);

function stamped() {
  const app = stamp(read('app.js'), /(s\.src = ')([\w./-]+)(?:\?v=\w+)?/g);
  const page = stamp(read('index.html'), /((?:href|src)=")(?!https?:)([\w./-]+\.\w+)(?:\?v=\w+)?/g, { 'app.js': app });
  return { 'app.js': app, 'index.html': page };
}

if (require.main === module) for (const [name, text] of Object.entries(stamped())) writeFileSync(join(__dirname, name), text);
module.exports = { stamped, read };
