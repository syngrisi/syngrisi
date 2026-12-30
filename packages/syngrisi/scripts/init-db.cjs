const { MongoClient } = require('mongodb');
const adminData = require('../src/seeds/admin.json');
const guestData = require('../src/seeds/guest.json');

const MONGO_URI = process.env.SYNGRISI_DB_URI || 'mongodb://localhost/SyngrisiDb';

async function initDb() {
    const client = new MongoClient(MONGO_URI);
    try {
        console.log(`Connecting to MongoDB at ${MONGO_URI}...`);
        await client.connect();
        console.log('Connected to MongoDB.');
        const users = client.db().collection('vrsusers');
        const now = new Date();

        const adminExists = await users.findOne({ username: 'Administrator' });
        if (!adminExists) {
            console.log('Creating Administrator...');
            await users.insertOne({
                ...adminData,
                createdDate: now,
                updatedDate: now,
            });
            console.log('Administrator created.');
        } else {
            console.log('Administrator already exists.');
        }

        const guestExists = await users.findOne({ username: 'Guest' });
        if (!guestExists) {
            console.log('Creating Guest...');
            await users.insertOne({
                ...guestData,
                createdDate: now,
                updatedDate: now,
            });
            console.log('Guest created.');
        } else {
            console.log('Guest already exists.');
        }

        console.log('Database initialization complete.');
    } catch (error) {
        console.error('Error initializing database:', error);
        process.exit(1);
    } finally {
        await client.close();
    }
}

initDb();
