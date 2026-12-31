import { once } from 'node:events'
import { openStore } from './store.mjs'

const [config, row] = JSON.parse(process.argv[2])
const store = await openStore(config)
try {
    const begin = once(process, 'message')
    process.send('ready')
    await begin
    try {
        await store.em().insert('Baseline', {
            ...row, _id: store.id(), app: store.id(row.app), snapshootId: store.id(row.snapshootId),
            createdDate: new Date(row.createdDate),
        })
        process.send('inserted')
    } catch (error) {
        if (!/unique|duplicate/i.test(error.message)) throw error
        process.send('duplicate')
    }
} finally {
    await store.orm.close(true)
    process.disconnect()
}
