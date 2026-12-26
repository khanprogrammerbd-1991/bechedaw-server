import { Router } from "express";
import { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import { verifyAuth } from "../../middlewares/auth.middleware.js";

const router = Router();

// Logged-in User (Buyer or Seller acting as Buyer): place an order
router.post("/", verifyAuth, async (req, res, next) => {
  try {
    const { listingId, shippingAddress } = req.body; // listingId is the ID of the listing being ordered

    // Validate listingId and shippingAddress
    if (!ObjectId.isValid(listingId)) {
      return res.status(400).json({
        success: false,
        message: "Valid listingId is required.",
      });
    }

    if (
      !shippingAddress ||
      typeof shippingAddress !== "string" ||
      !shippingAddress.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Shipping address is required.",
      });
    }

    const db = getDB();
    // Check if the listing exists and is approved
    const listing = await db.collection("listings").findOne({
      _id: new ObjectId(listingId),
      status: "approved",
    });

    if (!listing) {
      return res.status(404).json({
        success: false,
        message: "Approved listing not found or no longer available.",
      });
    }
// Check if the buyer is trying to buy their own listing product
    if (listing.sellerId === req.user.id) {
      return res.status(400).json({
        success: false,
        message: "You cannot buy your own listing.",
      });
    }

    const newOrder = {
      buyerId: req.user.id,
      sellerId: listing.sellerId,
      listingId: listing._id,
      amount: listing.price,
      status: "pending",
      paymentStatus: "unpaid",
      shippingAddress: shippingAddress.trim(),
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await db.collection("orders").insertOne(newOrder);

    res.status(201).json({
      success: true,
      message: "Order created. Proceed to payment.",
      data: { _id: result.insertedId, ...newOrder },
    });
  } catch (error) {
    next(error);
  }
});

// Logged-in User: view their own placed orders (My Orders / My Purchases)
router.get("/my-orders", verifyAuth, async (req, res, next) => {
  try {
    const db = getDB();
    const orders = await db
      .collection("orders")
      .find({ buyerId: req.user.id })
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).json({
      success: true,
      data: orders,
    });
  } catch (error) {
    next(error);
  }
});

export default router;
