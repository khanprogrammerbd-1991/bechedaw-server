import { Router } from "express";
import { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import { verifyAuth, requireRole } from "../../middlewares/auth.middleware.js";

const router = Router();

// Buyer only: submit a review for a delivered order
router.post("/", verifyAuth, async (req, res, next) => {
  try {
    const { orderId, rating, comment } = req.body;

    if (!ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Valid orderId is required.",
      });
    }

    const parsedRating = Number(rating);
    if (
      !Number.isInteger(parsedRating) ||
      parsedRating < 1 ||
      parsedRating > 5
    ) {
      return res.status(400).json({
        success: false,
        message: "Rating must be a whole number between 1 and 5.",
      });
    }

    if (comment !== undefined && typeof comment !== "string") {
      return res.status(400).json({
        success: false,
        message: "Comment must be text.",
      });
    }

    const db = getDB();
    const order = await db
      .collection("orders")
      .findOne({ _id: new ObjectId(orderId) });

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found.",
      });
    }

    if (order.buyerId !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: You can only review orders you placed.",
      });
    }

    if (order.status !== "delivered") {
      return res.status(400).json({
        success: false,
        message: "You can only review an order after it is delivered.",
      });
    }

    const newReview = {
      orderId: order._id,
      reviewerId: req.user.id,
      sellerId: order.sellerId,
      listingId: order.listingId,
      rating: parsedRating,
      comment: comment ? comment.trim() : "",
      createdAt: new Date(),
    };

    const result = await db.collection("reviews").insertOne(newReview);

    res.status(201).json({
      success: true,
      message: "Review submitted successfully.",
      data: { _id: result.insertedId, ...newReview },
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "You have already submitted a review for this order.",
      });
    }
    next(error);
  }
});

// Public: get all reviews for a specific seller
router.get("/seller/:sellerId", async (req, res, next) => {
  try {
    const { sellerId } = req.params;
    const db = getDB();

    const reviews = await db
      .collection("reviews")
      .find({ sellerId })
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).json({
      success: true,
      data: reviews,
    });
  } catch (error) {
    next(error);
  }
});

// Logged-in User: get my own submitted reviews
router.get("/my-reviews", verifyAuth, async (req, res, next) => {
  try {
    const db = getDB();
    const reviews = await db
      .collection("reviews")
      .find({ reviewerId: req.user.id })
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).json({
      success: true,
      data: reviews,
    });
  } catch (error) {
    next(error);
  }
});

// Admin only: delete an abusive or fraudulent review
router.delete("/:id", verifyAuth, requireRole("admin"), async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid review ID.",
      });
    }

    const db = getDB();
    const result = await db
      .collection("reviews")
      .deleteOne({ _id: new ObjectId(id) });

    if (result.deletedCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Review not found.",
      });
    }

    res.status(200).json({
      success: true,
      message: "Review deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
});

export default router;
