import { MongoClient } from "mongodb";

const uri = process.env.MONGO_URI;
const dbName = process.env.DB_NAME;

if (!uri) {
  throw new Error("CRITICAL: MONGO_URI is missing in .env file");
}

if (!dbName) {
  throw new Error("CRITICAL: DB_NAME is missing in .env file");
}

const client = new MongoClient(uri, {
  maxPoolSize: 10,
  minPoolSize: 2,
  serverSelectionTimeoutMS: 5000,
});

let dbInstance = null;

export async function connectDB() {
  if (dbInstance) {
    return dbInstance;
  }

  await client.connect();
  dbInstance = client.db(dbName);
  console.log(`MongoDB connected to database: ${dbName}`);
  return dbInstance;
}

export function getDB() {
  if (!dbInstance) {
    throw new Error("Database not initialized. Call connectDB() first.");
  }
  return dbInstance;
}
