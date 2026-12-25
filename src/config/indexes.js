import { getDB } from "./db.js";

export async function createIndexes() {
  const db = getDB();

  // 1. categories: unique category name
  await db.collection("categories").createIndex(
    { name: 1 },
    { unique: true }
  );

  // 2. listings: fast filtering, search, and seller lookup
  await db.collection("listings").createIndex({ status: 1, categoryId: 1, price: 1 });
  await db.collection("listings").createIndex({ sellerId: 1 });
  await db.collection("listings").createIndex({ title: "text", description: "text" });

  // 3. orders: fast buyer & seller dashboard queries
  await db.collection("orders").createIndex({ buyerId: 1, createdAt: -1 });
  await db.collection("orders").createIndex({ sellerId: 1, createdAt: -1 });

  // 4. payments: prevent duplicate transactions
  await db.collection("payments").createIndex(
    { transactionId: 1 },
    { unique: true }
  );

  // 5. reviews: strictly ONE review per order
  await db.collection("reviews").createIndex(
    { orderId: 1 },
    { unique: true }
  );

  console.log("MongoDB indexes ensured.");
}
