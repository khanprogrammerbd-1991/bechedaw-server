import { Router } from "express";
import { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import { verifyAuth } from "../../middlewares/auth.middleware.js";
import {
  verifyAuth,
  requireRole,
  requireApprovedSeller,
} from "../../middlewares/auth.middleware.js";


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

// Approved Seller only: view all orders received for their listings (My Sales)
router.get(
  "/my-sales",
  verifyAuth,
  requireRole("seller"),
  requireApprovedSeller,
  async (req, res, next) => {
    try {
      const db = getDB();
      const sales = await db
        .collection("orders")
        .find({ sellerId: req.user.id })
        .sort({ createdAt: -1 })
        .toArray();

      res.status(200).json({
        success: true,
        data: sales,
      });
    } catch (error) {
      next(error);
    }
  }
);

// Seller (shipped) or Buyer (delivered) or Admin: update order status
router.patch("/:id/status", verifyAuth, async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID.",
      });
    }

    const db = getDB();
    // Fetch the order to check current status and roles
    const order = await db
      .collection("orders")
      .findOne({ _id: new ObjectId(id) });

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found.",
      });
    }
// Check if the user is the seller, buyer, or admin
    const isSeller = order.sellerId === req.user.id;
    const isBuyer = order.buyerId === req.user.id;
    const isAdmin = req.user.role === "admin";

    // Ensure only the seller, buyer, or admin can update the order status
    if (!isSeller && !isBuyer && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: You are not part of this order.",
      });
    }

    // State-machine rules: who can move the order to which status
    // Seller can mark as "shipped" if paid and confirmed
    if (status === "shipped") {
      if (!isSeller && !isAdmin) {
        return res.status(403).json({
          success: false,
          message: "Only the seller can mark an order as shipped.",
        });
      }
      // Ensure the order is paid and confirmed before shipping
      if (order.paymentStatus !== "paid" || order.status !== "confirmed") {
        return res.status(400).json({
          success: false,
          message: "Order must be paid and confirmed before shipping.",
        });
      }
    } else if (status === "delivered") {
      if (!isBuyer && !isAdmin) {
        return res.status(403).json({
          success: false,
          message: "Only the buyer can mark an order as delivered.",
        });
      }
      // Ensure the order is shipped before marking as delivered
      if (order.status !== "shipped") {
        return res.status(400).json({
          success: false,
          message: "Order must be shipped before marking as delivered.",
        });
      }
    } else if (status === "cancelled") {
      if (!isBuyer && !isAdmin) {
        return res.status(403).json({
          success: false,
          message: "Only the buyer or admin can cancel an order.",
        });
      }
      // Ensure the order is not already shipped or delivered before cancelling
      if (order.paymentStatus === "paid" && !isAdmin) {
        return res.status(400).json({
          success: false,
          message: "Paid orders cannot be cancelled directly. Request a refund.",
        });
      }
    } else {
      return res.status(400).json({
        success: false,
        message: "Invalid status transition requested.",
      });
    }
// Update the order status and updatedAt timestamp
    const updatedOrder = await db
      .collection("orders")
      .findOneAndUpdate(
        { _id: new ObjectId(id) },
        { $set: { status, updatedAt: new Date() } },
        { returnDocument: "after" }
      );

    res.status(200).json({
      success: true,
      message: `Order marked as ${status}.`,
      data: updatedOrder,
    });
  } catch (error) {
    next(error);
  }
});



export default router;
