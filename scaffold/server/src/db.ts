import { MongoClient, type Db } from 'mongodb';
import { config } from './config.js';

let client: MongoClient | undefined;

// Connects on first use. Call from anywhere: const db = await getDb();
export async function getDb(): Promise<Db> {
  if (!client) {
    const newClient = new MongoClient(config.mongoUrl);
    try {
      await newClient.connect();
    } catch (error) {
      throw new Error(
        'MongoDB connection failed. Check MONGO_URL and confirm MongoDB is reachable.',
        { cause: error },
      );
    }
    client = newClient;
  }
  return client.db();
}
