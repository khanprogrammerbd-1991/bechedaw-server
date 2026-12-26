import { Router } from "express";
import Stripe from "stripe";
import { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import { verifyAuth } from "../../middlewares/auth.middleware.js";

const router = Router();
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

// Buyer only: create a Stripe Checkout session for an unpaid order
router.post("/create-checkout-session", verifyAuth, async (req, res, next) => {
  try {
    const { orderId } = req.body;

    if (!ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Valid orderId is required.",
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
        message: "Forbidden: You can only pay for your own orders.",
      });
    }

    if (order.status === "cancelled" || order.status === "refunded") {
      return res.status(400).json({
        success: false,
        message: "Cannot initiate payment for a cancelled or refunded order.",
      });
    }

    if (order.paymentStatus === "paid") {
      return res.status(409).json({
        success: false,
        message: "This order has already been paid.",
      });
    }

    const listing = await db.collection("listings").findOne({
      _id: order.listingId,
    });

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      mode: "payment",
      line_items: [
        {
          price_data: {
            currency: "bdt",
            product_data: {
              name: listing ? listing.title : "Bechedaw Order",
            },
            unit_amount: Math.round(order.amount * 100),
          },
          quantity: 1,
        },
      ],
      metadata: {
        orderId: order._id.toString(),
        buyerId: req.user.id,
      },
      success_url: `${process.env.CLIENT_URL}/dashboard/user/orders/${order._id}?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${process.env.CLIENT_URL}/dashboard/user/orders/${order._id}?cancelled=true`,
    });

    res.status(200).json({
      success: true,
      url: session.url,
      sessionId: session.id,
    });
  } catch (error) {
    next(error);
  }
});

// Buyer only: verify Stripe payment server-side and finalize order
router.post("/verify", verifyAuth, async (req, res, next) => {
  try {
    const { sessionId } = req.body; // The sessionId from the Stripe Checkout session

    if (!sessionId || typeof sessionId !== "string" || !sessionId.trim()) {
      return res.status(400).json({
        success: false,
        message: "Valid sessionId is required.",
      });
    }

    const session = await stripe.checkout.sessions.retrieve(sessionId.trim()); // Retrieve the session from Stripe

    if (!session || session.payment_status !== "paid") {
      return res.status(400).json({
        success: false,
        message: "Payment has not been completed or verified.",
      });
    }

    const orderId = session.metadata?.orderId;
    const buyerId = session.metadata?.buyerId;

    if (!orderId || !ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order reference in payment session.",
      });
    }

    if (buyerId !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: You cannot verify another user's payment.",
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

    if (order.paymentStatus === "paid") {
      return res.status(200).json({
        success: true,
        message: "Payment was already verified.",
      });
    }

    const paymentDoc = {
      orderId: order._id,
      transactionId: session.payment_intent || session.id,
      amount: order.amount,
      method: "stripe",
      status: "paid",
      gatewayResponse: {
        sessionId: session.id,
        paymentStatus: session.payment_status,
        currency: session.currency,
      },
      createdAt: new Date(),
    };

    try {
      await db.collection("payments").insertOne(paymentDoc);
    } catch (err) {
      if (err.code === 11000) {
        return res.status(200).json({
          success: true,
          message: "Payment transaction already recorded.",
        });
      }
      throw err;
    }

    const now = new Date();

    await db.collection("orders").updateOne(
      { _id: order._id },
      {
        $set: {
          paymentStatus: "paid",
          status: "confirmed",
          updatedAt: now,
        },
      }
    );

    await db.collection("listings").updateOne(
      { _id: order.listingId },
      {
        $set: {
          status: "sold",
          updatedAt: now,
        },
      }
    );

    res.status(200).json({
      success: true,
      message: "Payment verified and order confirmed.",
      data: paymentDoc,
    });
  } catch (error) {
    next(error);
  }
});


export default router;
