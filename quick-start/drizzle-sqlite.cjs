const fs = require('node:fs')
const { join } = require('node:path')

const vendorPath = join(__dirname, 'vendor', 'drizzle-sqlite.cjs')

if (fs.existsSync(vendorPath)) {
    module.exports = require(vendorPath)
} else {
    const { drizzle } = require('drizzle-orm/node-sqlite')
    const { sqliteTable, integer, text } = require('drizzle-orm/sqlite-core')
    const { desc } = require('drizzle-orm')
    module.exports = { drizzle, sqliteTable, integer, text, desc }
}
